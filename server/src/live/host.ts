import type { D1Database } from '@cloudflare/workers-types';
import { todayBRT } from '../core/dates';
import { insertLiveResults } from '../db';
import { applyRankedMatch } from '../ranked/store';
import { rodadasDeMaestria } from '../ranked/maestria';
import { applyDuplasMatch } from '../ranked/duplas-store';
import { registrarResultadoTorneio } from '../core/torneio';
import { RE_CODIGO_TORNEIO } from '../../../src/game/torneio';
import { chaveItem, type DueloItem } from './modes/duelo';
import { lerOpcoesSala } from '../../../src/game/duelo';
import { loadCalendar } from '../core/calendar';
import { registrarRecusa } from '../core/recusas';
import {
  LIVE_ONLY_MODES,
  LIVE_RESULT_MODE,
  RANKED_DUPLAS_RESULT_MODE,
  RANKED_RESULT_MODE,
  TORNEIO_RESULT_MODE,
  newRankedRoom,
  tickRanked,
  isExpired,
  isLink,
  isLiveMode,
  isRoomKind,
  isTeams,
  seatsOf,
  teamOf,
  linkDeadline,
  startSolo,
  join,
  move,
  forfeit,
  lerAvatarSala,
  lerPixelSala,
  newRoom,
  nextWake,
  requestRematch,
  setConnected,
  setReady,
  tick,
  view,
  type OpResult,
  type Registry,
  type RoomState,
} from './engine';
import { RULES } from './modes';

/**
 * Lógica de UMA sala ao vivo, independente da Cloudflare: o Durable Object
 * (./room.ts) só faz a ponte com o storage, o alarme e os WebSockets de verdade.
 * Assim dá para testar reconexão, abandono, alarmes e gravação no D1 em Node.
 *
 * Fluxo: o Worker autentica o jogador (token do /api/players) e chama /init ou
 * /join aqui; a sala devolve um INGRESSO aleatório só daquele assento. O
 * WebSocket se conecta com o ingresso (nunca com o token da conta). Toda mudança
 * de estado é salva, reagenda o alarme e manda a visão de cada um para os dois.
 */

export interface HostSocket {
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

export interface HostPlatform {
  load(): Promise<RoomState | undefined>;
  save(s: RoomState): Promise<void>;
  /** Apaga tudo da sala (expirada). */
  clear(): Promise<void>;
  setAlarm(at: number): Promise<void>;
  /** WebSockets abertos, com o assento de cada um. */
  sockets(): { ws: HostSocket; seat: number }[];
  /** A conexão ainda responde (ping recente)? */
  alive(ws: HostSocket): boolean;
  db: D1Database | null;
  now(): number;
}

export interface PlayerRef {
  playerId: string;
  nickname: string;
  /** Foto do perfil (o Worker consulta ao criar/entrar na sala). */
  avatar?: string | null;
  /** O último avatar pixel montado (o boneco do placar e da vitória). */
  pixel?: string | null;
}
/** O jogador como entra na sala: a foto só passa se for um avatar do site ou um endereço https. */
const sentar = (p: PlayerRef) => ({
  playerId: p.playerId,
  nickname: p.nickname,
  ...(p.avatar !== undefined ? { avatar: lerAvatarSala(p.avatar) } : {}),
  ...(p.pixel !== undefined ? { pixel: lerPixelSala(p.pixel) } : {}),
});

const CODE_RE = /^[A-HJKMNP-Z2-9]{6}$/;
export const isRoomCode = (s: string) => CODE_RE.test(s);
const MAX_MESSAGE = 2_048;
/** Intervalo da checagem de conexões durante a partida. */
export const LIVENESS_MS = 15_000;
/** Sem ping há mais que isso = conexão morta (o cliente pinga a cada 10 s). */
export const STALE_MS = 35_000;

const enc = new TextEncoder();
async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', enc.encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function newTicket(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

export class RoomHost {
  private state: RoomState | null = null;
  private loaded = false;

  constructor(
    private p: HostPlatform,
    private rules: Registry = RULES,
  ) {}

  private async room(): Promise<RoomState | null> {
    if (!this.loaded) {
      this.state = (await this.p.load()) ?? null;
      this.loaded = true;
    }
    return this.state;
  }

  /** Salva, reagenda o alarme, grava o resultado (se acabou) e manda o estado para todo mundo. */
  private async commit(s: RoomState) {
    await this.persistResult(s);
    await this.p.save(s);
    // Durante a partida, acorda também a cada LIVENESS_MS para notar conexões mortas.
    // (Desafio por link não tem abandono por conexão: não precisa.)
    const live = !isLink(s) && (s.phase === 'ready' || s.phase === 'playing') ? this.p.now() + LIVENESS_MS : Infinity;
    await this.p.setAlarm(Math.min(nextWake(s, this.rules), live));
    this.broadcast(s);
  }

