import type { DurableObjectState } from '@cloudflare/workers-types';
import { ChatRoomObject, basePlatform, type ChatRoomEnv } from '../chat/room-do';
import { MapasLiveHost, type MlAtt, type MlRole, type MlState } from './host';

/**
 * Durable Object de UMA sala do Mapas no chat com sobreposição (binding MAPASLIVE,
 * migration "v5-salas-mapas-live", SQLite como o plano gratuito exige). Só repassa o
 * estado da página do streamer para a sobreposição do OBS; a lógica fica em ./host.ts.
 */

const ROLES: readonly MlRole[] = ['host', 'overlay'];

export class MapasLiveRoom extends ChatRoomObject<MlRole, MlAtt> {
  protected logic: MapasLiveHost;

  constructor(ctx: DurableObjectState, env: ChatRoomEnv) {
    super(ctx, ROLES);
    const p = basePlatform<MlState, MlRole, MlAtt>(ctx, env, 'mapaslive', ROLES);
    this.logic = new MapasLiveHost({ load: p.load, save: p.save, clear: p.clear, setAlarm: p.setAlarm, sockets: p.sockets, now: p.now });
  }
}
