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
    this.logic = new PapoHost({
      load: p.load,
      save: p.save,
      sockets: p.sockets,
      attach: p.attach,
      now: p.now,
      // A liga de cada conta, lida do D1 em blocos (o D1 aceita até 100 parâmetros por consulta).
      ligas: async (pids) => {
        if (!env.DB) return null;
        const m = new Map<string, number>();
        for (let i = 0; i < pids.length; i += 90) {
          const bloco = pids.slice(i, i + 90);
          const r = await env.DB.prepare(`SELECT player_id AS pid, league AS liga FROM ranked_players WHERE league IS NOT NULL AND player_id IN (${bloco.map(() => '?').join(',')})`)
            .bind(...bloco)
            .all<{ pid: string; liga: number }>();
          for (const x of r.results ?? []) m.set(x.pid, Number(x.liga));
        }
        return m;
      },
    });
  }
}
