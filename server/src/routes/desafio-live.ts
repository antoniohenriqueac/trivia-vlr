import type { Context, Hono } from 'hono';
import type { D1Database } from '@cloudflare/workers-types';
import { agenteById } from '../../../src/data/agentes-dia';
import { gabaritoRk, OPCOES_RK } from '../../../src/game/rankingdia';
import { loadCalendar } from '../core/calendar';
import { todayBRT } from '../core/dates';
import { JOGOS_DESAFIO, desafioDoDia, respostaDaRodada, rodadasPublicas, type JogoDesafio } from '../core/desafio-live';
import { agenteState, armaState, jogadorState } from '../core/play';
import type { PlayerRow } from '../db';

/**
 * Desafio do dia na live (prévia, só do dono do site). Ver core/desafio-live.ts.
 *
 *   GET  /api/desafio-live                     as 5 rodadas de hoje (sem as respostas)
 *   POST /api/desafio-live/palpite             {rodada: 0–4, palpite} → como foi o palpite (um por vez: cada pessoa
 *                                              do chat chuta por conta própria). Agente/Frase: id do agente; Arma: id da
 *                                              arma; Jogador: id do jogador; Ranking: índice da opção (0–11).
 *   POST /api/desafio-live/revelar             {rodada} → a resposta da rodada
 */
type Env = { Bindings: { DB: D1Database }; Variables: { player: PlayerRow | null } };
type C = Context<Env>;

export function desafioLiveRoutes(app: Hono<Env>, deps: { now: () => Date; isOwner: (nickname: string) => boolean }) {
  const err = (c: C, status: 400 | 401 | 403 | 422, error: string) => c.json({ error }, status);
  const dono = (c: C) => {
    const p = c.get('player');
    if (!p) return err(c, 401, 'token ausente ou inválido');
    return deps.isOwner(p.nickname) ? null : err(c, 403, 'o desafio da live ainda está em teste, só para o dono do site');
  };
  async function hoje(c: C) {
    const t = deps.now();
    const date = todayBRT(t);
    return { date, d: desafioDoDia(date, await loadCalendar(c.env.DB, t)) };
  }
  const lerRodada = (raw: unknown): JogoDesafio | null =>
    typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw < JOGOS_DESAFIO.length ? JOGOS_DESAFIO[raw] : null;

  app.get('/api/desafio-live', async (c) => {
    const negado = dono(c);
    if (negado) return negado;
    const { date, d } = await hoje(c);
    c.header('Cache-Control', 'private, no-store');
    return c.json({ date, rodadas: rodadasPublicas(d) });
  });

  app.post('/api/desafio-live/palpite', async (c) => {
    const negado = dono(c);
    if (negado) return negado;
    const body = ((await c.req.json().catch(() => null)) ?? {}) as { rodada?: unknown; palpite?: unknown };
    const jogo = lerRodada(body.rodada);
    if (!jogo) return err(c, 400, 'rodada inválida');
    if (typeof body.palpite !== 'string' || !body.palpite || body.palpite.length > 40) return err(c, 400, 'palpite inválido');
    const { date, d } = await hoje(c);
    const p = body.palpite;
    if (jogo === 'agente') {
      const v = agenteState(d.agente, [p]);
      return v.ok ? c.json({ acertou: v.view.won, linha: v.view.rows[0] }) : err(c, 422, v.error);
    }
    if (jogo === 'arma') {
      const v = armaState(d.arma, [p]);
      return v.ok ? c.json({ acertou: v.view.won, linha: v.view.rows[0] }) : err(c, 422, v.error);
    }
    if (jogo === 'jogador') {
      const v = jogadorState(d.jogador, [p], date);
      return v.ok ? c.json({ acertou: v.view.won, linha: v.view.rows[0] }) : err(c, 422, v.error);
    }
    if (jogo === 'frase') {
      if (!agenteById.has(p)) return err(c, 422, 'agente desconhecido');
      return c.json({ acertou: p === d.frase.agente });
    }
    const i = /^\d{1,2}$/.test(p) ? Number(p) : -1;
    if (i < 0 || i >= OPCOES_RK) return err(c, 422, 'opção inválida');
    return c.json({ lugar: gabaritoRk(d.ranking).indexOf(i) });
  });

  app.post('/api/desafio-live/revelar', async (c) => {
    const negado = dono(c);
    if (negado) return negado;
    const body = ((await c.req.json().catch(() => null)) ?? {}) as { rodada?: unknown };
    const jogo = lerRodada(body.rodada);
    if (!jogo) return err(c, 400, 'rodada inválida');
    const { d } = await hoje(c);
    return c.json(respostaDaRodada(d, jogo));
  });
}
