import type { ExecutionContext, ScheduledController } from '@cloudflare/workers-types';
import { createApp, originAllowed, runScheduled, type Env } from './app';
import { isRoomCode } from './live/host';

export { LiveRoom } from './live/room';
export { StreamRoom } from './stream/room';
export { SubathonRoom } from './subathon/room';
export { VsRoom } from './vs/room';
export { MatchQueue } from './ranked/queue-do';
export { MapasLiveRoom } from './mapaslive/room';
export { RoyaleRoom } from './royale/room';
export { RallyRoom } from './rally/room';
export { GlobalChat } from './papo/room';
export { FriendChat } from './dm/room';
export { Avisos } from './avisos/room';
export { KickChatRelay } from './kick/room';
import { cleanKickSlug } from './kick/core';

const app = createApp();
const WS_ROUTE = /^\/api\/(live|stream|subathon|vs|mapaslive|royale|rally)\/rooms\/([A-Za-z0-9]{6})\/ws$/;
const UNAVAILABLE = { live: '1x1 ao vivo indisponível', stream: 'modo streamer indisponível', subathon: 'modo subathon indisponível', vs: 'x1 streamer vs chat indisponível', mapaslive: 'sobreposição do Mapas no chat indisponível', royale: 'battle royale indisponível', rally: 'rally ao vivo indisponível' } as const;

/**
 * WebSocket das salas (1x1 em /api/live, modo streamer em /api/stream): vai direto para o Durable Object (fora do Hono, cujo
 * middleware de CORS mexeria nos cabeçalhos da resposta 101). Navegador não manda
 * Authorization em WebSocket: a autenticação é o ingresso da sala (?ticket=),
 * emitido pelo POST /api/live/rooms[/:code/join] — que exige o token da conta — ou,
 * no modo streamer, pelo POST /api/stream/rooms[/:code/host] (host, com conta) e
 * /api/stream/rooms/:code/viewer (viewer/overlay anônimos, assinados pela sala); no modo
 * subathon (/api/subathon), pelo POST .../host (streamer, com conta) e .../feeder (overlay,
 * com a chave do overlay — que viaja no corpo, nunca na URL); no x1 streamer vs chat
 * (/api/vs), igual ao subathon.
 */
export async function routeWebSocket(request: Request, env: Env): Promise<Response | null> {
  const path = new URL(request.url).pathname;
  // Chat global: uma sala só, de nome fixo.
  if (path === '/api/chat/ws') {
    if (!env.PAPO) return new Response('chat indisponível', { status: 503 });
    const o = request.headers.get('Origin');
    if (o && !originAllowed(o, env.EXTRA_ORIGINS)) return new Response('origem não permitida', { status: 403 });
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('esperado WebSocket', { status: 426 });
    return env.PAPO.get(env.PAPO.idFromName('global')).fetch(request as never) as unknown as Response;
  }
  // Chat de amigos: uma sala por par; o id da sala vem do pedido de ingresso (só quem é amigo recebe um).
  if (path === '/api/friends/chat/ws') {
    if (!env.DMS) return new Response('chat indisponível', { status: 503 });
    const o = request.headers.get('Origin');
    if (o && !originAllowed(o, env.EXTRA_ORIGINS)) return new Response('origem não permitida', { status: 403 });
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('esperado WebSocket', { status: 426 });
    const room = new URL(request.url).searchParams.get('room') ?? '';
    if (!/^[0-9a-f]{64}$/.test(room)) return new Response('conversa não encontrada', { status: 404 });
    try {
      return env.DMS.get(env.DMS.idFromString(room)).fetch(request as never) as unknown as Response;
    } catch {
      return new Response('conversa não encontrada', { status: 404 });
    }
  }
  // Avisos em tempo real da conta: um objeto por jogador; o id vem do pedido de ingresso (só com o token da conta).
  if (path === '/api/me/avisos/ws') {
    if (!env.AVISOS) return new Response('avisos indisponíveis', { status: 503 });
    const o = request.headers.get('Origin');
    if (o && !originAllowed(o, env.EXTRA_ORIGINS)) return new Response('origem não permitida', { status: 403 });
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('esperado WebSocket', { status: 426 });
    const room = new URL(request.url).searchParams.get('room') ?? '';
    if (!/^[0-9a-f]{64}$/.test(room)) return new Response('não encontrado', { status: 404 });
    try {
      return env.AVISOS.get(env.AVISOS.idFromString(room)).fetch(request as never) as unknown as Response;
    } catch {
      return new Response('não encontrado', { status: 404 });
    }
  }
  // Chat da Kick: uma ponte por canal; o ingresso vem do POST /api/kick/chat/ticket.
  if (path === '/api/kick/chat/ws') {
    if (!env.KICKCHAT) return new Response('chat da Kick indisponível', { status: 503 });
    const o = request.headers.get('Origin');
    if (o && !originAllowed(o, env.EXTRA_ORIGINS)) return new Response('origem não permitida', { status: 403 });
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('esperado WebSocket', { status: 426 });
    const slug = cleanKickSlug(new URL(request.url).searchParams.get('canal'));
    if (!slug) return new Response('canal não encontrado', { status: 404 });
    return env.KICKCHAT.get(env.KICKCHAT.idFromName(slug)).fetch(request as never) as unknown as Response;
  }
  const m = WS_ROUTE.exec(path);
  if (!m) return null;
  const kind = m[1] as keyof typeof UNAVAILABLE;
  const ns = kind === 'stream' ? env.STREAMS : kind === 'subathon' ? env.SUBATHONS : kind === 'vs' ? env.VSROOMS : kind === 'mapaslive' ? env.MAPASLIVE : kind === 'royale' ? env.ROYALE : kind === 'rally' ? env.RALLYSALAS : env.ROOMS;
  if (!ns) return new Response(UNAVAILABLE[kind], { status: 503 });
  const origin = request.headers.get('Origin');
  if (origin && !originAllowed(origin, env.EXTRA_ORIGINS)) return new Response('origem não permitida', { status: 403 });
  if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('esperado WebSocket', { status: 426 });
  const code = m[2].toUpperCase();
  if (!isRoomCode(code)) return new Response('sala não encontrada', { status: 404 });
  const stub = ns.get(ns.idFromName(code));
  return stub.fetch(request as never) as unknown as Response;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    return (await routeWebSocket(request, env)) ?? app.fetch(request, env, ctx);
  },
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(runScheduled(env));
  },
};
