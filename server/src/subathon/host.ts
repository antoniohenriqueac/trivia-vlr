import type { Calendar } from '../core/calendar';
import { validateNickname } from '../core/nickname';
import { Signer, randomId, sha256 } from '../core/tickets';
import { isRoomCode, type HostSocket } from '../live/host';
import {
  FEEDER_STALE_MS,
  START_DELAY_MS,
  batchWindow,
  cleanBatch,
  cleanSettings,
  closeQuestion,
  feederView,
  hostView,
  isExpired,
  newSubathon,
  nextWake,
  openNext,
  pause,
  subathonPool,
  tickAction,
  type Board,
  type SubathonRole,
  type SubathonState,
} from './engine';

/**
 * Lógica de UMA sala do modo subathon, independente da Cloudflare (o Durable Object
 * em ./room.ts só faz a ponte). Testada em Node (test/subathon-*.test.ts).
 *
 * Papéis:
 * - `host`: o streamer (conta do site). Começa, pausa e retoma; troca a chave do overlay.
 * - `feeder`: o overlay do OBS, que lê o chat da Twitch no navegador e manda um lote de
 *   votos por pergunta. Entra com a CHAVE do overlay (que só o streamer tem) e fica um
 *   por vez: o mais novo derruba o anterior.
 *
 * Custo: a sala só acorda no alarme do fim da pergunta, no lote do overlay e no fim da
 * revelação. O "ping" do overlay (a cada 20 s, o heartbeat) é respondido pela Cloudflare
 * sem acordar o objeto; o instante dele é lido no próximo alarme (`lastSeen`).
 */

export interface SubathonAtt {
  role: SubathonRole;
  /** Feeder: geração da chave do overlay no ingresso. */
  gen?: number;
  fid?: string;
  /** Feeder: última mensagem recebida (ms do servidor). */
  seen?: number;
}

export interface SubathonPlatform {
  load(): Promise<SubathonState | undefined>;
  save(s: SubathonState): Promise<void>;
  loadBoard(): Promise<Board | undefined>;
  saveBoard(b: Board): Promise<void>;
  clear(): Promise<void>;
  setAlarm(at: number): Promise<void>;
  sockets(role?: SubathonRole): { ws: HostSocket; att: SubathonAtt }[];
  attach(ws: HostSocket, att: SubathonAtt): void;
  /** Último sinal do socket: ping respondido sem acordar o objeto, ou mensagem. */
  lastSeen(ws: HostSocket, att: SubathonAtt): number;
  /** Calendário secreto das diárias (null = sem D1, sorteio público). */
  calendar(): Promise<Calendar | null>;
  rand(): number;
  now(): number;
}

export interface SubathonPlayer {
  playerId: string;
  nickname: string;
}

export const MAX_MESSAGE_HOST = 2_048;
/** Lote de até MAX_VOTERS votos (`[id, nome, texto, ts]`): cabe com folga. */
export const MAX_MESSAGE_FEEDER = 640_000;
export const MAX_STRIKES = 10;
export const STRIKE_WINDOW_MS = 10_000;
export const SYNC_COOLDOWN_MS = 1_000;
/** Tentativas com a chave errada do overlay, por IP, por sala. */
export const MAX_KEY_FAILS = 10;
export const KEY_FAIL_WINDOW_MS = 10 * 60_000;
/** Um socket de host a mais que isso é recusado (abas demais). */
export const MAX_HOSTS = 5;

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

interface Limit {
  sync: number;
  strikes: number;
  strikeAt: number;
}

export class SubathonHost {
  private state: SubathonState | null = null;
  private loaded = false;
  private board: Board | null = null;
  private alarmAt: number | null = null;
  private signer = new Signer();
  private limits = new WeakMap<HostSocket, Limit>();
  private keyFails = new Map<string, { n: number; at: number }>();

  constructor(private p: SubathonPlatform) {}

  private async room(): Promise<SubathonState | null> {
    if (!this.loaded) {
      this.state = (await this.p.load()) ?? null;
      this.loaded = true;
    }
    return this.state;
  }

  private async getBoard(): Promise<Board> {
    if (!this.board) this.board = (await this.p.loadBoard()) ?? {};
    return this.board;
  }

  // ------------------------------------------------------------ overlay vivo?

