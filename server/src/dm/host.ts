import type { HostSocket } from '../live/host';
import { Signer, b64url, fromB64url, randomId } from '../core/tickets';
import { filtrar } from '../papo/filtro';
import { limparTexto } from '../papo/host';

/**
 * Chat de amigos: UMA sala por par de amigos (Durable Object com o nome "<id menor>:<id maior>").
 *
 * - O Worker confere a amizade e pede à sala um ingresso de 60 s com o "crachá" de quem vai entrar;
 *   é o ingresso que vai na URL do WebSocket.
 * - A sala guarda só as últimas DM_MAX_HISTORICO mensagens. Nada de texto vai para o D1: lá fica só
 *   o contador de "mensagens novas" de quem não estava com a conversa aberta.
 * - Desfez a amizade: a conversa é apagada e quem estava nela cai.
 */

export interface DmAtt {
  role: 'amigo';
  seen?: number;
  pid: string;
  /** O outro lado da conversa. */
  outro: string;
  /** Pode escrever? (hoje sempre pode; o campo fica para a sala recusar com um motivo). */
  pode: boolean;
  motivo?: string;
}

export interface DmMsg {
  id: number;
  pid: string;
  text: string;
  at: number;
}

export interface DmState {
  secret: string;
  seq: number;
  hist: DmMsg[];
  /** Dia (UTC) da contagem do teto e quantas mensagens já foram. */
  dia: string;
  usadas: number;
}

export interface DmPlatform {
  load(): Promise<DmState | undefined>;
  save(s: DmState): Promise<void>;
  clear(): Promise<void>;
  sockets(): { ws: HostSocket; att: DmAtt }[];
  now(): number;
  /** `para` não está com a conversa aberta: conta mais uma mensagem nova de `de`. */
  naoLida(para: string, de: string, at: number): Promise<void>;
  /** `quem` abriu a conversa com `de`: zera o contador. */
  lida(quem: string, de: string): Promise<void>;
}

export const DM_MAX_TEXTO = 300;
export const DM_MAX_HISTORICO = 80;
export const DM_INTERVALO_MS = 700;
export const DM_JANELA_MS = 60_000;
export const DM_MAX_JANELA = 30;
/** Teto de mensagens por dia em cada conversa (segura a cota do plano gratuito). */
export const DM_TETO_DIA = 600;
export const DM_TICKET_MS = 60_000;
export const DM_MAX_ABAS = 3;

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const safeSend = (ws: HostSocket, data: string) => {
  try {
    ws.send(data);
  } catch {
    /* socket fechando */
  }
};
const diaDe = (ms: number) => new Date(ms).toISOString().slice(0, 10);
/** A mensagem como cada lado a vê: sem id de conta, só "é minha ou não". */
const para = (m: DmMsg, pid: string) => ({ id: m.id, eu: m.pid === pid, text: m.text, at: m.at });

export class DmHost {
  private state: DmState | undefined;
  private signer = new Signer();
  private ritmo = new Map<string, number[]>();
  constructor(private p: DmPlatform) {}

  private async sala(): Promise<DmState> {
    if (!this.state) {
      this.state = await this.p.load();
      if (!this.state) {
        this.state = { secret: randomId(32), seq: 0, hist: [], dia: diaDe(this.p.now()), usadas: 0 };
        await this.p.save(this.state);
      }
    }
    const hoje = diaDe(this.p.now());
    if (this.state.dia !== hoje) {
      this.state.dia = hoje;
      this.state.usadas = 0;
    }
    return this.state;
  }

