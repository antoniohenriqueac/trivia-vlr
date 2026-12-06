import type { D1Database, DurableObjectNamespace, DurableObjectState } from '@cloudflare/workers-types';
import { QueueHost, type QueuePlayer } from './queue';
import { recentSeen } from './store';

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
export async function createRankedRoom(env: { DB: D1Database | null; ROOMS: DurableObjectNamespace }, a: QueuePlayer, b: QueuePlayer) {
  const evitar = env.DB ? await recentSeen(env.DB, [a.playerId, b.playerId]).catch(() => []) : [];
  const players = [a, b].map((p) => ({ playerId: p.playerId, nickname: p.nickname }));
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = newRoomCode();
    const res = await env.ROOMS.get(env.ROOMS.idFromName(code)).fetch('https://sala/init-ranked', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, mode: 'duelo', players, evitar }),
    });
    if (res.status === 201) return (await res.json()) as { code: string; tickets: string[] };
    if (res.status !== 409) return null;
  }
  return null;
}

export class MatchQueue {
  private host: QueueHost;

  constructor(_ctx: DurableObjectState, env: Env) {
    this.host = new QueueHost({ now: () => Date.now(), createRoom: (a, b) => createRankedRoom(env, a, b) });
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const body = (await request.json().catch(() => null)) as { player?: QueuePlayer; playerId?: string } | null;
    if (request.method === 'POST' && url.pathname === '/beat' && body?.player) return json(await this.host.beat(body.player));
    if (request.method === 'POST' && url.pathname === '/leave' && body?.playerId) return json(this.host.leave(body.playerId));
    return json({ error: 'rota não encontrada' }, 404);
  }
}