  private broadcast(s: RoomState) {
    const now = this.p.now();
    const views = new Map<number, string>();
    for (const { ws, seat } of this.p.sockets()) {
      if (!views.has(seat)) views.set(seat, JSON.stringify(view(s, seat, now, this.rules)));
      try {
        ws.send(views.get(seat)!);
      } catch {
        /* conexão já fechando */
      }
    }
  }

  /** Grava a partida no D1 uma única vez (INSERT OR IGNORE; se falhar, o alarme tenta de novo). */
  private async persistResult(s: RoomState) {
    const r = s.result;
    if (!r || r.saved || s.seats.length < seatsOf(s.mode)) return;
    if (!this.p.db) {
      r.saved = true;
      return;
    }
    try {
      const date = todayBRT(new Date(r.endedAt));
      await insertLiveResults(
        this.p.db,
        s.seats.map((p, i) => {
          const o = r.outcomes[i];
          return {
            matchId: r.matchId,
            playerId: p.playerId,
            // Duplas: o "oponente" gravado é o primeiro da outra dupla (o resumo traz os quatro).
            opponentId: s.seats[isTeams(s) ? (teamOf(i) === 0 ? 2 : 0) : 1 - i].playerId,
            mode: s.torneio ? TORNEIO_RESULT_MODE : s.ranked ? (isTeams(s) ? RANKED_DUPLAS_RESULT_MODE : RANKED_RESULT_MODE) : LIVE_RESULT_MODE[s.mode],
            date,
            outcome: o.result,
            reason: r.reason,
            status: o.status,
            score: o.score,
            attempts: o.attempts,
            timeMs: o.timeMs,
            data: {
              kind: s.torneio ? 'torneio' : s.ranked ? 'ranked' : (s.kind ?? 'live'),
              ...(s.torneio ? { torneio: s.torneio } : {}),
              seat: i,
              ...(isTeams(s) ? { players: s.seats.map((x) => x.nickname) } : {}),
              matchNo: s.matchNo,
              startedAt: r.startedAt,
              endedAt: r.endedAt,
              winner: r.winner,
              game: r.summary,
            },
            now: r.endedAt,
          };
        }),
      );
      if (s.torneio) {
        // Campeonato: não mexe em liga; só avança a chave (resultado repetido não muda nada).
        await registrarResultadoTorneio(this.p.db, s.torneio, s.code, r.winner, r.reason, r.endedAt);
      } else if (s.ranked) {
        // Rating, pontos da semana e itens vistos (idempotente pela partida).
        const itens = ((r.summary as { itens?: DueloItem[] } | null)?.itens ?? []).slice(0, (r.summary as { rodadas?: unknown[] } | null)?.rodadas?.length ?? 0);
        if (isTeams(s)) {
          await applyDuplasMatch(this.p.db, { matchId: r.matchId, players: s.seats.map((p) => p.playerId), winner: r.winner, items: itens.map(chaveItem), now: r.endedAt });
        } else {
          await applyRankedMatch(this.p.db, {
            matchId: r.matchId,
            players: [s.seats[0].playerId, s.seats[1].playerId],
            winner: r.winner,
            items: itens.map(chaveItem),
            maestria: rodadasDeMaestria(r.summary),
            now: r.endedAt,
          });
        }
      }
      r.saved = true;
    } catch (e) {
      console.error('falha ao gravar partida 1x1', e);
    }
  }

  // ------------------------------------------------------------ HTTP interno (chamado pelo Worker)

