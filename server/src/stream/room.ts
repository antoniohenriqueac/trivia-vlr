import type { D1Database, DurableObjectState, WebSocket as CfWebSocket } from '@cloudflare/workers-types';
import type { HostSocket } from '../live/host';
import { StreamHost, type StreamAtt } from './host';
import { aplicarVotos } from '../core/votos';
import type { StreamRole, StreamState } from './engine';

/**
 * Durable Object de UMA sala do modo streamer (classe própria, separada do LiveRoom
 * do 1x1: binding STREAMS, migration "v2-salas-streamer", SQLite como o plano gratuito exige).
 *
 * WebSocket Hibernation API: `ctx.acceptWebSocket` com o papel como tag (host,
 * viewer, overlay) e o voto do viewer no attachment do socket — assim a parcial é
 * reconstruída sem escrita no storage. O "ping" do cliente é respondido pela própria
 * Cloudflare (setWebSocketAutoResponse), sem acordar o objeto.
 * Toda a lógica está em StreamHost (./host.ts), testada em Node.
 */

interface Env {
  DB: D1Database;
}

const STATE_KEY = 'stream';
const ROLES: StreamRole[] = ['host', 'viewer', 'overlay'];

export class StreamRoom {
  private host: StreamHost;
  /** Para a raridade da Trivia votada pelo dono (core/votos.ts). */
  private db: D1Database | null;

  constructor(
    private ctx: DurableObjectState,
    env: Env,
  ) {
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    this.db = env.DB ?? null;
    const att = (ws: CfWebSocket) => ws.deserializeAttachment() as StreamAtt | null;
    this.host = new StreamHost({
      load: () => ctx.storage.get<StreamState>(STATE_KEY),
      save: (s) => ctx.storage.put(STATE_KEY, s),
      clear: async () => {
        await ctx.storage.deleteAlarm();
        await ctx.storage.deleteAll();
      },
      setAlarm: (at) => ctx.storage.setAlarm(at),
      sockets: (role) =>
        ctx
          .getWebSockets(role)
          .filter((ws) => ws.readyState === 1) // 1 = OPEN
          .map((ws) => ({ ws: ws as unknown as HostSocket, att: att(ws)! }))
          .filter((x) => x.att && ROLES.includes(x.att.role)),
      attach: (ws, a) => (ws as unknown as CfWebSocket).serializeAttachment(a),
      db: env.DB ?? null,
      now: () => Date.now(),
    });
  }

  async fetch(request: Request): Promise<Response> {
    await aplicarVotos(this.db, Date.now());
    const url = new URL(request.url);
    if (!url.pathname.endsWith('/ws')) return this.host.handle(request);
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('esperado WebSocket', { status: 426 });
    }
    const a = await this.host.authorize(url.searchParams.get('ticket'));
    if (!a) return new Response('ingresso inválido', { status: 403 });
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server as unknown as CfWebSocket, [a.role]);
    (server as unknown as CfWebSocket).serializeAttachment(a);
    await this.host.connected(server as unknown as HostSocket, a);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: CfWebSocket, message: string | ArrayBuffer) {
    const a = ws.deserializeAttachment() as StreamAtt | null;
    if (!a || !ROLES.includes(a.role)) return ws.close(4400, 'sem papel');
    await aplicarVotos(this.db, Date.now());
    await this.host.message(ws as unknown as HostSocket, a, message);
  }

  async webSocketClose(ws: CfWebSocket) {
    const a = ws.deserializeAttachment() as StreamAtt | null;
    if (a && ROLES.includes(a.role)) await this.host.closed(ws as unknown as HostSocket, a);
  }

  async webSocketError(ws: CfWebSocket) {
    await this.webSocketClose(ws);
  }

  async alarm() {
    await aplicarVotos(this.db, Date.now());
    await this.host.alarm();
  }
}
