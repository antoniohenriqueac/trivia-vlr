import { registrarRecusa } from '../core/recusas';
import type { D1Database } from '@cloudflare/workers-types';
import { normalize } from '../../../src/game/match';
import { PROMPTS_PER_GAME } from '../../../src/game/scoring';
import { loadCalendar } from '../core/calendar';
import { todayBRT } from '../core/dates';
import { validateNickname } from '../core/nickname';
import { insertStreamSession } from '../db';
import { Signer, b64url, fromB64url, randomId, sha256 } from '../core/tickets';
import { isRoomCode, type HostSocket } from '../live/host';
import {
  MAX_OVERLAYS,
  MAX_SAVE_TRIES,
  MAX_STRIKES,
  MAX_VIEWERS,
  TALLY_MS,
  TICKETS_PER_IP,
  TICKETS_PER_SECOND,
  VOTE_COOLDOWN_MS,
  ban,
  buildTally,
  cleanTitle,
  cleanVote,
  currentRound,
  endMatch,
  hostMove,
  hostView,
  isExpired,
  newStream,
  nextWake,
  openRound,
  publicView,
  rematch,
  roundKey,
  sessionData,
  setHidden,
  setOptions,
  teamScore,
  tick,
  type OpResult,
  type StreamRole,
  type StreamState,
  type Vote,
} from './engine';

/**
 * Lógica de UMA sala do modo streamer, independente da Cloudflare (o Durable
 * Object em ./room.ts só faz a ponte). Testada em Node (test/stream-*.test.ts).
 *
 * Diferenças para o 1x1 (live/host.ts), pensadas para milhares de viewers:
 * - VOTO não salva nada no storage nem faz broadcast: muda a parcial em memória e
 *   o attachment do socket do viewer (`r` = round, `v` = texto). Se o objeto for
 *   recriado, a parcial é reconstruída percorrendo os sockets.
 * - Durante o round aberto, um alarme de ~1 s manda UM snapshot da parcial por
 *   papel (host / público / "só a contagem"), não uma mensagem por voto.
 * - Mudança de fase manda 3 strings (host, viewer, overlay) — a mesma para todos os viewers.
 * - Entrada de viewer não faz broadcast; o nº de viewers vai no snapshot.
 * - Queda do host NÃO é abandono: o round em andamento fecha pelo tempo e o
 *   próximo só abre quando ele voltar.
 */

export interface StreamAtt {
  role: StreamRole;
  /** Viewer/overlay: id anônimo da sala (vem do ingresso). */
  vid?: string;
  nick?: string;
  /** Voto ativo do viewer: round (`roundKey`) e texto. */
  r?: string;
  v?: string;
}

export interface StreamPlatform {
  load(): Promise<StreamState | undefined>;
  save(s: StreamState): Promise<void>;
  clear(): Promise<void>;
  setAlarm(at: number): Promise<void>;
  /** WebSockets abertos (opcionalmente só de um papel), com o attachment de cada um. */
  sockets(role?: StreamRole): { ws: HostSocket; att: StreamAtt }[];
  /** Grava o attachment do socket (sobrevive à hibernação). */
  attach(ws: HostSocket, att: StreamAtt): void;
  db: D1Database | null;
  now(): number;
}

export interface StreamPlayer {
  playerId: string;
  nickname: string;
}

export const MAX_MESSAGE_HOST = 2_048;
export const MAX_MESSAGE_VIEWER = 256;
/** Com a sala parada, o nº de viewers vai para o host/overlay no máximo a cada COUNT_MS. */
export const COUNT_MS = 3_000;

const enc = new TextEncoder();

/** Limites por socket: último voto, último sync e "strikes" (abusos recentes). */
interface Limit {
  last: number;
  sync: number;
  strikes: number;
  strikeAt: number;
}
/** Strikes esquecidos depois de STRIKE_WINDOW_MS sem abuso. */
export const STRIKE_WINDOW_MS = 10_000;

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

