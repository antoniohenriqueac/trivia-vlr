import type { DurableObjectState } from '@cloudflare/workers-types';
import { ChatRoomObject, basePlatform, type ChatRoomEnv } from '../chat/room-do';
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
 * Toda a lógica está em SubathonHost (./host.ts), testada em Node; a ponte com a
 * Cloudflare é comum com o x1 streamer vs chat (../chat/room-do.ts).
 */

const STATE_KEY = 'subathon';
const BOARD_KEY = 'board';
const ROLES: readonly SubathonRole[] = ['host', 'feeder'];

export class SubathonRoom extends ChatRoomObject<SubathonRole, SubathonAtt> {
  protected logic: SubathonHost;

  constructor(ctx: DurableObjectState, env: ChatRoomEnv) {
    super(ctx, ROLES, env.DB ?? null);
    this.logic = new SubathonHost({
      ...basePlatform<SubathonState, SubathonRole, SubathonAtt>(ctx, env, STATE_KEY, ROLES),
      loadBoard: () => ctx.storage.get<Board>(BOARD_KEY),
      saveBoard: (b) => ctx.storage.put(BOARD_KEY, b),
    });
  }
}
