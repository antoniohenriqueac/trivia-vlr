import type { HostSocket } from '../live/host';
import { isRoomCode } from '../live/host';
import { Signer, b64url, fromB64url, randomId } from '../core/tickets';
import { RALLY_TETO_MS, isCarro, isEtapa, tempoValido } from '../core/rally';

/**
 * Valorun Rally · 1x1 AO VIVO. Uma sala por código, para dois jogadores com conta.
 *
 * O jogo roda no navegador de cada um. A sala só:
 * - guarda o especial e o carro (quem criou escolhe; muda enquanto ninguém largou);
 * - marca a largada no relógio do servidor quando os dois estão prontos, para os dois
 *   largarem juntos (cada mensagem leva `agora`, o relógio do servidor, para o acerto);
 * - repassa a posição de cada carro ao outro (10 por segundo, nada é guardado);
 * - junta os tempos de chegada e anuncia o resultado. Quem sai no meio da corrida abandona;
 * - registra cada rodada que termina (D1, tabela rally_ao_vivo), para o painel do dono.
 *
 * O Worker confere a conta e pede um ingresso de 60 s, que é o que vai na URL do WebSocket.
 * Sem movimento por 2 h, a sala some.
 */

export type RsRole = 'jogador';
export interface RsAtt {
  role: RsRole;
  id: string;
  seen?: number;
}

export interface RsJogador {
  id: string;
  nick: string;
}

export type RsFase = 'espera' | 'corrida' | 'fim';

export interface RsState {
  code: string;
  secret: string;
  criador: string;
  etapa: string;
  carro: string;
  jogadores: RsJogador[];
  fase: RsFase;
  prontos: string[];
  largada: number;
  /** Tempo em ms de quem chegou; null = abandonou. */
  resultados: Record<string, number | null>;
  rodada: number;
  vitorias: Record<string, number>;
  criadaEm: number;
  atualizadaEm: number;
}

export interface RsPlatform {
  load(): Promise<RsState | undefined>;
  save(s: RsState): Promise<void>;
  clear(): Promise<void>;
  setAlarm(at: number): Promise<void>;
  sockets(role?: RsRole): { ws: HostSocket; att: RsAtt }[];
  now(): number;
  /** Grava a rodada que terminou (falhar não atrapalha a sala). */
  registrar?(c: RsCorrida): Promise<void>;
}

/** Uma rodada terminada, como vai para o D1. */
export interface RsCorrida {
  code: string;
  rodada: number;
  etapa: string;
  carro: string;
  jogadores: { id: string; nick: string; tempo: number | null }[];
  vencedor: string | null;
  terminouEm: number;
}

export const RS_TTL_MS = 2 * 3_600_000;
export const RS_TICKET_MS = 60_000;
export const RS_MAX_JOGADORES = 2;
/** Tempo entre "os dois prontos" e a luz verde: dá para carregar o especial e ver a contagem. */
export const RS_ANTECEDENCIA_MS = 6_000;
/** Até 2 abas por jogador. */
export const RS_MAX_SOCKETS = 2 * RS_MAX_JOGADORES;
const MAX_MENSAGEM = 2_048;
/** Uma mensagem de posição leva no máximo isto de amostras (x, y, ângulo cada). */
export const RS_MAX_AMOSTRAS = 10;

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const safeSend = (ws: HostSocket, data: string) => {
  try {
    ws.send(data);
  } catch {
    /* socket fechando */
  }
};
const isInt = (v: unknown, lim: number): v is number => typeof v === 'number' && Number.isInteger(v) && Math.abs(v) <= lim;
const nickLimpo = (s: unknown) => (typeof s === 'string' ? s.trim().slice(0, 24) : '') || 'Piloto';

export class RallySalaHost {
  private state: RsState | undefined;
  private signer = new Signer();
  /** Rodada que acabou de fechar e ainda não foi gravada. */
  private aGravar: RsCorrida | null = null;
  constructor(private p: RsPlatform) {}