export class StreamHost {
  private state: StreamState | null = null;
  private loaded = false;
  /** Parcial do round atual: vid → voto (só em memória). */
  private votes = new Map<string, Vote>();
  /** De qual round é `votes` ('' = reconstruir dos attachments). */
  private votesFor = '';
  /** A parcial mudou desde o último snapshot (começa true: depois de hibernar, manda logo). */
  private dirty = true;
  private countDirty = false;
  private alarmAt: number | null = null;
  private peak = 0;
  private limits = new WeakMap<HostSocket, Limit>();
  /** Ingressos emitidos por hash de IP (em memória; o D1 não gasta escrita por viewer). */
  private ipTickets = new Map<string, number>();
  private burst = { sec: 0, n: 0 };
  private signer = new Signer();

  constructor(private p: StreamPlatform) {}

  private async room(): Promise<StreamState | null> {
    if (!this.loaded) {
      this.state = (await this.p.load()) ?? null;
      this.loaded = true;
    }
    return this.state;
  }

  // ------------------------------------------------------------ votos em memória

  private currentVotes(s: StreamState): Map<string, Vote> {
    const key = roundKey(s);
    if (this.votesFor !== key) {
      this.votes = new Map();
      this.votesFor = key;
      if (s.phase === 'open') {
        const banned = new Set(s.banned);
        for (const { att } of this.p.sockets('viewer')) {
          if (att.r !== key || !att.v || !att.vid || banned.has(att.vid)) continue;
          const v = cleanVote(att.v);
          if (v) this.votes.set(att.vid, { vid: att.vid, ...v, nick: att.nick });
        }
      }
    }
    return this.votes;
  }
  private voteList = (s: StreamState) => () => [...this.currentVotes(s).values()];

  // ------------------------------------------------------------ envio

  private extras(exclude?: HostSocket) {
    const viewers = this.p.sockets('viewer').filter((x) => x.ws !== exclude).length;
    if (viewers > this.peak) this.peak = viewers;
    return { viewers, hostOnline: this.p.sockets('host').some((x) => x.ws !== exclude) };
  }

  private viewFor(s: StreamState, role: StreamRole, x: { viewers: number; hostOnline: boolean }) {
    const now = this.p.now();
    return JSON.stringify(role === 'host' ? hostView(s, now, x) : publicView(s, role, now, x));
  }

  /** Uma string por papel (não por viewer). */
  private broadcast(s: StreamState, only?: StreamRole, exclude?: HostSocket) {
    const x = this.extras(exclude);
    const cache = new Map<StreamRole, string>();
    for (const { ws, att } of this.p.sockets(only)) {
      if (ws === exclude) continue;
      if (!cache.has(att.role)) cache.set(att.role, this.viewFor(s, att.role, x));
      safeSend(ws, cache.get(att.role)!);
    }
  }

  /** Snapshot da parcial (round aberto): host = tudo; público = filtrado; quem não votou (sem parcial pública) = só a contagem. */
  private sendTally(s: StreamState, to?: { ws: HostSocket; att: StreamAtt }) {
    if (s.phase !== 'open') return;
    const votes = this.currentVotes(s);
    const x = this.extras();
    const n = s.rounds.length - 1;
    let host: string | undefined;
    let pub: string | undefined;
    let bare: string | undefined;
    const pick = (att: StreamAtt) => {
      if (att.role === 'host') {
        return (host ??= JSON.stringify({ t: 'tally', round: n, viewers: x.viewers, ...buildTally(votes.values(), { hidden: s.hidden, minVotes: s.options.minVotes, forHost: true, showNames: s.options.showNames }) }));
      }
      if (att.role === 'overlay' || s.options.publicTally || (att.vid && votes.has(att.vid))) {
        return (pub ??= JSON.stringify({ t: 'tally', round: n, viewers: x.viewers, ...buildTally(votes.values(), { hidden: s.hidden, minVotes: s.options.minVotes, forHost: false }) }));
      }
      return (bare ??= JSON.stringify({ t: 'tally', round: n, viewers: x.viewers, total: votes.size, top: null }));
    };
    for (const sock of to ? [to] : this.p.sockets()) safeSend(sock.ws, pick(sock.att));
  }