  async handle(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const now = this.p.now();
    if (req.method === 'POST' && url.pathname === '/init') {
      const body = (await req.json().catch(() => null)) as { code?: string; mode?: string; kind?: string; player?: PlayerRef; opts?: unknown } | null;
      if (!body?.player || !body.code || !isRoomCode(body.code) || !isLiveMode(body.mode)) return json({ error: 'pedido inválido' }, 400);
      const kind = body.kind ?? 'live';
      if (!isRoomKind(kind)) return json({ error: 'pedido inválido' }, 400);
      if (kind === 'link' && LIVE_ONLY_MODES.includes(body.mode)) return json({ error: 'esse modo só existe ao vivo' }, 400);
      // Opções da sala: o Mapas (fotos ou callouts, e o nível) e o Duelo (só fotos ou só callouts).
      const opts = lerOpcoesSala(body.mode, body.opts);
      if (opts === 'erro') return json({ error: 'opções inválidas' }, 400);
      const existing = await this.room();
      if (existing && !isExpired(existing, now)) return json({ error: 'código em uso' }, 409);
      const ticket = newTicket();
      const s = newRoom(body.code, body.mode, { ...sentar(body.player), ticketHash: await sha256(ticket) }, now, kind, opts);
      this.state = s;
      await this.commit(s);
      return json({ code: s.code, mode: s.mode, kind, seat: 0, ticket, ...(opts ? { opts } : {}) }, 201);
    }
    if (req.method === 'POST' && url.pathname === '/init-ranked') {
      // Chamado só pela fila do ranked (nunca exposto pelo Worker): os dois já entram sentados.
      const body = (await req.json().catch(() => null)) as { code?: string; mode?: string; players?: PlayerRef[]; evitar?: string[]; leagues?: unknown[]; avatars?: unknown[]; pixels?: unknown[]; torneio?: unknown; ocultos?: unknown[] } | null;
      if (!body?.code || !isRoomCode(body.code) || !isLiveMode(body.mode) || body.players?.length !== seatsOf(body.mode)) return json({ error: 'pedido inválido' }, 400);
      // Confronto de campeonato: só o Duelo de Mapas 1x1.
      const torneio = body.torneio === undefined ? undefined : typeof body.torneio === 'string' && RE_CODIGO_TORNEIO.test(body.torneio) && body.mode === 'duelo' ? body.torneio : null;
      if (torneio === null) return json({ error: 'pedido inválido' }, 400);
      const existing = await this.room();
      if (existing && !isExpired(existing, now)) return json({ error: 'código em uso' }, 409);
      const tickets = body.players.map(() => newTicket());
      const hashes = await Promise.all(tickets.map(sha256));
      const s = newRankedRoom(body.code, body.mode, body.players.map((p, i) => ({ ...p, ticketHash: hashes[i] })), body.evitar ?? [], now, body.leagues, body.avatars, body.pixels, torneio);
      if (Array.isArray(body.ocultos) && body.ocultos.some((o) => o === true)) s.ocultos = body.players.map((_, i) => body.ocultos![i] === true);
      this.state = s;
      await this.commit(s);
      return json({ code: s.code, mode: s.mode, tickets }, 201);
    }
    const s = await this.room();
    if (!s || isExpired(s, now)) return json({ error: 'sala não encontrada ou expirada' }, 404);
    if (req.method === 'GET' && url.pathname === '/info') {
      tick(s, now, this.rules);
      return json({
        code: s.code,
        mode: s.mode,
        kind: s.kind ?? 'live',
        ...(s.torneio ? { torneio: s.torneio } : s.ranked ? { ranked: true } : {}),
        ...(s.opts ? { opts: s.opts } : {}),
        phase: s.phase,
        players: s.seats.map((p) => p.nickname),
        avatars: s.seats.map((p, i) => p.avatar ?? s.avatars?.[i] ?? null),
        ...(s.seats.some((p) => p.pixel) ? { pixels: s.seats.map((p) => p.pixel ?? null) } : {}),
        // Desafio por link: quem já jogou e quem ganhou (sem placar nem respostas), para a lista "Meus desafios".
        ...(isLink(s)
          ? { played: s.solo!.map((p) => p.status === 'done'), winner: s.result?.winner ?? null, expiresAt: s.phase === 'finished' ? null : linkDeadline(s) }
          : {}),
      });
    }
    if (req.method === 'GET' && url.pathname === '/watch') {
      // Espectador: vê o que o assento 0 vê (placar, a pista da rodada e as rodadas já fechadas), nunca
      // um palpite da rodada aberta. Só o Duelo de Mapas; o Worker decide quem pode assistir.
      if (s.mode !== 'duelo' || isLink(s) || s.seats.length < 2) return json({ error: 'só dá para assistir partidas do Duelo de Mapas' }, 409);
      tick(s, now, this.rules);
      return json({ playerIds: s.seats.map((p) => p.playerId), ...(s.torneio ? { torneio: s.torneio } : {}), view: { ...view(s, 0, now, this.rules), spectator: true } });
    }
    if (req.method === 'POST' && url.pathname === '/join') {
      const body = (await req.json().catch(() => null)) as { player?: PlayerRef } | null;
      if (!body?.player) return json({ error: 'pedido inválido' }, 400);
      const ticket = newTicket();
      const r = join(s, { ...sentar(body.player), ticketHash: await sha256(ticket) }, now);
      if (!r.ok) return json({ error: r.error }, r.status);
      await this.commit(s);
      return json({ code: s.code, mode: s.mode, kind: s.kind ?? 'live', seat: r.seat, ticket }, r.rejoined ? 200 : 201);
    }
    return json({ error: 'rota não encontrada' }, 404);
  }