  private async room(): Promise<RsState | undefined> {
    this.state ??= await this.p.load();
    return this.state;
  }

  private expirada(s: RsState, now: number) {
    return now - s.atualizadaEm >= RS_TTL_MS;
  }

  private online(id: string) {
    return this.p.sockets('jogador').some((x) => x.att.id === id);
  }

  private resumo(s: RsState, now: number) {
    return {
      t: 'sala',
      code: s.code,
      etapa: s.etapa,
      carro: s.carro,
      criador: s.criador,
      fase: s.fase,
      rodada: s.rodada,
      largada: s.fase === 'corrida' ? s.largada : null,
      agora: now,
      jogadores: s.jogadores.map((j) => ({
        id: j.id,
        nick: j.nick,
        on: this.online(j.id),
        pronto: s.prontos.includes(j.id),
        vitorias: s.vitorias[j.id] ?? 0,
        ...(j.id in s.resultados ? { tempo: s.resultados[j.id] } : {}),
      })),
    };
  }

  private enviarSala(s: RsState) {
    const msg = JSON.stringify(this.resumo(s, this.p.now()));
    for (const x of this.p.sockets('jogador')) safeSend(x.ws, msg);
  }

  private async proximoAlarme(s: RsState) {
    const fimTtl = s.atualizadaEm + RS_TTL_MS;
    await this.p.setAlarm(s.fase === 'corrida' ? Math.min(fimTtl, s.largada + RALLY_TETO_MS) : fimTtl);
  }

  /** Fecha a rodada quando todos chegaram ou abandonaram. */
  private fecharSeAcabou(s: RsState) {
    if (s.fase !== 'corrida' || !s.jogadores.every((j) => j.id in s.resultados)) return false;
    s.fase = 'fim';
    s.prontos = [];
    const tempos = s.jogadores.map((j) => ({ id: j.id, t: s.resultados[j.id] })).filter((x): x is { id: string; t: number } => x.t !== null);
    let vencedor: string | null = null;
    if (tempos.length) {
      const melhor = Math.min(...tempos.map((x) => x.t));
      const venc = tempos.filter((x) => x.t === melhor);
      if (venc.length === 1) {
        vencedor = venc[0].id;
        s.vitorias[vencedor] = (s.vitorias[vencedor] ?? 0) + 1;
      }
    }
    this.aGravar = {
      code: s.code,
      rodada: s.rodada,
      etapa: s.etapa,
      carro: s.carro,
      jogadores: s.jogadores.map((j) => ({ id: j.id, nick: j.nick, tempo: s.resultados[j.id] ?? null })),
      vencedor,
      terminouEm: this.p.now(),
    };
    return true;
  }

  private async gravar() {
    const c = this.aGravar;
    this.aGravar = null;
    if (c && this.p.registrar) await this.p.registrar(c).catch(() => {});
  }

