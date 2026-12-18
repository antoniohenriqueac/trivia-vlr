import type { D1Database, DurableObjectState, WebSocket as CfWebSocket } from '@cloudflare/workers-types';
import { loadCalendar, type Calendar } from '../core/calendar';
import { aplicarVotos } from '../core/votos';
import type { HostSocket } from '../live/host';

/**
 * Ponte COMUM com a Cloudflare das salas que têm overlay lendo o chat (modo subathon e
 * x1 streamer vs chat). A lógica de cada sala fica numa classe testável em Node
 * (SubathonHost, VsHost); aqui só:
 * - WebSocket Hibernation API: papel como tag; o "ping" do overlay é respondido pela
 *   Cloudflare ("pong", setWebSocketAutoResponse) sem acordar o objeto — o instante fica
 *   em getWebSocketAutoResponseTimestamp e é o heartbeat do overlay;
 * - storage (SQLite, como o plano gratuito exige), alarme, calendário das diárias (D1 só LIDO).
 */

export interface ChatRoomEnv {
  DB: D1Database;
}

export interface RoleAtt<R extends string> {
  role: R;
  seen?: number;
}

/** O que a classe de lógica da sala expõe para o Durable Object. */
export interface ChatRoomLogic<A> {
  handle(req: Request): Promise<Response>;
  authorize(ticket: string | null): Promise<A | null>;
  connected(ws: HostSocket, att: A): Promise<void>;
  message(ws: HostSocket, att: A, raw: string | ArrayBuffer): Promise<void>;
  closed(ws: HostSocket, att: A): Promise<void>;
  alarm(): Promise<void>;
}

/** Parte da plataforma que é igual para todas as salas com overlay. */
export function basePlatform<S, R extends string, A extends RoleAtt<R>>(ctx: DurableObjectState, env: ChatRoomEnv, stateKey: string, roles: readonly R[]) {
  const att = (ws: CfWebSocket) => ws.deserializeAttachment() as A | null;
  return {
    load: () => ctx.storage.get<S>(stateKey),
    save: (s: S) => ctx.storage.put(stateKey, s),
    clear: async () => {
      await ctx.storage.deleteAlarm();
      await ctx.storage.deleteAll();
    },
    setAlarm: (at: number) => ctx.storage.setAlarm(at),
    sockets: (role?: R) =>
      ctx
        .getWebSockets(role)
        .filter((ws) => ws.readyState === 1) // 1 = OPEN
        .map((ws) => ({ ws: ws as unknown as HostSocket, att: att(ws)! }))
        .filter((x) => x.att && roles.includes(x.att.role)),
    attach: (ws: HostSocket, a: A) => (ws as unknown as CfWebSocket).serializeAttachment(a),
    lastSeen: (ws: HostSocket, a: A) => Math.max(a.seen ?? 0, ctx.getWebSocketAutoResponseTimestamp(ws as unknown as CfWebSocket)?.getTime() ?? 0),
    calendar: (): Promise<Calendar | null> => (env.DB ? loadCalendar(env.DB).catch(() => null) : Promise.resolve(null)),
    rand: () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32,
    now: () => Date.now(),
  };
}

/** Durable Object de uma sala com overlay: só repassa HTTP, WebSocket e alarme para a lógica. */
export abstract class ChatRoomObject<R extends string, A extends RoleAtt<R>> {
  protected abstract logic: ChatRoomLogic<A>;

  constructor(
    protected ctx: DurableObjectState,
    private roles: readonly R[],
    /** Para a raridade da Trivia votada pelo dono (core/votos.ts). */
    private db: D1Database | null = null,
  ) {
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  private att(ws: CfWebSocket): A | null {
    const a = ws.deserializeAttachment() as A | null;
    return a && this.roles.includes(a.role) ? a : null;
  }

  async fetch(request: Request): Promise<Response> {
    await aplicarVotos(this.db, Date.now());
    const url = new URL(request.url);
    if (!url.pathname.endsWith('/ws')) return this.logic.handle(request);
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('esperado WebSocket', { status: 426 });
    }
    const a = await this.logic.authorize(url.searchParams.get('ticket'));
    if (!a) return new Response('ingresso inválido', { status: 403 });
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server as unknown as CfWebSocket, [a.role]);
    (server as unknown as CfWebSocket).serializeAttachment(a);
    await this.logic.connected(server as unknown as HostSocket, a);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: CfWebSocket, message: string | ArrayBuffer) {
    const a = this.att(ws);
    if (!a) return ws.close(4400, 'sem papel');
    await aplicarVotos(this.db, Date.now());
    await this.logic.message(ws as unknown as HostSocket, a, message);
  }

  async webSocketClose(ws: CfWebSocket) {
    const a = this.att(ws);
    if (a) await this.logic.closed(ws as unknown as HostSocket, a);
  }

  async webSocketError(ws: CfWebSocket) {
    await this.webSocketClose(ws);
  }

  async alarm() {
    await aplicarVotos(this.db, Date.now());
    await this.logic.alarm();
  }
}
