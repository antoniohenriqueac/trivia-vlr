import type { HostSocket } from '../live/host';
import { Signer, b64url, fromB64url, randomId } from '../core/tickets';
import { filtrar } from './filtro';

/**
 * Chat global do site: UMA sala para todo mundo (Durable Object de nome fixo). Quem não tem conta só lê;
 * para escrever, a conta precisa ter passado na trava de conta nova (decidida pelo Worker, que conhece o D1).
 *
 * - O Worker monta o "crachá" de quem pediu (apelido, foto, liga, se pode escrever) e a sala assina um
 *   ingresso de 60 s com ele; é o ingresso que vai na URL do WebSocket.
 * - Guarda só as últimas MAX_HISTORICO mensagens; nada vai para o D1 (denúncia e banimento são do Worker).
 * - Limites por pessoa (intervalo, janela, repetida) e um teto de mensagens por dia para a sala toda:
 *   passou do teto, o chat fica só leitura até o dia virar, para não gastar a cota do resto do site.
 */

export type PapoRole = 'leitor' | 'jogador';
export interface PapoAtt {
  role: PapoRole;
  seen?: number;
  /** Só `jogador`: */
  pid?: string;
  nick?: string;
  avatar?: string | null;
  liga?: number | null;
  /** Pode escrever? Senão, `motivo` diz por quê (falta o login vinculado). */
  pode?: boolean;
  motivo?: string;
  dono?: boolean;
}

export interface PapoMsg {
  id: number;
  /** Quem escreveu (nunca sai da sala: é para denúncia e banimento). */
  pid: string;
  nick: string;
  avatar: string | null;
  liga: number | null;
  dono?: boolean;
  text: string;
  at: number;
}

export interface PapoState {
  secret: string;
  seq: number;
  hist: PapoMsg[];
  /** Dia (UTC) da contagem do teto e quantas mensagens já foram. */
  dia: string;
  usadas: number;
  /** Quem foi banido há pouco, e quando: um ingresso emitido antes disso não vale mais. */
  barrados?: Record<string, number>;
}

export interface PapoPlatform {
  load(): Promise<PapoState | undefined>;
  save(s: PapoState): Promise<void>;
  sockets(role?: PapoRole): { ws: HostSocket; att: PapoAtt }[];
  /** Regrava o crachá de uma conexão aberta (a foto mudou). */
  attach?(ws: HostSocket, att: PapoAtt): void;
  /** A liga de cada conta agora (sem liga = fora do mapa); null se não deu para ler. */
  ligas?(pids: string[]): Promise<Map<string, number> | null>;
  now(): number;
}

