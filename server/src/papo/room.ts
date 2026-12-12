import type { DurableObjectState } from '@cloudflare/workers-types';
import { ChatRoomObject, basePlatform, type ChatRoomEnv } from '../chat/room-do';
import { PapoHost, type PapoAtt, type PapoRole, type PapoState } from './host';

/**
 * Durable Object ÚNICO do chat global do site (binding PAPO, nome fixo "global", migration
 * "v7-chat-global", SQLite como o plano gratuito exige). A lógica fica em ./host.ts.
 */

const ROLES: readonly PapoRole[] = ['leitor', 'jogador'];

export class GlobalChat extends ChatRoomObject<PapoRole, PapoAtt> {
  protected logic: PapoHost;

  constructor(ctx: DurableObjectState, env: ChatRoomEnv) {
    super(ctx, ROLES);
    const p = basePlatform<PapoState, PapoRole, PapoAtt>(ctx, env, 'papo', ROLES);
    this.logic = new PapoHost({ load: p.load, save: p.save, sockets: p.sockets, attach: p.attach, now: p.now });
  }
}