  /** Assento dono do ingresso (para aceitar o WebSocket), ou null. */
  async seatForTicket(ticket: string | null): Promise<number | null> {
    if (!ticket || ticket.length > 100) return null;
    const s = await this.room();
    if (!s || isExpired(s, this.p.now())) return null;
    const h = await sha256(ticket);
    const seat = s.seats.findIndex((p) => p.ticketHash === h);
    return seat === -1 ? null : seat;
  }

  // ------------------------------------------------------------ WebSocket

  /** Socket aceito: marca o assento como conectado e manda o estado completo (reconexão sem perder nada). */
  async connected(ws: HostSocket, seat: number) {
    const s = await this.room();
    if (!s) return ws.close(4404, 'sala não encontrada');
    const now = this.p.now();
    tick(s, now, this.rules);
    setConnected(s, seat, true, now);
    await this.rankedTick(s, now);
    await this.commit(s);
  }

  /** Ranked: larga quando os dois conectam; depois do prazo, quem faltou perde. */
  private async rankedTick(s: RoomState, now: number) {
    if (!s.ranked || s.phase !== 'waiting') return;
    const cal = this.p.db ? await loadCalendar(this.p.db, new Date(now)).catch(() => null) : null;
    tickRanked(s, now, this.rules, cal);
  }

  async message(ws: HostSocket, seat: number, raw: string | ArrayBuffer) {
    const s = await this.room();
    if (!s) return ws.close(4404, 'sala não encontrada');
    if (typeof raw !== 'string' || raw.length > MAX_MESSAGE) return;
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    const now = this.p.now();
    const id = typeof msg.id === 'number' ? msg.id : undefined;
    setConnected(s, seat, true, now);
    let r: OpResult;
    switch (msg.t) {
      case 'sync':
        tick(s, now, this.rules);
        r = { ok: true, changed: true };
        break;
      case 'ready': {
        if (s.ranked) {
          r = { ok: false, error: 'no competitivo a partida larga sozinha' };
          break;
        }
        // O calendário secreto vem do D1 (cacheado): o jogo sorteado não pode ser a diária de ninguém.
        const cal = this.p.db ? await loadCalendar(this.p.db, new Date(now)).catch(() => null) : null;
        tick(s, now, this.rules);
        r = setReady(s, seat, msg.ready !== false, now, this.rules, cal);
        break;
      }
      case 'start': {
        const cal = this.p.db ? await loadCalendar(this.p.db, new Date(now)).catch(() => null) : null;
        r = startSolo(s, seat, now, this.rules, cal);
        break;
      }
      case 'move':
        r = move(s, seat, (msg.m ?? {}) as Record<string, unknown>, now, this.rules);
        break;
      case 'forfeit':
        r = forfeit(s, seat, now, this.rules);
        break;
      case 'rematch':
        r = requestRematch(s, seat, now);
        break;
      default:
        r = { ok: false, error: 'mensagem desconhecida' };
    }
    await this.rankedTick(s, now);
    if (!r.ok) ws.send(JSON.stringify({ t: 'error', id, error: r.error }));
    else if (r.reply) {
      // Palpite da Trivia recusado: o texto fica anotado para o dono (core/recusas.ts); não vai para o jogador.
      const { promptId, ...reply } = r.reply as { promptId?: unknown; kind?: unknown; text?: unknown; name?: unknown };
      ws.send(JSON.stringify({ t: 'reply', id, ...reply }));
      if (typeof promptId === 'string' && typeof reply.text === 'string' && (reply.kind === 'miss' || reply.kind === 'suggest'))
        await registrarRecusa(this.p.db, promptId, reply.text, reply.kind === 'suggest' && typeof reply.name === 'string' ? reply.name : '', now);
    }
    await this.commit(s);
  }

  async closed(_ws: HostSocket, seat: number) {
    const s = await this.room();
    if (!s) return;
    const now = this.p.now();
    // Pode haver outra aba/conexão do mesmo jogador ainda aberta.
    const still = this.p.sockets().some((x) => x.seat === seat && x.ws !== _ws && this.p.alive(x.ws));
    if (!still && setConnected(s, seat, false, now)) {
      tick(s, now, this.rules);
      await this.commit(s);
    }
  }

  /** Alarme: avança o relógio, detecta conexões mortas (celular trocou de rede), expira salas paradas. */
  async alarm() {
    const s = await this.room();
    if (!s) return;
    const now = this.p.now();
    if (isExpired(s, now)) {
      for (const { ws } of this.p.sockets()) ws.close(4410, 'sala expirada');
      this.state = null;
      await this.p.clear();
      return;
    }
    const live = new Set(this.p.sockets().filter((x) => this.p.alive(x.ws)).map((x) => x.seat));
    s.seats.forEach((p, seat) => {
      if (p.connected && !live.has(seat)) setConnected(s, seat, false, now);
    });
    await this.rankedTick(s, now);
    tick(s, now, this.rules);
    await this.commit(s);
  }
}