  async handle(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const now = this.p.now();
    const body = req.method === 'POST' ? ((await req.json().catch(() => null)) as Record<string, unknown> | null) : null;
    if (req.method === 'POST' && url.pathname === '/init') {
      const code = typeof body?.code === 'string' ? body.code : '';
      const id = typeof body?.id === 'string' ? body.id : '';
      if (!isRoomCode(code) || !id || !isEtapa(body?.etapa) || !isCarro(body?.carro)) return json({ error: 'pedido inválido' }, 400);
      const existing = await this.room();
      if (existing && !this.expirada(existing, now)) return json({ error: 'código em uso' }, 409);
      const s: RsState = {
        code,
        secret: randomId(32),
        criador: id,
        etapa: body.etapa as string,
        carro: body.carro as string,
        jogadores: [{ id, nick: nickLimpo(body?.nick) }],
        fase: 'espera',
        prontos: [],
        largada: 0,
        resultados: {},
        rodada: 0,
        vitorias: {},
        criadaEm: now,
        atualizadaEm: now,
      };
      this.state = s;
      await this.p.save(s);
      await this.p.setAlarm(now + RS_TTL_MS);
      return json({ code }, 201);
    }
    const s = await this.room();
    if (!s || this.expirada(s, now)) return json({ error: 'sala não encontrada ou expirada' }, 404);
    if (req.method === 'POST' && url.pathname === '/ticket') {
      const id = typeof body?.id === 'string' ? body.id : '';
      if (!id) return json({ error: 'pedido inválido' }, 400);
      if (!s.jogadores.some((j) => j.id === id)) {
        if (s.jogadores.length >= RS_MAX_JOGADORES) return json({ error: 'esta sala já tem dois pilotos' }, 409);
        if (s.fase === 'corrida') return json({ error: 'a corrida já começou, espere acabar' }, 409);
        s.jogadores.push({ id, nick: nickLimpo(body?.nick) });
        s.atualizadaEm = now;
        await this.p.save(s);
        this.enviarSala(s);
      }
      const exp = now + RS_TICKET_MS;
      const pid = b64url(new TextEncoder().encode(id));
      const ticket = `${pid}.${exp}.${await this.signer.sign(s.secret, `${s.code}|${pid}|${exp}`)}`;
      return json({ code: s.code, ticket });
    }
    if (req.method === 'GET' && url.pathname === '/info') {
      const r = this.resumo(s, now);
      return json({ code: s.code, etapa: s.etapa, carro: s.carro, fase: s.fase, jogadores: r.jogadores.map((j) => ({ nick: j.nick, on: j.on })) });
    }
    return json({ error: 'rota não encontrada' }, 404);
  }

  async authorize(ticket: string | null): Promise<RsAtt | null> {
    if (!ticket || ticket.length > 300) return null;
    const s = await this.room();
    const now = this.p.now();
    if (!s || this.expirada(s, now)) return null;
    const [pid, expRaw, sig] = ticket.split('.');
    const exp = Number(expRaw);
    if (!pid || !Number.isFinite(exp) || exp < now || !sig) return null;
    if ((await this.signer.sign(s.secret, `${s.code}|${pid}|${exp}`)) !== sig) return null;
    let id: string;
    try {
      id = fromB64url(pid);
    } catch {
      return null;
    }
    if (!s.jogadores.some((j) => j.id === id)) return null;
    return { role: 'jogador', id, seen: now };
  }

  async connected(ws: HostSocket, att: RsAtt) {
    const s = await this.room();
    if (!s) return ws.close(4404, 'sala não encontrada');
    if (this.p.sockets('jogador').length > RS_MAX_SOCKETS) return ws.close(4409, 'conexões demais nesta sala');
    safeSend(ws, JSON.stringify({ ...this.resumo(s, this.p.now()), voce: att.id }));
    this.enviarSala(s);
  }

