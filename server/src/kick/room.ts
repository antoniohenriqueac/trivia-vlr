import type { DurableObjectState, WebSocket as CfWebSocket } from '@cloudflare/workers-types';
import { KickRelay, cleanRelayPrefix, type RelayState } from './relay';
import type { KickMsg } from './core';

/**
 * Durable Object da ponte do chat de UM canal da Kick (binding KICKCHAT, nome = slug do
 * canal, migration "v9-chat-kick", SQLite como o plano gratuito exige). A lógica fica em ./relay.ts.
 */

interface KickEnv {
  KICK_CLIENT_ID?: string;
  KICK_CLIENT_SECRET?: string;
}

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

export class KickChatRelay {
  private logic: KickRelay;

  constructor(
    private ctx: DurableObjectState,
    env: KickEnv,
  ) {
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    this.logic = new KickRelay({
      load: async () => (await ctx.storage.get<RelayState>('s')) ?? null,
      save: (s) => ctx.storage.put('s', s),
      listeners: () =>
        ctx.getWebSockets().map((ws) => ({
          send: (data: string) => ws.send(data),
          prefix: (ws.deserializeAttachment() as { p?: string } | null)?.p ?? '',
        })),
      setAlarm: (at) => ctx.storage.setAlarm(at),
      now: () => Date.now(),
      fetch: (input, init) => fetch(input, init),
      clientId: env.KICK_CLIENT_ID,
      clientSecret: env.KICK_CLIENT_SECRET,
    });
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.endsWith('/ws')) {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('esperado WebSocket', { status: 426 });
      if (!(await this.logic.authorize(url.searchParams.get('ticket')))) return new Response('ingresso inválido', { status: 403 });
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server as unknown as CfWebSocket);
      (server as unknown as CfWebSocket).serializeAttachment({ p: cleanRelayPrefix(url.searchParams.get('p')) });
      (server as unknown as CfWebSocket).send(JSON.stringify({ t: 'oi' }));
      return new Response(null, { status: 101, webSocket: client });
    }
    const body = (await request.json().catch(() => null)) as { slug?: unknown; msg?: KickMsg } | null;
    if (url.pathname.endsWith('/ticket')) {
      const r = await this.logic.ticket(body?.slug);
      return r.ok ? json({ ticket: r.ticket }, 201) : json({ error: r.error }, r.status);
    }
    if (url.pathname.endsWith('/msg') && body?.msg) return json(this.logic.message(body.msg));
    return json({ error: 'não encontrado' }, 404);
  }

  /** O ouvinte troca o comando que interessa (a pergunta mudou de comando, por exemplo). */
  async webSocketMessage(ws: CfWebSocket, message: string | ArrayBuffer) {
    if (typeof message !== 'string' || message.length > 200) return;
    try {
      const m = JSON.parse(message) as { t?: unknown; p?: unknown };
      if (m.t === 'filtro') ws.serializeAttachment({ p: cleanRelayPrefix(m.p) });
    } catch {
      /* ignora */
    }
  }

  async webSocketClose() {
    await this.logic.left();
  }

  async webSocketError() {
    await this.logic.left();
  }

  async alarm() {
    await this.logic.alarm();
  }
}
