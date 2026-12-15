import type { DurableObjectState } from '@cloudflare/workers-types';
import { ChatRoomObject, basePlatform, type ChatRoomEnv } from '../chat/room-do';
import { RoyaleHost, type RoyaleAtt, type RoyaleRole, type RoyaleState } from './host';

/**
 * Durable Object de UMA sala do Battle royale de Mapas (binding ROYALE, migration "v11-royale",
 * SQLite como o plano gratuito exige). A lógica fica em ./host.ts.
 */

const ROLES: readonly RoyaleRole[] = ['host', 'player'];

export class RoyaleRoom extends ChatRoomObject<RoyaleRole, RoyaleAtt> {
  protected logic: RoyaleHost;

  constructor(ctx: DurableObjectState, env: ChatRoomEnv) {
    super(ctx, ROLES);
    const p = basePlatform<RoyaleState, RoyaleRole, RoyaleAtt>(ctx, env, 'royale', ROLES);
    this.logic = new RoyaleHost({ load: p.load, save: p.save, clear: p.clear, setAlarm: p.setAlarm, sockets: p.sockets, calendar: p.calendar, now: p.now });
  }
}