  /** Grava a partida no D1 uma vez (INSERT OR IGNORE; se falhar, o alarme tenta de novo, até MAX_SAVE_TRIES). */
  private async persist(s: StreamState) {
    const r = s.result;
    if (!r || r.saved || r.tries >= MAX_SAVE_TRIES) return;
    if (!this.p.db) {
      r.saved = true;
      return;
    }
    try {
      const played = s.rounds.filter((x) => x.stats);
      await insertStreamSession(this.p.db, {
        sessionId: r.sessionId,
        roomCode: s.code,
        hostId: s.host.playerId,
        mode: `stream_${s.mode}`,
        date: todayBRT(new Date(r.endedAt)),
        score: teamScore(s),
        rounds: played.length,
        hits: played.filter((x) => x.entry.answerId).length,
        viewersPeak: s.viewersPeak,
        voters: s.voters.length,
        votes: s.votes,
        data: sessionData(s),
        startedAt: s.startedAt ?? r.endedAt,
        endedAt: r.endedAt,
        perRound: played.map((x, i) => ({
          round: i,
          promptId: x.promptId,
          teamAnswerId: x.entry.answerId,
          teamPoints: x.entry.points,
          topText: x.stats!.topText,
          topVotes: x.stats!.topVotes,
          topValid: x.stats!.topValid,
          voters: x.stats!.voters,
          correctVoters: x.stats!.correctVoters,
        })),
      });
      r.saved = true;
    } catch (e) {
      // Tabela ausente (migration não aplicada) ou D1 fora: loga e segue — a sala não cai.
      r.tries++;
      console.error('falha ao gravar a live (stream_sessions/stream_rounds)', e);
    }
  }

  /** Salva, reagenda o alarme e manda o estado (para todos ou só para o host). */
  private async commit(s: StreamState, audience: 'all' | 'host' = 'all') {
    if (this.peak > s.viewersPeak) s.viewersPeak = this.peak;
    await this.persist(s);
    await this.p.save(s);
    this.alarmAt = null;
    await this.schedule(s);
    this.broadcast(s, audience === 'host' ? 'host' : undefined);
  }

  private async schedule(s: StreamState, extra = Infinity) {
    const now = this.p.now();
    let at = Math.min(nextWake(s), extra);
    if (s.phase === 'open') at = Math.min(at, now + TALLY_MS);
    if (this.countDirty) at = Math.min(at, now + COUNT_MS);
    if (this.alarmAt !== null && this.alarmAt <= at) return;
    this.alarmAt = at;
    await this.p.setAlarm(at);
  }

  /** Depois de fechar um round: cada viewer que votou fica sabendo se o palpite valia (só agora). */
  private sendVerdicts(round: number, valid: Map<string, boolean> | null | undefined, key: string) {
    if (!valid) return;
    for (const { ws, att } of this.p.sockets('viewer')) {
      if (att.r !== key || !att.v) continue;
      safeSend(ws, JSON.stringify({ t: 'you', round, vote: att.v, valid: valid.get(normalize(att.v)) ?? false }));
    }
  }

  // ------------------------------------------------------------ HTTP interno (chamado pelo Worker)