export const PAPO_MAX_TEXTO = 200;
export const PAPO_MAX_HISTORICO = 100;
export const PAPO_INTERVALO_MS = 3_000;
export const PAPO_JANELA_MS = 5 * 60_000;
export const PAPO_MAX_JANELA = 20;
/** Teto de mensagens por dia na sala toda (conservador para o plano gratuito; é só mudar aqui). */
export const PAPO_TETO_DIA = 5_000;
export const PAPO_TICKET_MS = 60_000;
/** No máximo 4 abas por conta. */
export const PAPO_MAX_ABAS = 4;
/** De quanto em quanto tempo, no máximo, a sala confere se alguém mudou de liga. */
export const PAPO_LIGAS_MS = 60_000;

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const safeSend = (ws: HostSocket, data: string) => {
  try {
    ws.send(data);
  } catch {
    /* socket fechando */
  }
};
const diaDe = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const publica = ({ pid: _pid, ...m }: PapoMsg) => m;
/** Espaços e quebras viram um espaço só; caracteres de controle e invisíveis somem. */
export const limparTexto = (s: string) =>
  s
    .replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁠-⁯﻿]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export class PapoHost {
  private state: PapoState | undefined;
  private signer = new Signer();
  /** Ritmo de cada pessoa (só na memória: se a sala dormir, ninguém estava falando). */
  private ritmo = new Map<string, { vezes: number[]; ultima: string }>();
  /** Quando as ligas foram conferidas pela última vez (só na memória). */
  private ligasEm = 0;
  constructor(private p: PapoPlatform) {}

  private async sala(): Promise<PapoState> {
    if (!this.state) {
      this.state = await this.p.load();
      if (!this.state) {
        // Guarda já o segredo: um ingresso emitido agora tem de valer mesmo que a sala durma antes da conexão.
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

  private todos(data: unknown) {
    const s = JSON.stringify(data);
    for (const { ws } of this.p.sockets()) safeSend(ws, s);
  }

  /**
   * Quem subiu ou caiu de liga (ou saiu da colocação) aparece com o emblema novo nas mensagens que já
   * estão no chat e nas próximas. Confere quem falou e quem está conectado, no máximo uma vez por minuto.
   * O dono fica de fora: o emblema dele é sempre o da liga mais alta.
   */
  private async sincronizarLigas(s: PapoState): Promise<void> {
    const now = this.p.now();
    if (!this.p.ligas || now - this.ligasEm < PAPO_LIGAS_MS) return;
    this.ligasEm = now;
    const abertos = this.p.sockets('jogador').filter((x) => x.att.pid && !x.att.dono);
    const pids = [...new Set([...s.hist.filter((m) => !m.dono).map((m) => m.pid), ...abertos.map((x) => x.att.pid!)])];
    if (!pids.length) return;
    const ligas = await this.p.ligas(pids).catch(() => null);
    if (!ligas) return;
    const liga = (pid: string) => ligas.get(pid) ?? null;
    const mudou = new Map<string, number | null>();
    for (const m of s.hist) {
      if (m.dono || m.liga === liga(m.pid)) continue;
      m.liga = liga(m.pid);
      mudou.set(m.nick, m.liga);
    }
    if (mudou.size) await this.p.save(s);
    for (const { ws, att } of abertos) {
      if ((att.liga ?? null) === liga(att.pid!)) continue;
      att.liga = liga(att.pid!);
      this.p.attach?.(ws, att);
    }
    for (const [nick, l] of mudou) this.todos({ t: 'perfil', nick, liga: l });
  }

  async handle(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const now = this.p.now();
    const s = await this.sala();
    const body = req.method === 'POST' ? ((await req.json().catch(() => null)) as Record<string, unknown> | null) : null;
    if (req.method === 'POST' && url.pathname === '/ticket') {
      const a = body?.att as PapoAtt | undefined;
      if (!a || (a.role !== 'leitor' && a.role !== 'jogador')) return json({ error: 'pedido inválido' }, 400);
      const att: PapoAtt =
        a.role === 'jogador' && typeof a.pid === 'string' && typeof a.nick === 'string'
          ? { role: 'jogador', pid: a.pid, nick: a.nick, avatar: typeof a.avatar === 'string' ? a.avatar : null, liga: typeof a.liga === 'number' ? a.liga : null, pode: a.pode === true, motivo: typeof a.motivo === 'string' ? a.motivo.slice(0, 200) : undefined, dono: a.dono === true }
          : { role: 'leitor' };
      const exp = now + PAPO_TICKET_MS;
      const corpo = b64url(new TextEncoder().encode(JSON.stringify(att)));
      return json({ ticket: `${corpo}.${exp}.${await this.signer.sign(s.secret, `${corpo}|${exp}`)}` });
    }
    // Baniu alguém (o código de saída ainda se chama "silenciado"): as mensagens dele somem para todos e as abas dele caem (voltam já sem poder escrever).
    if (req.method === 'POST' && url.pathname === '/mudo') {
      const pid = typeof body?.pid === 'string' ? body.pid : '';
      if (!pid) return json({ error: 'pedido inválido' }, 400);
      const ids = s.hist.filter((m) => m.pid === pid).map((m) => m.id);
      // Um ingresso tirado antes do banimento ainda diz "pode escrever": ele deixa de valer.
      // (Só os últimos minutos interessam: ingresso mais velho já venceu sozinho.)
      s.barrados = Object.fromEntries(Object.entries(s.barrados ?? {}).filter(([, em]) => now - em < 2 * PAPO_TICKET_MS));
      s.barrados[pid] = now;
      s.hist = s.hist.filter((m) => m.pid !== pid);
      await this.p.save(s);
      if (ids.length) this.todos({ t: 'apaga', ids });
      for (const { ws, att } of this.p.sockets('jogador')) if (att.pid === pid) ws.close(4403, 'silenciado');
      return json({ ok: true, apagadas: ids.length });
    }
    // Trocou a foto ou a borda: as mensagens dele que estão no chat e as próximas saem com a foto nova, para todos.
    if (req.method === 'POST' && url.pathname === '/perfil') {
      const pid = typeof body?.pid === 'string' ? body.pid : '';
      if (!pid) return json({ error: 'pedido inválido' }, 400);
      const avatar = typeof body?.avatar === 'string' ? body.avatar : null;
      let nick: string | undefined;
      for (const { ws, att } of this.p.sockets('jogador')) {
        if (att.pid !== pid) continue;
        nick = att.nick;
        att.avatar = avatar;
        this.p.attach?.(ws, att);
      }
      const dele = s.hist.filter((m) => m.pid === pid);
      if (dele.some((m) => m.avatar !== avatar)) {
        for (const m of dele) m.avatar = avatar;
        await this.p.save(s);
      }
      nick ??= dele[dele.length - 1]?.nick;
      if (nick !== undefined) this.todos({ t: 'perfil', nick, avatar });
      return json({ ok: true });
    }
    if (req.method === 'GET' && url.pathname === '/msg') {
      const m = s.hist.find((x) => x.id === Number(url.searchParams.get('id')));
      return m ? json({ msg: m }) : json({ error: 'essa mensagem já saiu do chat' }, 404);
    }
    return json({ error: 'rota não encontrada' }, 404);
  }

  async authorize(ticket: string | null): Promise<PapoAtt | null> {
    if (!ticket || ticket.length > 1200) return null;
    const [corpo, exp, sig] = ticket.split('.');
    const s = await this.sala();
    if (!corpo || !sig || !(Number(exp) > this.p.now())) return null;
    if ((await this.signer.sign(s.secret, `${corpo}|${exp}`)) !== sig) return null;
    try {
      const att = JSON.parse(fromB64url(corpo)) as PapoAtt;
      const barradoEm = att.role === 'jogador' && att.pid ? s.barrados?.[att.pid] : undefined;
      if (barradoEm !== undefined && Number(exp) - PAPO_TICKET_MS < barradoEm) return null;
      if (att.role === 'jogador' && this.p.sockets('jogador').filter((x) => x.att.pid === att.pid).length >= PAPO_MAX_ABAS) return null;
      return att.role === 'leitor' || att.role === 'jogador' ? att : null;
    } catch {
      return null;
    }
  }

  async connected(ws: HostSocket, att: PapoAtt): Promise<void> {
    const s = await this.sala();
    await this.sincronizarLigas(s);
    safeSend(
      ws,
      JSON.stringify({
        t: 'oi',
        msgs: s.hist.map(publica),
        pode: att.role === 'jogador' && att.pode === true,
        motivo: att.role === 'jogador' ? (att.motivo ?? null) : null,
        dono: att.dono === true,
        cheio: s.usadas >= PAPO_TETO_DIA,
      }),
    );
  }

  async message(ws: HostSocket, att: PapoAtt, raw: string | ArrayBuffer): Promise<void> {
    if (typeof raw !== 'string' || raw.length > 2000) return;
    let m: { t?: unknown; text?: unknown; mid?: unknown };
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    const erro = (text: string) => safeSend(ws, JSON.stringify({ t: 'erro', text }));
    const s = await this.sala();
    const now = this.p.now();
    if (m.t === 'apaga') {
      if (!att.dono) return;
      const id = Number(m.mid);
      if (!s.hist.some((x) => x.id === id)) return;
      s.hist = s.hist.filter((x) => x.id !== id);
      await this.p.save(s);
      return this.todos({ t: 'apaga', ids: [id] });
    }
    if (m.t !== 'msg') return;
    if (att.role !== 'jogador' || !att.pid || !att.nick) return erro('Entre na sua conta para escrever no chat.');
    if (!att.pode) return erro(att.motivo ?? 'Você ainda não pode escrever no chat.');
    const text = limparTexto(typeof m.text === 'string' ? m.text : '');
    if (!text) return;
    if (text.length > PAPO_MAX_TEXTO) return erro(`A mensagem tem no máximo ${PAPO_MAX_TEXTO} caracteres.`);
    if (s.usadas >= PAPO_TETO_DIA) return erro('O chat chegou ao limite de mensagens de hoje. Ele volta amanhã.');
    const r = this.ritmo.get(att.pid) ?? { vezes: [], ultima: '' };
    r.vezes = r.vezes.filter((t) => now - t < PAPO_JANELA_MS);
    const anterior = r.vezes[r.vezes.length - 1];
    if (!att.dono) {
      if (anterior !== undefined && now - anterior < PAPO_INTERVALO_MS) return erro('Calma: espere uns segundos entre uma mensagem e outra.');
      if (r.vezes.length >= PAPO_MAX_JANELA) return erro('Você mandou muitas mensagens. Espere alguns minutos.');
      if (r.ultima === text.toLowerCase()) return erro('Você já mandou essa mensagem.');
    }
    r.vezes.push(now);
    r.ultima = text.toLowerCase();
    this.ritmo.set(att.pid, r);
    await this.sincronizarLigas(s);
    const msg: PapoMsg = { id: ++s.seq, pid: att.pid, nick: att.nick, avatar: att.avatar ?? null, liga: att.liga ?? null, ...(att.dono ? { dono: true } : {}), text: filtrar(text), at: now };
    s.hist.push(msg);
    if (s.hist.length > PAPO_MAX_HISTORICO) s.hist = s.hist.slice(-PAPO_MAX_HISTORICO);
    s.usadas++;
    await this.p.save(s);
    this.todos({ t: 'msg', m: publica(msg) });
    if (s.usadas === PAPO_TETO_DIA) this.todos({ t: 'cheio' });
  }

  async closed(): Promise<void> {}
  async alarm(): Promise<void> {}
}
