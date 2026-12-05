import type { D1Database, DurableObjectState, WebSocket as CfWebSocket } from '@cloudflare/workers-types';
import { loadCalendar } from '../core/calendar';
import type { HostSocket } from '../live/host';
import { SubathonHost, type SubathonAtt } from './host';
import type { Board, SubathonRole, SubathonState } from './engine';

/**
 * Durable Object de UMA sala do modo subathon (classe própria: binding SUBATHONS,
 * migration "v3-salas-subathon", SQLite como o plano gratuito exige).
 *
 * - O loop (idle → open → reveal → open…, e paused) anda por ALARMES: ~3 acordadas por
 *   pergunta, hibernando no meio. Nada de tick de 1 s.
 * - WebSocket Hibernation API: papel como tag (host, feeder). O "ping" do overlay é o
 *   heartbeat: a Cloudflare responde "pong" sozinha (setWebSocketAutoResponse) e guarda o
 *   instante, que o alarme lê com getWebSocketAutoResponseTimestamp — sem acordar a sala.
 * - O placar da sessão fica no storage (SQLite) do próprio objeto, num blob (`board`):
 *   uma escrita por pergunta. Nada vai para o D1 (o D1 só é LIDO, para o calendário das diárias).
 * Toda a lógica está em SubathonHost (./host.ts), testada em Node.
 */

interface Env {
  DB: D1Database;
}

const STATE_KEY = 'subathon';
const BOARD_KEY = 'board';
const ROLES: SubathonRole[] = ['host', 'feeder'];

export class SubathonRoom {
  private host: SubathonHost;

  constructor(
    private ctx: DurableObjectState,
    env: Env,
  ) {
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    const att = (ws: CfWebSocket) => ws.deserializeAttachment() as SubathonAtt | null;
    this.host = new SubathonHost({
      load: () => ctx.storage.get<SubathonState>(STATE_KEY),
      save: (s) => ctx.storage.put(STATE_KEY, s),
      loadBoard: () => ctx.storage.get<Board>(BOARD_KEY),
      saveBoard: (b) => ctx.storage.put(BOARD_KEY, b),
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
      lastSeen: (ws, a) => Math.max(a.seen ?? 0, ctx.getWebSocketAutoResponseTimestamp(ws as unknown as CfWebSocket)?.getTime() ?? 0),
      calendar: () => (env.DB ? loadCalendar(env.DB).catch(() => null) : Promise.resolve(null)),
      rand: () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32,
      now: () => Date.now(),
    });
  }

  async fetch(request: Request): Promise<Response> {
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
    const a = ws.deserializeAttachment() as SubathonAtt | null;
    if (!a || !ROLES.includes(a.role)) return ws.close(4400, 'sem papel');
    await this.host.message(ws as unknown as HostSocket, a, message);
  }

  async webSocketClose(ws: CfWebSocket) {
    const a = ws.deserializeAttachment() as SubathonAtt | null;
    if (a && ROLES.includes(a.role)) await this.host.closed(ws as unknown as HostSocket, a);
  }

  async webSocketError(ws: CfWebSocket) {
    await this.webSocketClose(ws);
  }

  async alarm() {
    await this.host.alarm();
  }
}
