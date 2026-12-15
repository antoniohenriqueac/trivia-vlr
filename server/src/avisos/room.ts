import type { D1Database, DurableObjectNamespace, DurableObjectState, WebSocket as CfWebSocket } from '@cloudflare/workers-types';
import { amigosNoAr, caiuDoAr } from '../ranked/friends';

/**
 * Avisos em tempo real de UM jogador (binding AVISOS, nome = id do jogador, migration "v10-avisos").
 * Cada aba aberta com a conta fica ligada aqui por WebSocket (Hibernation API: parada, não gasta);
 * o servidor manda um aviso curto (ex.: chegou convite de partida) e o site confere a lista de
 * amigos na hora, em vez de esperar a próxima conferida. Nada de conteúdo passa por aqui: só o tipo
 * ("convite" de partida, "mensagem" privada nova, mandada pelo chat de amigos, ou "amigos": a lista
 * mudou, com pedido de amizade, amizade aceita ou desfeita, convite recusado, amigo que entrou ou saiu
 * do ar ou de partida).
 *
 * Também é por aqui que o jogador sai do ar quando fecha o navegador sem avisar: a última conexão caiu e
 * nenhuma voltou em SAIDA_MS, então ele sai do ar e os amigos no ar são avisados (sem isso, levaria o
 * tempo de a presença vencer).
 *
 *   POST https://avisos/ticket   { pid } ingresso novo (só o Worker chama, depois de conferir o token da conta)
 *   GET  /ws?ticket=…            WebSocket do site
 *   POST https://avisos/push     { t }: manda o aviso para todas as abas ligadas
 */

/** Quanto vale um ingresso: o site reconecta com o mesmo enquanto ele valer. */
export const AVISOS_TICKET_MS = 24 * 3_600_000;
const MAX_TICKETS = 20;
/** Quanto esperar, depois que a última aba caiu, antes de tirar do ar (recarregar a página reconecta antes). */
export const SAIDA_MS = 15_000;
type AvisosEnv = { DB?: D1Database; AVISOS?: DurableObjectNamespace };
export const AVISOS_TIPOS = ['convite', 'mensagem', 'amigos'] as const;
export type AvisoTipo = (typeof AVISOS_TIPOS)[number];

type Tickets = Record<string, number>;

/** Ingressos que ainda valem, sem passar do limite (fica com os mais novos). */
export function podarTickets(t: Tickets, agora: number): Tickets {
  const vivos = Object.entries(t)
    .filter(([, exp]) => exp > agora)
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_TICKETS);
  return Object.fromEntries(vivos);
}

export class Avisos {
  constructor(
    private ctx: DurableObjectState,
    private env: AvisosEnv = {},
  ) {
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  private async tickets(agora: number): Promise<Tickets> {
    return podarTickets((await this.ctx.storage.get<Tickets>('tickets')) ?? {}, agora);
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const agora = Date.now();
    if (url.pathname.endsWith('/ws')) {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('esperado WebSocket', { status: 426 });
      const t = url.searchParams.get('ticket') ?? '';
      if (!(t in (await this.tickets(agora)))) return new Response('ingresso inválido', { status: 403 });
      const [client, server] = Object.values(new WebSocketPair());
      this.ctx.acceptWebSocket(server as unknown as CfWebSocket);
      // Voltou antes do prazo (recarregou a página, a rede piscou): continua no ar.
      await this.ctx.storage.deleteAlarm();
      return new Response(null, { status: 101, webSocket: client });
    }
    if (request.method !== 'POST') return new Response('não encontrado', { status: 404 });
    if (url.pathname === '/ticket') {
      const b = (await request.json().catch(() => null)) as { pid?: unknown } | null;
      if (typeof b?.pid === 'string') await this.ctx.storage.put('pid', b.pid);
      const bytes = crypto.getRandomValues(new Uint8Array(24));
      const ticket = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
      await this.ctx.storage.put('tickets', podarTickets({ ...(await this.tickets(agora)), [ticket]: agora + AVISOS_TICKET_MS }, agora));
      return Response.json({ ticket });
    }
    if (url.pathname === '/push') {
      const b = (await request.json().catch(() => null)) as { t?: unknown } | null;
      if (!AVISOS_TIPOS.includes(b?.t as AvisoTipo)) return new Response('aviso inválido', { status: 400 });
      const msg = JSON.stringify({ t: b!.t });
      let n = 0;
      for (const ws of this.ctx.getWebSockets()) {
        try {
          ws.send(msg);
          n++;
        } catch {
          /* aba já fechada */
        }
      }
      return Response.json({ enviados: n });
    }
    return new Response('não encontrado', { status: 404 });
  }

  /** O site não manda nada além do "ping" (respondido sem acordar o objeto) e do "sync" ao voltar à aba. */
  async webSocketMessage() {}
  async webSocketClose(ws: CfWebSocket) {
    try {
      ws.close(1000, 'tchau');
    } catch {
      /* já fechado */
    }
    await this.caiu(ws);
  }
  async webSocketError(ws: CfWebSocket) {
    await this.caiu(ws);
  }

  /** Uma aba caiu. Se era a última, marca a hora e espera SAIDA_MS para ver se alguma volta. */
  private async caiu(ws: CfWebSocket) {
    const outras = this.ctx.getWebSockets().filter((x) => x !== ws && x.readyState === 1);
    if (outras.length) return;
    const agora = Date.now();
    await this.ctx.storage.put('caiu', agora);
    await this.ctx.storage.setAlarm(agora + SAIDA_MS);
  }

  /** Nenhuma aba voltou: sai do ar (se nenhuma bateu a presença depois da queda) e avisa os amigos no ar. */
  async alarm() {
    if (this.ctx.getWebSockets().some((x) => x.readyState === 1)) return;
    const [pid, caiu] = await Promise.all([this.ctx.storage.get<string>('pid'), this.ctx.storage.get<number>('caiu')]);
    const { DB, AVISOS } = this.env;
    if (!pid || !caiu || !DB) return;
    const agora = Date.now();
    if (!(await caiuDoAr(DB, pid, caiu, agora))) return;
    if (!AVISOS) return;
    const amigos = await amigosNoAr(DB, pid, agora);
    await Promise.all(
      amigos.map((id) =>
        AVISOS.get(AVISOS.idFromName(id))
          .fetch('https://avisos/push', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ t: 'amigos' }) })
          .catch(() => null),
      ),
    );
  }
}