  private feederSeen(): number | null {
    let best: number | null = null;
    for (const { ws, att } of this.p.sockets('feeder')) {
      const t = this.p.lastSeen(ws, att);
      if (best === null || t > best) best = t;
    }
    return best;
  }

  private feederAlive(now: number): boolean {
    const seen = this.feederSeen();
    return seen !== null && now - seen <= FEEDER_STALE_MS;
  }

  // ------------------------------------------------------------ envio

  private async broadcast(s: SubathonState, only?: SubathonRole) {
    const now = this.p.now();
    const board = s.round?.closed || only !== 'feeder' ? await this.getBoard() : null;
    let host: string | undefined;
    let feeder: string | undefined;
    for (const { ws, att } of this.p.sockets(only)) {
      if (att.role === 'host') {
        host ??= JSON.stringify(this.hostState(s, now, board));
        safeSend(ws, host);
      } else {
        feeder ??= JSON.stringify(feederView(s, now, board));
        safeSend(ws, feeder);
      }
    }
  }

  private hostState(s: SubathonState, now: number, board: Board | null) {
    const seen = this.feederSeen();
    return hostView(s, now, board, { feederOnline: seen !== null && now - seen <= FEEDER_STALE_MS, feederSeen: seen });
  }

  /** Salva, reagenda o alarme e manda o estado. */
  private async commit(s: SubathonState, only?: SubathonRole) {
    await this.p.save(s);
    await this.schedule(s);
    await this.broadcast(s, only);
  }

  private async schedule(s: SubathonState) {
    const at = nextWake(s);
    if (this.alarmAt === at) return;
    this.alarmAt = at;
    await this.p.setAlarm(at);
  }

  private async open(s: SubathonState, delay = 0) {
    return openNext(s, this.p.now(), await this.p.calendar(), () => this.p.rand(), delay);
  }

