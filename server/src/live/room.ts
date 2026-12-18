import type { D1Database, DurableObjectState, WebSocket as CfWebSocket } from '@cloudflare/workers-types';
import { RoomHost, STALE_MS, type HostSocket } from './host';
import { prepararCameras } from '../core/mapas';
import { aplicarVotos } from '../core/votos';
import type { RoomState } from './engine';

/**
 * Durable Object de UMA sala 1x1 (um objeto por código de sala, com SQLite —
 * `new_sqlite_classes` no wrangler.toml, que é o que o plano gratuito aceita).
 *
 * Usa a WebSocket Hibernation API: `ctx.acceptWebSocket` + os handlers
 * `webSocketMessage`/`webSocketClose` + `alarm`. Entre uma jogada e outra o
 * objeto pode hibernar sem cobrar duração; o ping do cliente ("ping" → "pong")
 * é respondido pela própria Cloudflare (setWebSocketAutoResponse), sem acordá-lo.
 * Toda a lógica está em RoomHost (./host.ts), testada em Node.
 */

interface Env {
  DB: D1Database;
}

interface Attachment {
  seat: number;
  at: number;
}

const STATE_KEY = 'room';

export class LiveRoom {
  private host: RoomHost;
  /** Para as câmeras do modo Mapas (posição de onde a foto foi tirada). */
  private db: D1Database | null;

  constructor(
    private ctx: DurableObjectState,
    env: Env,
  ) {
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    this.db = env.DB ?? null;
    const att = (ws: CfWebSocket) => (ws.deserializeAttachment() ?? { seat: -1, at: 0 }) as Attachment;
    this.host = new RoomHost({
      load: () => ctx.storage.get<RoomState>(STATE_KEY),
      save: (s) => ctx.storage.put(STATE_KEY, s),
      clear: async () => {
        await ctx.storage.deleteAlarm();
        await ctx.storage.deleteAll();
      },
      setAlarm: (at) => ctx.storage.setAlarm(at),
      sockets: () =>
        ctx
          .getWebSockets()
          .map((ws) => ({ ws: ws as unknown as HostSocket, seat: att(ws).seat }))
          .filter((x) => x.seat >= 0),
      alive: (ws) => {
        const cf = ws as unknown as CfWebSocket;
        if (cf.readyState !== 1) return false; // 1 = OPEN
        const last = Math.max(ctx.getWebSocketAutoResponseTimestamp(cf)?.getTime() ?? 0, att(cf).at);
        return Date.now() - last < STALE_MS;
      },
      db: env.DB ?? null,
      now: () => Date.now(),
    });
  }

  async fetch(request: Request): Promise<Response> {
    await prepararCameras(this.db, new Date());
    await aplicarVotos(this.db, Date.now());
    const url = new URL(request.url);
    if (!url.pathname.endsWith('/ws')) return this.host.handle(request);
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('esperado WebSocket', { status: 426 });
    }
    const seat = await this.host.seatForTicket(url.searchParams.get('ticket'));
    if (seat === null) return new Response('ingresso inválido', { status: 403 });
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server as unknown as CfWebSocket, [`s${seat}`]);
    (server as unknown as CfWebSocket).serializeAttachment({ seat, at: Date.now() } satisfies Attachment);
    await this.host.connected(server as unknown as HostSocket, seat);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: CfWebSocket, message: string | ArrayBuffer) {
    const seat = (ws.deserializeAttachment() as Attachment | null)?.seat ?? -1;
    if (seat < 0) return ws.close(4400, 'sem assento');
    await prepararCameras(this.db, new Date());
    await aplicarVotos(this.db, Date.now());
    await this.host.message(ws as unknown as HostSocket, seat, message);
  }

  async webSocketClose(ws: CfWebSocket) {
    const seat = (ws.deserializeAttachment() as Attachment | null)?.seat ?? -1;
    if (seat >= 0) await this.host.closed(ws as unknown as HostSocket, seat);
  }

  async webSocketError(ws: CfWebSocket) {
    await this.webSocketClose(ws);
  }

  async alarm() {
    await prepararCameras(this.db, new Date());
    await aplicarVotos(this.db, Date.now());
    await this.host.alarm();
  }
}