  async handle(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const now = this.p.now();
    const body = req.method === 'POST' ? ((await req.json().catch(() => null)) as Record<string, unknown> | null) : null;
    if (req.method === 'POST' && url.pathname === '/init') {
      const player = body?.player as StreamPlayer | undefined;
      const code = typeof body?.code === 'string' ? body.code : '';
      if (!player?.playerId || !isRoomCode(code) || (body?.mode ?? 'trivia') !== 'trivia') return json({ error: 'pedido inválido' }, 400);
      const title = cleanTitle(body?.title);
      if (!title.ok) return json({ error: title.error }, 400);
      const existing = await this.room();
      if (existing && !isExpired(existing, now)) return json({ error: 'código em uso' }, 409);
      const ticket = randomId(24);
      const s = newStream(code, title.title, { playerId: player.playerId, nickname: player.nickname, ticketHash: await sha256(ticket) }, randomId(32), now);
      this.state = s;
      this.votesFor = '';
      await this.commit(s);
      return json({ code, mode: s.mode, title: s.title, hostTicket: ticket }, 201);
    }
    const s = await this.room();
    if (!s || isExpired(s, now)) return json({ error: 'sala não encontrada ou expirada' }, 404);
    if (req.method === 'GET' && url.pathname === '/info') {
      const x = this.extras();
      return json({
        code: s.code,
        mode: s.mode,
        title: s.title,
        host: s.host.nickname,
        hostOnline: x.hostOnline,
        phase: s.phase,
        viewers: x.viewers,
        round: s.rounds.length,
        total: s.promptIds.length || PROMPTS_PER_GAME,
      });
    }
    if (req.method === 'POST' && url.pathname === '/host') {
      const player = body?.player as StreamPlayer | undefined;
      if (!player?.playerId) return json({ error: 'pedido inválido' }, 400);
      if (player.playerId !== s.host.playerId) return json({ error: 'só quem criou a sala pode apresentar a live' }, 403);
      const ticket = randomId(24);
      s.host.ticketHash = await sha256(ticket);
      s.host.nickname = player.nickname;
      await this.commit(s, 'host');
      return json({ code: s.code, mode: s.mode, title: s.title, hostTicket: ticket });
    }
    if (req.method === 'POST' && url.pathname === '/viewer') return this.issueViewer(s, body, now);
    return json({ error: 'rota não encontrada' }, 404);
  }

  /** Ingresso anônimo (viewer ou overlay), com limites por IP e por segundo — em memória, sem escrita no D1. */
  private async issueViewer(s: StreamState, body: Record<string, unknown> | null, now: number): Promise<Response> {
    const role: StreamRole = body?.as === 'overlay' ? 'overlay' : 'viewer';
    const ip = typeof body?.ip === 'string' ? body.ip.slice(0, 80) : 'sem-ip';
    let nick = '';
    if (role === 'viewer' && typeof body?.nick === 'string' && body.nick.trim()) {
      const v = validateNickname(body.nick);
      if (!v.ok) return json({ error: v.error }, 400);
      nick = v.nickname;
    }
    const sec = Math.floor(now / 1000);
    if (this.burst.sec !== sec) this.burst = { sec, n: 0 };
    if (this.burst.n >= TICKETS_PER_SECOND) return json({ error: 'muita gente entrando ao mesmo tempo, tente em instantes' }, 429);
    const ipKey = `${role}:${ip}`;
    const used = this.ipTickets.get(ipKey) ?? 0;
    if (used >= TICKETS_PER_IP) return json({ error: 'muitos ingressos desta conexão nesta sala' }, 429);
    const full = role === 'viewer' ? this.p.sockets('viewer').length >= MAX_VIEWERS : this.p.sockets('overlay').length >= MAX_OVERLAYS;
    if (full) return json({ error: 'sala cheia — acompanhe pela live' }, 409);
    this.burst.n++;
    if (this.ipTickets.size > 50_000) this.ipTickets.clear();
    this.ipTickets.set(ipKey, used + 1);
    const vid = randomId(12);
    const payload = `${role === 'viewer' ? 'v' : 'o'}.${vid}.${b64url(enc.encode(nick))}`;
    return json({ code: s.code, role, ticket: `${payload}.${await this.sign(s.secret, payload)}` }, 201);
  }

  private sign(secret: string, data: string): Promise<string> {
    return this.signer.sign(secret, data);
  }

