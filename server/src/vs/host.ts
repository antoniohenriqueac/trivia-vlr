import type { Calendar } from '../core/calendar';
import { validateNickname } from '../core/nickname';
import { randomId, sha256 } from '../core/tickets';
import { isRoomCode, type HostSocket } from '../live/host';
import { FeederGate, SocketLimits, isFeederAlive, json, lastFeederSignal, rotateFeederKey, safeSend } from '../chat/feeder';
import { cleanBatch, subathonPool } from '../subathon/engine';
import {
  START_DELAY_MS,
  batchWindow,
  cleanVsSettings,
  closeRound,
  endMatch,
  feederView,
  hostView,
  isExpired,
  newVs,
  nextWake,
  openNext,
  pause,
  rematch,
  streamerAnswer,
  tickAction,
  type VsRole,
  type VsState,
} from './engine';

/**
 * Lógica de UMA sala do x1 streamer vs chat, independente da Cloudflare (o Durable
 * Object em ./room.ts só faz a ponte). Testada em Node (test/vs-*.test.ts).
 *
 * Papéis (os mesmos do subathon, com as mesmas peças de ../chat/feeder.ts):
 * - `host`: o streamer (conta do site). Começa, pausa, retoma, RESPONDE, encerra, revanche.
 * - `feeder`: o overlay do OBS, que lê o chat da Twitch e manda um lote de votos por
 *   pergunta. Entra com a CHAVE do overlay e fica um por vez (o mais novo derruba o anterior).
 *
 * O streamer desconectado NÃO trava o jogo: o relógio é dos alarmes e do overlay; a
 * pergunta fecha só com o chat e ele perde aquele round (0 ponto). Ao reconectar, o
 * painel recebe o estado inteiro (inclusive a resposta que ele já tinha mandado).
 */

export interface VsAtt {
  role: VsRole;
  gen?: number;
  fid?: string;
  seen?: number;
}

export interface VsPlatform {
  load(): Promise<VsState | undefined>;
  save(s: VsState): Promise<void>;
  clear(): Promise<void>;
  setAlarm(at: number): Promise<void>;
  sockets(role?: VsRole): { ws: HostSocket; att: VsAtt }[];
  attach(ws: HostSocket, att: VsAtt): void;
  lastSeen(ws: HostSocket, att: VsAtt): number;
  calendar(): Promise<Calendar | null>;
  rand(): number;
  now(): number;
}

export interface VsPlayer {
  playerId: string;
  nickname: string;
}

export const MAX_MESSAGE_HOST = 2_048;
/** Lote de até MAX_VOTERS votos (`[id, nome, texto, ts]`). */
export const MAX_MESSAGE_FEEDER = 640_000;
export const MAX_HOSTS = 5;

export class VsHost {
  private state: VsState | null = null;
  private loaded = false;
  private alarmAt: number | null = null;
  private gate = new FeederGate();
  private limits = new SocketLimits();

  constructor(private p: VsPlatform) {}

  private async room(): Promise<VsState | null> {
    if (!this.loaded) {
      this.state = (await this.p.load()) ?? null;
      this.loaded = true;
    }
    return this.state;
  }

  private feederSeen(): number | null {
    return lastFeederSignal(this.p.sockets('feeder'), (ws, att) => this.p.lastSeen(ws, att));
  }

  private feederAlive(now: number): boolean {
    return isFeederAlive(this.feederSeen(), now);
  }

  private hostState(s: VsState, now: number) {
    const seen = this.feederSeen();
    return hostView(s, now, { feederOnline: isFeederAlive(seen, now), feederSeen: seen });
  }

  private broadcast(s: VsState, only?: VsRole) {
    const now = this.p.now();
    let host: string | undefined;
    let feeder: string | undefined;
    for (const { ws, att } of this.p.sockets(only)) {
      if (att.role === 'host') safeSend(ws, (host ??= JSON.stringify(this.hostState(s, now))));
      else safeSend(ws, (feeder ??= JSON.stringify(feederView(s, now))));
    }
  }

  /** Salva, reagenda o alarme e manda o estado. */
  private async commit(s: VsState, only?: VsRole) {
    await this.p.save(s);
    await this.schedule(s);
    this.broadcast(s, only);
  }

  private async schedule(s: VsState) {
    const at = nextWake(s);
    if (this.alarmAt === at) return;
    this.alarmAt = at;
    await this.p.setAlarm(at);
  }

  private async open(s: VsState, delay = 0) {
    return openNext(s, this.p.now(), await this.p.calendar(), () => this.p.rand(), delay);
  }

