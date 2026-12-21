import type { DurableObjectState } from '@cloudflare/workers-types';
import { ChatRoomObject, basePlatform, type ChatRoomEnv } from '../chat/room-do';
import { RallySalaHost, type RsAtt, type RsRole, type RsState } from './host';

/**
 * Durable Object de UMA sala do Dustline Rally 1x1 ao vivo (binding RALLYSALAS,
 * migration "v12-rally-ao-vivo", SQLite como o plano gratuito exige). A lógica fica em ./host.ts.
 */

const ROLES: readonly RsRole[] = ['jogador'];

export class RallyRoom extends ChatRoomObject<RsRole, RsAtt> {
  protected logic: RallySalaHost;

  constructor(ctx: DurableObjectState, env: ChatRoomEnv) {
    super(ctx, ROLES);
    const p = basePlatform<RsState, RsRole, RsAtt>(ctx, env, 'rally', ROLES);
    this.logic = new RallySalaHost({ load: p.load, save: p.save, clear: p.clear, setAlarm: p.setAlarm, sockets: p.sockets, now: p.now });
  }
}