  /** Papel do dono do ingresso (para aceitar o WebSocket), ou null. Viewer banido = null. */
  async authorize(ticket: string | null): Promise<StreamAtt | null> {
    if (!ticket || ticket.length > 200) return null;
    const s = await this.room();
    if (!s || isExpired(s, this.p.now())) return null;
    const m = /^([vo])\.([A-Za-z0-9_-]{8,40})\.([A-Za-z0-9_-]*)\.([A-Za-z0-9_-]+)$/.exec(ticket);
    if (m) {
      if ((await this.sign(s.secret, `${m[1]}.${m[2]}.${m[3]}`)) !== m[4]) return null;
      if (s.banned.includes(m[2])) return null;
      let nick = '';
      try {
        nick = fromB64url(m[3]).slice(0, 20);
      } catch {
        return null;
      }
      return m[1] === 'v' ? { role: 'viewer', vid: m[2], ...(nick ? { nick } : {}) } : { role: 'overlay', vid: m[2] };
    }
    return (await sha256(ticket)) === s.host.ticketHash ? { role: 'host' } : null;
  }

  // ------------------------------------------------------------ WebSocket

  /** Socket aceito: manda o estado completo do papel (reconexão sem perder nada; o voto do viewer volta pelo vid). */
  async connected(ws: HostSocket, att: StreamAtt) {
    const s = await this.room();
    if (!s) return ws.close(4404, 'sala não encontrada');
    const now = this.p.now();
    const key = roundKey(s);
    const t = tick(s, now, this.voteList(s));
    if (att.role === 'viewer') {
      if (att.vid && s.banned.includes(att.vid)) return ws.close(4403, 'removido pelo streamer');
      if (this.p.sockets('viewer').length > MAX_VIEWERS) return ws.close(4409, 'sala cheia');
      // Voltou (outra aba, recarregou): o voto do round continua valendo.
      const mine = att.vid ? this.currentVotes(s).get(att.vid) : undefined;
      if (mine && s.phase === 'open') this.p.attach(ws, { ...att, r: roundKey(s), v: mine.text });
      this.countDirty = true;
    } else if (att.role === 'overlay') {
      if (this.p.sockets('overlay').length > MAX_OVERLAYS) return ws.close(4409, 'overlays demais nesta sala');
      this.countDirty = true;
    }
    if (t.changed || att.role === 'host') {
      // Host (re)conectou: todo mundo vê "streamer online". Viewer entrando NÃO faz broadcast.
      await this.commit(s);
      this.sendVerdicts(s.rounds.length - 1, t.closed, key);
    } else {
      safeSend(ws, this.viewFor(s, att.role, this.extras()));
      await this.schedule(s);
    }
    this.sendTally(s, { ws, att });
    if (att.role === 'viewer' && att.vid) {
      const mine = this.currentVotes(s).get(att.vid);
      safeSend(ws, JSON.stringify({ t: 'you', round: s.rounds.length - 1, vote: s.phase === 'open' ? mine?.text ?? null : null }));
    }
  }

  async message(ws: HostSocket, att: StreamAtt, raw: string | ArrayBuffer) {
    const s = await this.room();
    if (!s) return ws.close(4404, 'sala não encontrada');
    const max = att.role === 'host' ? MAX_MESSAGE_HOST : MAX_MESSAGE_VIEWER;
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
    if (att.role === 'host') return this.hostMessage(ws, s, msg, id);
    if (msg.t === 'sync') {
      // No máximo um "sync" por segundo por socket (cada um serializa o estado inteiro).
      const l = this.limit(ws);
      if (now - l.sync < VOTE_COOLDOWN_MS) return this.strike(ws);
      l.sync = now;
      safeSend(ws, this.viewFor(s, att.role, this.extras()));
      this.sendTally(s, { ws, att });
      return;
    }
    // Overlay é só leitura; viewer só vota. Mensagem de outro papel derruba o socket.
    if (att.role !== 'viewer' || (msg.t !== 'vote' && msg.t !== 'unvote')) return ws.close(4403, 'mensagem não permitida');
    return this.vote(ws, att, s, msg, id);
  }