  /** Começa ou retoma (streamer). Sem overlay vivo, fica pausada esperando o overlay. */
  private async start(s: SubathonState): Promise<{ ok: true } | { ok: false; error: string }> {
    const now = this.p.now();
    if (s.phase === 'open' || s.phase === 'reveal') return { ok: false, error: 'o subathon já está rodando' };
    if (!this.feederAlive(now)) {
      s.phase = 'paused';
      s.paused = 'feeder';
      s.updatedAt = now;
      await this.commit(s);
      return { ok: false, error: 'o overlay não está conectado: adicione o overlay no OBS (ele começa sozinho quando conectar)' };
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
      const player = body?.player as SubathonPlayer | undefined;
      const code = typeof body?.code === 'string' ? body.code : '';
      if (!player?.playerId || !isRoomCode(code)) return json({ error: 'pedido inválido' }, 400);
      const set = cleanSettings(body?.settings);
      if (!set.ok) return json({ error: set.error }, 400);
      const existing = await this.room();
      if (existing && !isExpired(existing, now)) return json({ error: 'código em uso' }, 409);
      const ticket = randomId(24);
      const feederKey = randomId(18);
      const s = newSubathon(
        code,
        set.settings,
        { playerId: player.playerId, nickname: player.nickname, ticketHash: await sha256(ticket) },
        randomId(32),
        await sha256(feederKey),
        now,
      );
      this.state = s;
      this.board = {};
      await this.p.saveBoard(this.board);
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
        questions: s.questions,
        roundMs: s.settings.roundMs,
        feederOnline: this.feederAlive(now),
      });
    }
    if (req.method === 'POST' && url.pathname === '/host') {
      const player = body?.player as SubathonPlayer | undefined;
      if (!player?.playerId) return json({ error: 'pedido inválido' }, 400);
      if (player.playerId !== s.host.playerId) return json({ error: 'só quem criou o subathon pode controlar a sala' }, 403);
      const v = validateNickname(player.nickname);
      const ticket = randomId(24);
      s.host.ticketHash = await sha256(ticket);
      if (v.ok) s.host.nickname = v.nickname;
      await this.p.save(s);
      return json({ code: s.code, channel: s.settings.channel, hostTicket: ticket });
    }
    if (req.method === 'POST' && url.pathname === '/feeder') return this.issueFeeder(s, body, now);
    return json({ error: 'rota não encontrada' }, 404);
  }

  /** Ingresso do overlay: exige a chave (comparada pelo hash), com limite de tentativas erradas por IP. */
  private async issueFeeder(s: SubathonState, body: Record<string, unknown> | null, now: number): Promise<Response> {
    const ip = typeof body?.ip === 'string' ? body.ip.slice(0, 80) : 'sem-ip';
    const f = this.keyFails.get(ip);
    if (f && now - f.at > KEY_FAIL_WINDOW_MS) this.keyFails.delete(ip);
    if ((this.keyFails.get(ip)?.n ?? 0) >= MAX_KEY_FAILS) return json({ error: 'muitas tentativas com a chave errada, tente mais tarde' }, 429);
    const key = typeof body?.key === 'string' ? body.key : '';
    if (!key || key.length > 64 || (await sha256(key)) !== s.feederKeyHash) {
      if (this.keyFails.size > 10_000) this.keyFails.clear();
      const cur = this.keyFails.get(ip) ?? { n: 0, at: now };
      this.keyFails.set(ip, { n: cur.n + 1, at: cur.at });
      return json({ error: 'chave do overlay inválida — copie o link de novo no painel do subathon' }, 403);
    }
    const fid = randomId(9);
    const payload = `f.${s.feederGen}.${fid}`;
    return json({ code: s.code, role: 'feeder', ticket: `${payload}.${await this.signer.sign(s.secret, payload)}` }, 201);
  }

  /** Papel do dono do ingresso (para aceitar o WebSocket), ou null. */
  async authorize(ticket: string | null): Promise<SubathonAtt | null> {
    if (!ticket || ticket.length > 200) return null;
    const s = await this.room();
    if (!s || isExpired(s, this.p.now())) return null;
    const m = /^f\.(\d{1,9})\.([A-Za-z0-9_-]{8,40})\.([A-Za-z0-9_-]+)$/.exec(ticket);
    if (m) {
      if (Number(m[1]) !== s.feederGen) return null;
      if ((await this.signer.sign(s.secret, `f.${m[1]}.${m[2]}`)) !== m[3]) return null;
      return { role: 'feeder', gen: s.feederGen, fid: m[2] };
    }
    return (await sha256(ticket)) === s.host.ticketHash ? { role: 'host' } : null;
  }

  // ------------------------------------------------------------ WebSocket

  async connected(ws: HostSocket, att: SubathonAtt) {
    const s = await this.room();
    if (!s) return ws.close(4404, 'sala não encontrada');
    const now = this.p.now();
    if (att.role === 'host') {
      if (this.p.sockets('host').length > MAX_HOSTS) return ws.close(4409, 'abas demais com o painel aberto');
      safeSend(ws, JSON.stringify(this.hostState(s, now, await this.getBoard())));
      return;
    }
    if (att.gen !== s.feederGen) return ws.close(4401, 'chave do overlay trocada');
    // Um overlay por vez: o mais novo assume e o anterior para de reconectar.
    for (const x of this.p.sockets('feeder')) if (x.ws !== ws) x.ws.close(4001, 'outro overlay assumiu');
    this.p.attach(ws, { ...att, seen: now });
    if (s.phase === 'paused' && s.paused === 'feeder') {
      // O overlay voltou: retoma sozinho.
      await this.open(s, START_DELAY_MS);
      await this.commit(s);
      return;
    }
    safeSend(ws, JSON.stringify(feederView(s, now, s.round?.closed ? await this.getBoard() : null)));
    await this.broadcast(s, 'host');
  }

  async message(ws: HostSocket, att: SubathonAtt, raw: string | ArrayBuffer) {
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
    if (msg.t === 'sync') {
      const l = this.limit(ws);
      if (now - l.sync < SYNC_COOLDOWN_MS) return this.strike(ws);
      l.sync = now;
    }
    if (att.role === 'host') return this.hostMessage(ws, s, msg, id);
    if (att.gen !== s.feederGen) return ws.close(4401, 'chave do overlay trocada');
    this.p.attach(ws, { ...att, seen: now });
    if (s.phase === 'paused' && s.paused === 'feeder' && (msg.t === 'sync' || msg.t === 'hb')) {
      // A sala achou que o overlay tinha sumido (sem sinal por 60 s), mas ele está vivo: retoma.
      await this.open(s, START_DELAY_MS);
      return this.commit(s);
    }
    if (msg.t === 'hb') return;
    if (msg.t === 'sync') return safeSend(ws, JSON.stringify(feederView(s, now, s.round?.closed ? await this.getBoard() : null)));
    if (msg.t !== 'batch') return ws.close(4403, 'mensagem não permitida');
    // O lote vem com o `round.id` (único): lote de rodada antiga/cancelada pela pausa só
    // recebe "ok: false" (sem strike). Strike só para lote cedo demais DA rodada aberta.
    const round = msg.round;
    const w = batchWindow(s, round, now);
    if (w === 'early') return this.strike(ws);
    if (w === 'stale') return safeSend(ws, JSON.stringify({ t: 'ack', id, round, ok: false }));
    const r = s.round!;
    const votes = cleanBatch(msg.votes, s.settings.ignored, { start: r.start, end: r.end });
    closeQuestion(s, now, votes, await this.getBoard());
    s.lastBatchAt = now;
    await this.p.saveBoard(this.board!);
    safeSend(ws, JSON.stringify({ t: 'ack', id, round, ok: true }));
    await this.commit(s);
  }

  private async hostMessage(ws: HostSocket, s: SubathonState, msg: Record<string, unknown>, id: number | undefined) {
    const now = this.p.now();
    const reply = (data: Record<string, unknown>) => safeSend(ws, JSON.stringify({ id, ...data }));
    switch (msg.t) {
      case 'sync':
        return safeSend(ws, JSON.stringify(this.hostState(s, now, await this.getBoard())));
      case 'start':
      case 'resume': {
        const r = await this.start(s);
        return r.ok ? reply({ t: 'ok' }) : reply({ t: 'error', error: r.error });
      }
      case 'pause': {
        const r = pause(s, 'host', now);
        if (!r.ok) return reply({ t: 'error', error: r.error });
        if (r.changed) await this.commit(s);
        return reply({ t: 'ok' });
      }
      case 'rotate': {
        // Chave nova do overlay: a antiga (e os ingressos dela) deixa de valer na hora.
        const key = randomId(18);
        s.feederKeyHash = await sha256(key);
        s.feederGen += 1;
        s.updatedAt = now;
        for (const x of this.p.sockets('feeder')) x.ws.close(4401, 'chave do overlay trocada');
        await this.p.save(s);
        reply({ t: 'feederKey', key });
        return this.broadcast(s, 'host');
      }
      default:
        return reply({ t: 'error', error: 'mensagem desconhecida' });
    }
  }

  private limit(ws: HostSocket): Limit {
    let l = this.limits.get(ws);
    if (!l) this.limits.set(ws, (l = { sync: -Infinity, strikes: 0, strikeAt: -Infinity }));
    return l;
  }

  private strike(ws: HostSocket): void {
    const now = this.p.now();
    const l = this.limit(ws);
    if (now - l.strikeAt > STRIKE_WINDOW_MS) l.strikes = 0;
    l.strikeAt = now;
    if (++l.strikes > MAX_STRIKES) ws.close(4429, 'mensagens demais');
  }

  async closed(_ws: HostSocket, att: SubathonAtt) {
    const s = await this.room();
    if (!s) return;
    // Overlay caiu: o painel fica sabendo. A pausa (se ele não voltar) vem no próximo alarme.
    if (att.role === 'feeder') await this.broadcast(s, 'host');
  }

  /** Alarme: fim da pergunta (lote não veio), fim da revelação (próxima) e expiração. */
  async alarm() {
    const s = await this.room();
    this.alarmAt = null;
    if (!s) return;
    const now = this.p.now();
    if (isExpired(s, now)) {
      for (const { ws } of this.p.sockets()) ws.close(4410, 'sala expirada');
      this.state = null;
      this.board = null;
      await this.p.clear();
      return;
    }
    const action = tickAction(s, now, this.feederAlive(now));
    if (action === 'close-empty') {
      closeQuestion(s, now, [], await this.getBoard());
    } else if (action === 'pause-feeder') {
      pause(s, 'feeder', now);
    } else if (action === 'open-next') {
      await this.open(s);
    }
    if (action !== 'none') await this.commit(s);
    else await this.schedule(s);
  }

  /** Para os testes. */
  get snapshot() {
    return this.state;
  }
}

function safeSend(ws: HostSocket, data: string) {
  try {
    ws.send(data);
  } catch {
    /* conexão já fechando */
  }
}