  async message(ws: HostSocket, att: RsAtt, raw: string | ArrayBuffer) {
    const s = await this.room();
    if (!s) return ws.close(4404, 'sala não encontrada');
    const text = typeof raw === 'string' ? raw : new TextDecoder().decode(raw);
    if (text.length > MAX_MENSAGEM) return;
    let m: Record<string, unknown>;
    try {
      m = JSON.parse(text);
    } catch {
      return;
    }
    if (!m || typeof m !== 'object') return;
    const now = this.p.now();
    const eu = att.id;
    const noJogo = s.jogadores.some((j) => j.id === eu);
    if (!noJogo) return ws.close(4403, 'você não está nesta sala');

    // Posição: só repasse, nada é guardado (é o que mais chega, então vem primeiro).
    if (m.t === 'pos') {
      if (s.fase !== 'corrida' || eu in s.resultados) return;
      const k = m.k;
      const a = m.a;
      if (!isInt(k, 20_000) || k < 0 || !Array.isArray(a) || a.length === 0 || a.length % 3 || a.length > RS_MAX_AMOSTRAS * 3) return;
      if (!a.every((v) => isInt(v, 1_000_000))) return;
      const out = JSON.stringify({ t: 'pos', id: eu, k, a });
      for (const x of this.p.sockets('jogador')) if (x.att.id !== eu) safeSend(x.ws, out);
      return;
    }

    if (m.t === 'config') {
      // Só quem criou, e só antes da largada.
      if (eu !== s.criador || s.fase === 'corrida') return;
      if (!isEtapa(m.etapa) || !isCarro(m.carro)) return;
      s.etapa = m.etapa;
      s.carro = m.carro;
      if (s.fase === 'fim') {
        s.fase = 'espera';
        s.resultados = {};
      }
      s.prontos = [];
    } else if (m.t === 'pronto') {
      if (s.fase === 'corrida') return;
      if (s.fase === 'fim') {
        // revanche: o mesmo especial, do zero
        s.fase = 'espera';
        s.resultados = {};
        s.prontos = [];
      }
      if (!s.prontos.includes(eu)) s.prontos.push(eu);
      const todos = s.jogadores.length === RS_MAX_JOGADORES && s.jogadores.every((j) => s.prontos.includes(j.id) && this.online(j.id));
      if (todos) {
        s.fase = 'corrida';
        s.largada = now + RS_ANTECEDENCIA_MS;
        s.resultados = {};
        s.rodada++;
      }
    } else if (m.t === 'cancelar') {
      if (s.fase !== 'espera') return;
      s.prontos = s.prontos.filter((x) => x !== eu);
    } else if (m.t === 'fim') {
      if (s.fase !== 'corrida' || eu in s.resultados) return;
      const tempo = m.tempo;
      // Não dá para largar antes da luz verde; e o tempo tem de ser possível para o especial.
      if (now < s.largada || !tempoValido(s.etapa, tempo)) s.resultados[eu] = null;
      else s.resultados[eu] = tempo;
      this.fecharSeAcabou(s);
    } else if (m.t === 'desistir') {
      if (s.fase !== 'corrida' || eu in s.resultados) return;
      s.resultados[eu] = null;
      this.fecharSeAcabou(s);
    } else if (m.t === 'sair') {
      await this.sair(s, eu);
      ws.close(1000, 'saiu');
    } else {
      return;
    }
    s.atualizadaEm = now;
    await this.p.save(s);
    await this.proximoAlarme(s);
    this.enviarSala(s);
    await this.gravar();
  }

  /** Quem sai: na corrida, abandona; esperando, libera a vaga (quem criou fica com a sala). */
  private async sair(s: RsState, id: string) {
    if (s.fase === 'corrida') {
      if (!(id in s.resultados)) s.resultados[id] = null;
      this.fecharSeAcabou(s);
    } else {
      s.prontos = s.prontos.filter((x) => x !== id);
      if (id !== s.criador) {
        s.jogadores = s.jogadores.filter((j) => j.id !== id);
        delete s.vitorias[id];
      }
    }
  }

  async closed(_ws: HostSocket, att: RsAtt) {
    const s = await this.room();
    if (!s) return;
    if (!this.online(att.id) && s.jogadores.some((j) => j.id === att.id)) {
      // Na espera, quem fecha a página só deixa de estar pronto; a vaga continua dele.
      if (s.fase === 'corrida') await this.sair(s, att.id);
      else s.prontos = s.prontos.filter((x) => x !== att.id);
      s.atualizadaEm = this.p.now();
      await this.p.save(s);
      await this.proximoAlarme(s);
    }
    this.enviarSala(s);
    await this.gravar();
  }

  async alarm() {
    const s = await this.room();
    if (!s) return;
    const now = this.p.now();
    if (s.fase === 'corrida' && now >= s.largada + RALLY_TETO_MS) {
      for (const j of s.jogadores) if (!(j.id in s.resultados)) s.resultados[j.id] = null;
      this.fecharSeAcabou(s);
      await this.p.save(s);
      this.enviarSala(s);
      await this.gravar();
    }
    if (!this.expirada(s, now)) return this.proximoAlarme(s);
    for (const x of this.p.sockets()) x.ws.close(4410, 'sala expirada');
    this.state = undefined;
    await this.p.clear();
  }
}
