import type { D1Database, DurableObjectNamespace, DurableObjectState } from '@cloudflare/workers-types';
import { QueueHost, type QueuePlayer } from './queue';
import { DuoQueueHost, type DuoPlayer } from './queue-duplas';
import { avatarSql, recentSeen } from './store';

/**
 * Durable Object ÚNICO da fila do ranked (nome fixo "fila"). A fila vive só na memória: se o
 * objeto for reciclado, quem estava procurando entra de novo na próxima batida. Ao parear,
 * cria a sala dos dois no Durable Object das salas 1x1 (rota interna /init-ranked).
 */

interface Env {
  DB: D1Database;
  ROOMS: DurableObjectNamespace;
}

const ROOM_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newRoomCode = () => [...crypto.getRandomValues(new Uint8Array(6))].map((b) => ROOM_ALPHABET[b % ROOM_ALPHABET.length]).join('');
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

/** Cria a sala ranked de dois jogadores num namespace de salas. Compartilhado com os testes. */
async function leaguesOf(db: D1Database, ids: string[]): Promise<(number | null)[]> {
  const rows = await db
    .prepare(`SELECT player_id AS id, league FROM ranked_players WHERE player_id IN (${ids.map(() => '?').join(', ')})`)
    .bind(...ids)
    .all<{ id: string; league: number | null }>();
  return ids.map((id) => rows.results.find((r) => r.id === id)?.league ?? null);
}

/** Foto de cada um (a mesma do perfil: avatar do site ou da conta ligada; null = sem foto ou escondida). */
async function avatarsOf(db: D1Database, ids: string[]): Promise<(string | null)[]> {
  const rows = await Promise.all(ids.map((id) => db.prepare(`SELECT ${avatarSql('?1')} AS avatar`).bind(id).first<{ avatar: string | null }>()));
  return rows.map((r) => r?.avatar ?? null);
}

/** O último avatar pixel de cada um (o boneco do placar e da vitória; null = nunca montou). */
async function pixelsOf(db: D1Database, ids: string[]): Promise<(string | null)[]> {
  const rows = await Promise.all(ids.map((id) => db.prepare('SELECT avatar_pixel AS pixel FROM players WHERE id = ?').bind(id).first<{ pixel: string | null }>()));
  return rows.map((r) => r?.pixel ?? null);
}

export async function createRankedRoom(env: { DB: D1Database | null; ROOMS: DurableObjectNamespace }, a: QueuePlayer, b: QueuePlayer) {
  const evitar = env.DB ? await recentSeen(env.DB, [a.playerId, b.playerId]).catch(() => []) : [];
  const players = [a, b].map((p) => ({ playerId: p.playerId, nickname: p.nickname }));
  // A liga de cada um vai para a sala (o placar mostra o emblema); null = ainda na colocação.
  const leagues = env.DB ? await leaguesOf(env.DB, [a.playerId, b.playerId]).catch(() => [null, null]) : [null, null];
  const avatars = env.DB ? await avatarsOf(env.DB, [a.playerId, b.playerId]).catch(() => [null, null]) : [null, null];
  const pixels = env.DB ? await pixelsOf(env.DB, [a.playerId, b.playerId]).catch(() => [null, null]) : [null, null];
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = newRoomCode();
    const res = await env.ROOMS.get(env.ROOMS.idFromName(code)).fetch('https://sala/init-ranked', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, mode: 'duelo', players, evitar, leagues, avatars, pixels, ocultos: [!!a.oculto, !!b.oculto] }),
    });
    if (res.status === 201) return (await res.json()) as { code: string; tickets: string[] };
    if (res.status !== 409) return null;
  }
  return null;
}

/** Cria a sala da fila de duplas: quatro jogadores já sentados (0 e 1 contra 2 e 3). */
export async function createDuplasRankedRoom(env: { DB: D1Database | null; ROOMS: DurableObjectNamespace }, quatro: { playerId: string; nickname: string }[]) {
  const ids = quatro.map((p) => p.playerId);
  const evitar = env.DB ? await recentSeen(env.DB, ids).catch(() => []) : [];
  const players = quatro.map((p) => ({ playerId: p.playerId, nickname: p.nickname }));
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = newRoomCode();
    const res = await env.ROOMS.get(env.ROOMS.idFromName(code)).fetch('https://sala/init-ranked', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, mode: 'duplas', players, evitar }),
    });
    if (res.status === 201) return (await res.json()) as { code: string; tickets: string[] };
    if (res.status !== 409) return null;
  }
  return null;
}

export class MatchQueue {
  private host: QueueHost;
  /** A fila de duplas (2v2) mora no mesmo objeto: quem entra em uma sai da outra. */
  private duplas: DuoQueueHost;

  constructor(_ctx: DurableObjectState, env: Env) {
    this.host = new QueueHost({ now: () => Date.now(), createRoom: (a, b) => createRankedRoom(env, a, b) });
    this.duplas = new DuoQueueHost({ now: () => Date.now(), createRoom: (quatro) => createDuplasRankedRoom(env, quatro) });
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const body = (await request.json().catch(() => null)) as { player?: QueuePlayer; duo?: DuoPlayer; playerId?: string } | null;
    if (request.method === 'POST' && url.pathname === '/beat' && body?.player) {
      this.duplas.leave(body.player.playerId);
      return json(await this.host.beat(body.player));
    }
    if (request.method === 'POST' && url.pathname === '/beat-duplas' && body?.duo) {
      this.host.leave(body.duo.playerId);
      return json(await this.duplas.beat(body.duo));
    }
    if (request.method === 'POST' && url.pathname === '/leave' && body?.playerId) {
      this.duplas.leave(body.playerId);
      return json(this.host.leave(body.playerId));
    }
    if (request.method === 'POST' && url.pathname === '/leave-duplas' && body?.playerId) return json(this.duplas.leave(body.playerId));
    return json({ error: 'rota não encontrada' }, 404);
  }
}