  private limit(ws: HostSocket): Limit {
    let l = this.limits.get(ws);
    if (!l) this.limits.set(ws, (l = { last: -Infinity, sync: -Infinity, strikes: 0, strikeAt: -Infinity }));
    return l;
  }

  /** Socket mandando demais (ou lixo): descarta em silêncio; reincidente (em pouco tempo) é fechado com 4429. */
  private strike(ws: HostSocket): void {
    const now = this.p.now();
    const l = this.limit(ws);
    if (now - l.strikeAt > STRIKE_WINDOW_MS) l.strikes = 0;
    l.strikeAt = now;
    if (++l.strikes > MAX_STRIKES) ws.close(4429, 'mensagens demais');
  }

  private async vote(ws: HostSocket, att: StreamAtt, s: StreamState, msg: Record<string, unknown>, id: number | undefined) {
    const now = this.p.now();
    const l = this.limit(ws);
    // Cooldown de 1 s: o voto é descartado em silêncio.
    if (now - l.last < VOTE_COOLDOWN_MS) return this.strike(ws);
    l.last = now;
    const key = roundKey(s);
    const t = tick(s, now, this.voteList(s));
    if (t.changed) {
      await this.commit(s);
      this.sendVerdicts(s.rounds.length - 1, t.closed, key);
    }
    if (!att.vid || s.banned.includes(att.vid)) return ws.close(4403, 'removido pelo streamer');
    if (s.phase !== 'open' || now > s.roundEnd) return safeSend(ws, JSON.stringify({ t: 'error', id, error: 'a votação desta pergunta está fechada' }));
    const votes = this.currentVotes(s);
    if (msg.t === 'unvote') {
      votes.delete(att.vid);
      this.p.attach(ws, { role: att.role, vid: att.vid, ...(att.nick ? { nick: att.nick } : {}) });
      this.dirty = true;
      return safeSend(ws, JSON.stringify({ t: 'you', id, round: s.rounds.length - 1, vote: null }));
    }
    const v = cleanVote(msg.text);
    // Recusa só por FORMATO (vazio, longo, palavrão) — nunca diz se o palpite está certo.
    if (!v) return safeSend(ws, JSON.stringify({ t: 'error', id, error: 'palpite não aceito (vazio, longo demais ou com palavrão)' }));
    // Um voto ativo por viewer: trocar substitui o anterior (a contagem não duplica).
    votes.delete(att.vid);
    votes.set(att.vid, { vid: att.vid, ...v, nick: att.nick });
    this.p.attach(ws, { ...att, r: key, v: v.text });
    this.dirty = true;
    safeSend(ws, JSON.stringify({ t: 'you', id, round: s.rounds.length - 1, vote: v.text }));
  }

