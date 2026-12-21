import type { DurableObjectState } from '@cloudflare/workers-types';
import { ChatRoomObject, basePlatform, type ChatRoomEnv } from '../chat/room-do';
import { RallySalaHost, type RsAtt, type RsCorrida, type RsRole, type RsState } from './host';

/**
 * Durable Object de UMA sala do Valorun Rally 1x1 ao vivo (binding RALLYSALAS,
 * migration "v12-rally-ao-vivo", SQLite como o plano gratuito exige). A lógica fica em ./host.ts.
 */

const ROLES: readonly RsRole[] = ['jogador'];

/** Grava a rodada no D1 (tabela rally_ao_vivo), para o painel do dono. */
async function registrarCorrida(env: ChatRoomEnv, c: RsCorrida) {
  if (!env.DB || c.jogadores.length < 2) return;
  const [a, b] = c.jogadores;
  await env.DB.prepare(
    `INSERT INTO rally_ao_vivo (code, rodada, etapa, carro, p1_id, p1_nick, p1_tempo_ms, p2_id, p2_nick, p2_tempo_ms, vencedor_id, terminou_em)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(c.code, c.rodada, c.etapa, c.carro, a.id, a.nick, a.tempo, b.id, b.nick, b.tempo, c.vencedor, c.terminouEm)
    .run();
}

export class RallyRoom extends ChatRoomObject<RsRole, RsAtt> {
  protected logic: RallySalaHost;

  constructor(ctx: DurableObjectState, env: ChatRoomEnv) {
    super(ctx, ROLES);
    const p = basePlatform<RsState, RsRole, RsAtt>(ctx, env, 'rally', ROLES);
    this.logic = new RallySalaHost({ load: p.load, save: p.save, clear: p.clear, setAlarm: p.setAlarm, sockets: p.sockets, now: p.now, registrar: (c) => registrarCorrida(env, c) });
  }
}
