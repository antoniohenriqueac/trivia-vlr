import type { DurableObjectState } from '@cloudflare/workers-types';
import { ChatRoomObject, basePlatform, type ChatRoomEnv } from '../chat/room-do';
import { VsHost, type VsAtt } from './host';
import type { VsRole, VsState } from './engine';

/**
 * Durable Object de UMA sala do x1 streamer vs chat (classe própria: binding VSROOMS,
 * migration "v4-salas-vs", SQLite como o plano gratuito exige).
 *
 * O jogo anda por ALARMES (fim da pergunta + folga do lote, fim da revelação): ~3
 * acordadas por pergunta + a resposta do streamer, hibernando no meio. Nada de tick de 1 s.
 * O estado (placar, histórico da partida) fica só no storage (SQLite) deste objeto; o D1
 * só é LIDO (calendário das diárias). A ponte com a Cloudflare é a mesma do subathon.
 */

const STATE_KEY = 'vs';
const ROLES: readonly VsRole[] = ['host', 'feeder'];

export class VsRoom extends ChatRoomObject<VsRole, VsAtt> {
  protected logic: VsHost;

  constructor(ctx: DurableObjectState, env: ChatRoomEnv) {
    super(ctx, ROLES, env.DB ?? null);
    this.logic = new VsHost(basePlatform<VsState, VsRole, VsAtt>(ctx, env, STATE_KEY, ROLES));
  }
}