  /** Começa/retoma (streamer). Sem overlay vivo, fica pausada esperando o overlay. */
  private async start(s: VsState): Promise<{ ok: true } | { ok: false; error: string }> {
    const now = this.p.now();
    if (s.phase === 'open' || s.phase === 'reveal') return { ok: false, error: 'a partida já está rolando' };
    if (s.phase === 'finished') return { ok: false, error: 'a partida acabou: peça revanche' };
    if (!this.feederAlive(now)) {
      s.phase = 'paused';
      s.paused = 'feeder';
      s.updatedAt = now;
      await this.commit(s);
      return { ok: false, error: 'o overlay não está conectado: adicione o overlay no OBS (a partida começa sozinha quando ele conectar)' };
    }
    const r = await this.open(s, START_DELAY_MS);
    await this.commit(s);
    return r.ok ? { ok: true } : r;
  }

  // ------------------------------------------------------------ HTTP interno (chamado pelo Worker)

  async handle(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const now = this.p.now();
    const body = req.method === 'POST' ? ((await req.json().catch(() => null)) as Record<string, unknown> | null) : null;
    if (req.method === 'POST' && url.pathname === '/init') {
      const player = body?.player as VsPlayer | undefined;
      const code = typeof body?.code === 'string' ? body.code : '';
      if (!player?.playerId || !isRoomCode(code)) return json({ error: 'pedido inválido' }, 400);
      const set = cleanVsSettings(body?.settings);
      if (!set.ok) return json({ error: set.error }, 400);
      const existing = await this.room();
      if (existing && !isExpired(existing, now)) return json({ error: 'código em uso' }, 409);
      const ticket = randomId(24);
      const feederKey = randomId(18);
      const s = newVs(
        code,
        set.settings,
        { playerId: player.playerId, nickname: player.nickname, ticketHash: await sha256(ticket) },
        randomId(32),
        await sha256(feederKey),
        now,
      );
      this.state = s;
      s.pool = subathonPool(now, await this.p.calendar(), s.settings.categories).length;
      await this.commit(s);
      return json({ code, settings: s.settings, hostTicket: ticket, feederKey, pool: s.pool }, 201);
    }
    const s = await this.room();
    if (!s || isExpired(s, now)) return json({ error: 'sala não encontrada ou expirada' }, 404);
    if (req.method === 'GET' && url.pathname === '/info') {
      return json({
        code: s.code,
        channel: s.settings.channel,
        host: s.host.nickname,
        phase: s.phase,
        paused: s.paused,
        rounds: s.settings.rounds,
        played: s.history.length,
        score: { streamer: s.score.streamer, chat: s.score.chat },
        winner: s.winner,
        matchNo: s.matchNo,
        feederOnline: this.feederAlive(now),
      });
    }
    if (req.method === 'POST' && url.pathname === '/host') {
      const player = body?.player as VsPlayer | undefined;
      if (!player?.playerId) return json({ error: 'pedido inválido' }, 400);
      if (player.playerId !== s.host.playerId) return json({ error: 'só quem criou a sala pode jogar como streamer' }, 403);
      const v = validateNickname(player.nickname);
      const ticket = randomId(24);
      s.host.ticketHash = await sha256(ticket);
      if (v.ok) s.host.nickname = v.nickname;
      await this.p.save(s);
      return json({ code: s.code, channel: s.settings.channel, hostTicket: ticket });
    }
    if (req.method === 'POST' && url.pathname === '/feeder') {
      return this.gate.issue(s, body, now, 'chave do overlay inválida — copie o link de novo no painel do x1');
    }
    return json({ error: 'rota não encontrada' }, 404);
  }

  async authorize(ticket: string | null): Promise<VsAtt | null> {
    if (!ticket || ticket.length > 200) return null;
    const s = await this.room();
    if (!s || isExpired(s, this.p.now())) return null;
    return this.gate.authorize(s, ticket);
  }

  // ------------------------------------------------------------ WebSocket

  async connected(ws: HostSocket, att: VsAtt) {
    const s = await this.room();
    if (!s) return ws.close(4404, 'sala não encontrada');
    const now = this.p.now();
    if (att.role === 'host') {
      if (this.p.sockets('host').length > MAX_HOSTS) return ws.close(4409, 'abas demais com o painel aberto');
      safeSend(ws, JSON.stringify(this.hostState(s, now)));
      return;
    }
    if (att.gen !== s.feederGen) return ws.close(4401, 'chave do overlay trocada');
    for (const x of this.p.sockets('feeder')) if (x.ws !== ws) x.ws.close(4001, 'outro overlay assumiu');
    this.p.attach(ws, { ...att, seen: now });
    if (s.phase === 'paused' && s.paused === 'feeder') {
      await this.open(s, START_DELAY_MS);
      return this.commit(s);
    }
    safeSend(ws, JSON.stringify(feederView(s, now)));
    this.broadcast(s, 'host');
  }