  async handle(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (req.method !== 'POST') return json({ error: 'rota não encontrada' }, 404);
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (url.pathname === '/ticket') {
      const a = body?.att as Partial<DmAtt> | undefined;
      if (!a || typeof a.pid !== 'string' || typeof a.outro !== 'string' || !a.pid || !a.outro || a.pid === a.outro) return json({ error: 'pedido inválido' }, 400);
      const s = await this.sala();
      const att: DmAtt = { role: 'amigo', pid: a.pid, outro: a.outro, pode: a.pode === true, motivo: typeof a.motivo === 'string' ? a.motivo.slice(0, 200) : undefined };
      const exp = this.p.now() + DM_TICKET_MS;
      const corpo = b64url(new TextEncoder().encode(JSON.stringify(att)));
      return json({ ticket: `${corpo}.${exp}.${await this.signer.sign(s.secret, `${corpo}|${exp}`)}` });
    }
    // Amizade desfeita: a conversa some e quem estava nela cai.
    if (url.pathname === '/fim') {
      for (const { ws } of this.p.sockets()) ws.close(4410, 'amizade desfeita');
      this.state = undefined;
      this.ritmo.clear();
      await this.p.clear();
      return json({ ok: true });
    }
    return json({ error: 'rota não encontrada' }, 404);
  }

  async authorize(ticket: string | null): Promise<DmAtt | null> {
    if (!ticket || ticket.length > 1200) return null;
    const [corpo, exp, sig] = ticket.split('.');
    if (!corpo || !sig || !(Number(exp) > this.p.now())) return null;
    // Sala sem estado (nunca usada ou já apagada) não tem ingresso válido: não cria nada aqui.
    const s = this.state ?? (await this.p.load());
    if (!s || (await this.signer.sign(s.secret, `${corpo}|${exp}`)) !== sig) return null;
    try {
      const att = JSON.parse(fromB64url(corpo)) as DmAtt;
      if (att.role !== 'amigo' || typeof att.pid !== 'string' || typeof att.outro !== 'string') return null;
      if (this.p.sockets().filter((x) => x.att.pid === att.pid).length >= DM_MAX_ABAS) return null;
      return att;
    } catch {
      return null;
    }
  }

  async connected(ws: HostSocket, att: DmAtt): Promise<void> {
    const s = await this.sala();
    safeSend(ws, JSON.stringify({ t: 'oi', msgs: s.hist.map((m) => para(m, att.pid)), pode: att.pode, motivo: att.motivo ?? null }));
    await this.p.lida(att.pid, att.outro).catch(() => undefined);
  }

  async message(ws: HostSocket, att: DmAtt, raw: string | ArrayBuffer): Promise<void> {
    if (typeof raw !== 'string' || raw.length > 2000) return;
    let m: { t?: unknown; text?: unknown };
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    if (m.t !== 'msg') return;
    const erro = (text: string) => safeSend(ws, JSON.stringify({ t: 'erro', text }));
    if (!att.pode) return erro(att.motivo ?? 'Você não pode escrever agora.');
    const text = limparTexto(typeof m.text === 'string' ? m.text : '');
    if (!text) return;
    if (text.length > DM_MAX_TEXTO) return erro(`A mensagem tem no máximo ${DM_MAX_TEXTO} caracteres.`);
    const s = await this.sala();
    const now = this.p.now();
    if (s.usadas >= DM_TETO_DIA) return erro('Esta conversa chegou ao limite de mensagens de hoje. Ela volta amanhã.');
    const vezes = (this.ritmo.get(att.pid) ?? []).filter((t) => now - t < DM_JANELA_MS);
    const anterior = vezes[vezes.length - 1];
    if (anterior !== undefined && now - anterior < DM_INTERVALO_MS) return erro('Calma: uma mensagem de cada vez.');
    if (vezes.length >= DM_MAX_JANELA) return erro('Você mandou muitas mensagens. Espere um minuto.');
    vezes.push(now);
    this.ritmo.set(att.pid, vezes);
    const msg: DmMsg = { id: ++s.seq, pid: att.pid, text: filtrar(text), at: now };
    s.hist.push(msg);
    if (s.hist.length > DM_MAX_HISTORICO) s.hist = s.hist.slice(-DM_MAX_HISTORICO);
    s.usadas++;
    await this.p.save(s);
    let outroViu = false;
    for (const x of this.p.sockets()) {
      if (x.att.pid === att.outro) outroViu = true;
      safeSend(x.ws, JSON.stringify({ t: 'msg', m: para(msg, x.att.pid) }));
    }
    if (!outroViu) await this.p.naoLida(att.outro, att.pid, now).catch(() => undefined);
  }

  async closed(): Promise<void> {}
  async alarm(): Promise<void> {}
}