  private async hostMessage(ws: HostSocket, s: StreamState, msg: Record<string, unknown>, id: number | undefined) {
    const now = this.p.now();
    const key = roundKey(s);
    const votes = this.voteList(s);
    let r: OpResult & { closed?: Map<string, boolean> | null };
    let audience: 'all' | 'host' = 'all';
    switch (msg.t) {
      case 'sync': {
        const t = tick(s, now, votes);
        if (t.changed) {
          await this.commit(s);
          this.sendVerdicts(s.rounds.length - 1, t.closed, key);
        } else safeSend(ws, this.viewFor(s, 'host', this.extras()));
        this.sendTally(s, { ws, att: { role: 'host' } });
        return;
      }
      case 'open': {
        tick(s, now, votes);
        // O calendário secreto vem do D1 (cacheado): a live não sorteia diárias próximas.
        const cal = s.promptIds.length || !this.p.db ? null : await loadCalendar(this.p.db, new Date(now)).catch(() => null);
        r = openRound(s, now, cal);
        break;
      }
      case 'answer':
      case 'hint':
      case 'pass':
        r = hostMove(s, msg, now, votes);
        break;
      case 'end':
        r = endMatch(s, now, votes);
        break;
      case 'rematch':
        r = rematch(s, now);
        break;
      case 'options':
        r = setOptions(s, msg, now);
        this.dirty = true;
        break;
      case 'hide':
      case 'unhide':
        r = setHidden(s, msg.text, msg.t === 'hide', now);
        this.dirty = true;
        audience = 'host';
        break;
      case 'ban': {
        r = ban(s, msg.vid, now);
        if (r.ok && r.changed) {
          this.currentVotes(s).delete(msg.vid as string);
          this.dirty = true;
          for (const x of this.p.sockets('viewer')) if (x.att.vid === msg.vid) x.ws.close(4403, 'removido pelo streamer');
        }
        audience = 'host';
        break;
      }
      default:
        r = { ok: false, error: 'mensagem desconhecida' };
    }
    if (!r.ok) safeSend(ws, JSON.stringify({ t: 'error', id, error: r.error }));
    // `miss`/`suggest` (o "Você quis dizer…?") vão SÓ para o host, nunca em broadcast.
    else if (r.reply) {
      // Palpite do streamer recusado: o texto fica anotado para o dono (core/recusas.ts); não vai para a tela.
      const { promptId, ...reply } = r.reply as { promptId?: unknown; kind?: unknown; text?: unknown; name?: unknown };
      safeSend(ws, JSON.stringify({ t: 'reply', id, ...reply }));
      if (typeof promptId === 'string' && typeof reply.text === 'string' && (reply.kind === 'miss' || reply.kind === 'suggest'))
        await registrarRecusa(this.p.db, promptId, reply.text, reply.kind === 'suggest' && typeof reply.name === 'string' ? reply.name : '', this.p.now());
    }
    if (r.ok ? r.changed : r.closed) {
      await this.commit(s, audience);
      this.sendVerdicts(Number(key.split(':')[1]), r.closed, key);
    }
    if (this.dirty && s.phase === 'open') {
      this.sendTally(s);
      this.dirty = false;
    }
  }

  async closed(ws: HostSocket, att: StreamAtt) {
    const s = await this.room();
    if (!s) return;
    if (att.role === 'host') {
      // Sem abandono: só avisa que o streamer caiu (o round em andamento segue pelo relógio).
      this.broadcast(s, undefined, ws);
      return;
    }
    this.countDirty = true;
    await this.schedule(s);
  }

  /** Alarme: largada do round, fim por tempo, snapshot da parcial, nº de viewers, gravação, expiração. */
  async alarm() {
    const s = await this.room();
    this.alarmAt = null;
    if (!s) return;
    const now = this.p.now();
    if (isExpired(s, now)) {
      for (const { ws } of this.p.sockets()) ws.close(4410, 'sala expirada');
      this.state = null;
      this.votes = new Map();
      this.votesFor = '';
      await this.p.clear();
      return;
    }
    const key = roundKey(s);
    const t = tick(s, now, this.voteList(s));
    const unsaved = s.result && !s.result.saved && s.result.tries < MAX_SAVE_TRIES && now >= s.result.endedAt;
    if (t.changed || unsaved) {
      await this.commit(s);
      this.sendVerdicts(s.rounds.length - 1, t.closed, key);
    }
    if (s.phase === 'open' && (this.dirty || this.countDirty)) {
      this.sendTally(s);
      this.dirty = false;
      this.countDirty = false;
    } else if (this.countDirty) {
      const msg = JSON.stringify({ t: 'count', viewers: this.extras().viewers });
      for (const sock of [...this.p.sockets('host'), ...this.p.sockets('overlay')]) safeSend(sock.ws, msg);
      this.countDirty = false;
    }
    await this.schedule(s);
  }

  /** Para os testes e o painel: rodada atual. */
  get round() {
    return this.state ? currentRound(this.state) : null;
  }
}

function safeSend(ws: HostSocket, data: string) {
  try {
    ws.send(data);
  } catch {
    /* conexão já fechando */
  }
}