  async message(ws: HostSocket, att: VsAtt, raw: string | ArrayBuffer) {
    const s = await this.room();
    if (!s) return ws.close(4404, 'sala não encontrada');
    const max = att.role === 'host' ? MAX_MESSAGE_HOST : MAX_MESSAGE_FEEDER;
    if (typeof raw !== 'string' || raw.length > max) return this.strike(ws);
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw);
    } catch {
      return this.strike(ws);
    }
    if (!msg || typeof msg !== 'object') return this.strike(ws);
    const id = typeof msg.id === 'number' ? msg.id : undefined;
    const now = this.p.now();
    if (msg.t === 'sync' && !this.limits.syncOk(ws, now)) return this.strike(ws);
    if (att.role === 'host') return this.hostMessage(ws, s, msg, id);
    if (att.gen !== s.feederGen) return ws.close(4401, 'chave do overlay trocada');
    this.p.attach(ws, { ...att, seen: now });
    if (s.phase === 'paused' && s.paused === 'feeder' && (msg.t === 'sync' || msg.t === 'hb')) {
      await this.open(s, START_DELAY_MS);
      return this.commit(s);
    }
    if (msg.t === 'hb') return;
    if (msg.t === 'sync') return safeSend(ws, JSON.stringify(feederView(s, now)));
    if (msg.t !== 'batch') return ws.close(4403, 'mensagem não permitida');
    const round = msg.round;
    const w = batchWindow(s, round, now);
    if (w === 'too-early') return this.strike(ws);
    if (w !== 'ok') return safeSend(ws, JSON.stringify({ t: 'ack', id, round, ok: false, retry: w === 'early' }));
    const r = s.round!;
    const votes = cleanBatch(msg.votes, s.settings.ignored, { start: r.start, end: r.end });
    closeRound(s, now, votes);
    s.lastBatchAt = now;
    safeSend(ws, JSON.stringify({ t: 'ack', id, round, ok: true }));
    await this.commit(s);
  }

  private async hostMessage(ws: HostSocket, s: VsState, msg: Record<string, unknown>, id: number | undefined) {
    const now = this.p.now();
    const reply = (data: Record<string, unknown>) => safeSend(ws, JSON.stringify({ id, ...data }));
    const done = async (r: { ok: true; changed: boolean } | { ok: false; error: string }) => {
      if (!r.ok) return reply({ t: 'error', error: r.error });
      if (r.changed) await this.commit(s);
      return reply({ t: 'ok' });
    };
    switch (msg.t) {
      case 'sync':
        return safeSend(ws, JSON.stringify(this.hostState(s, now)));
      case 'start':
      case 'resume': {
        const r = await this.start(s);
        return r.ok ? reply({ t: 'ok' }) : reply({ t: 'error', error: r.error });
      }
      case 'answer': {
        const r = streamerAnswer(s, msg.round, msg.text, now);
        if (!r.ok) {
          // Resposta recusada (fechou, repetida…): conta strike, para ninguém martelar a sala.
          this.strike(ws);
          return reply({ t: 'error', error: r.error });
        }
        // Só o streamer fica sabendo do texto; o overlay recebe só "já respondeu".
        await this.p.save(s);
        reply({ t: 'answered', round: s.round!.id });
        return this.broadcast(s);
      }
      case 'pause':
        return done(pause(s, 'host', now));
      case 'end':
        return done(endMatch(s, now));
      case 'rematch': {
        const r = rematch(s, now);
        if (!r.ok) return reply({ t: 'error', error: r.error });
        const st = await this.start(s);
        // Sem overlay, a revanche fica esperando o overlay (já salvo pelo start).
        return st.ok ? reply({ t: 'ok' }) : reply({ t: 'error', error: st.error });
      }
      case 'rotate': {
        const key = await rotateFeederKey(s, now);
        for (const x of this.p.sockets('feeder')) x.ws.close(4401, 'chave do overlay trocada');
        await this.p.save(s);
        reply({ t: 'feederKey', key });
        return this.broadcast(s, 'host');
      }
      default:
        return reply({ t: 'error', error: 'mensagem desconhecida' });
    }
  }

  private strike(ws: HostSocket): void {
    this.limits.strike(ws, this.p.now());
  }

  async closed(_ws: HostSocket, att: VsAtt) {
    const s = await this.room();
    if (!s) return;
    if (att.role === 'feeder') this.broadcast(s, 'host');
  }

  /** Alarme: fim da pergunta (lote não veio = cancela e pausa), fim da revelação e expiração. */
  async alarm() {
    const s = await this.room();
    this.alarmAt = null;
    if (!s) return;
    const now = this.p.now();
    if (isExpired(s, now)) {
      for (const { ws } of this.p.sockets()) ws.close(4410, 'sala expirada');
      this.state = null;
      await this.p.clear();
      return;
    }
    const action = tickAction(s, now, this.feederAlive(now));
    // Lote ausente/atrasado ou revelação com o overlay sumido: pausa por 'feeder'
    // (pergunta aberta é cancelada; lote que chegar depois é 'stale').
    if (action === 'pause-feeder') pause(s, 'feeder', now);
    else if (action === 'open-next') await this.open(s);
    if (action !== 'none') await this.commit(s);
    else await this.schedule(s);
  }

  /** Para os testes. */
  get snapshot() {
    return this.state;
  }
}
