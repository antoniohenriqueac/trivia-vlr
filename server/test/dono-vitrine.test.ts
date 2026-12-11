import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { createTestDb } from './d1-sqlite';

/** O dono do site: fora dos rankings, e com o perfil do competitivo de vitrine (Radiante e todos os selos). */

const clock = new Date('2026-12-10T18:00:00Z');
let db: ReturnType<typeof createTestDb>;
let env: any;
let ipSeq = 0;
const app = createApp({ now: () => clock });

beforeEach(() => {
  db = createTestDb();
  env = { DB: db.db, EXTRA_ORIGINS: '', SITE_URL: 'https://triviavlr.com.br' };
});

async function call(method: string, path: string, opts: { token?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = { 'CF-Connecting-IP': `10.7.0.${++ipSeq % 250}` };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await app.request(`https://api.test${path}`, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) }, env);
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
async function novo(nickname: string) {
  const r = await call('POST', '/api/players', { body: { nickname } });
  expect(r.status).toBe(201);
  return r.json as { playerId: string; token: string; nickname: string };
}
const jogou = (id: string, mode: string, score: number) =>
  db.raw.prepare("INSERT INTO results (player_id, mode, date, score, raw_score, final, data, created_at) VALUES (?, ?, '2026-12-09', ?, ?, 1, '{}', 1)").run(id, mode, score, score);

describe('dono do site', () => {
  it('joga, mas não aparece no ranking dos diários nem no do 1x1', async () => {
    const d = await novo('OpalaTV');
    const a = await novo('Ana Clara');
    jogou(d.playerId, 'jogador_daily', 900);
    jogou(a.playerId, 'jogador_daily', 500);
    const lb = (await call('GET', '/api/leaderboard?mode=all&period=day&date=2026-12-09', { token: d.token })).json;
    expect(lb.entries.map((e: any) => e.nickname)).toEqual(['Ana Clara']);
    expect(lb.entries[0].rank).toBe(1);
    expect(lb.totalPlayers).toBe(1);
    expect(lb.me).toBeNull();
    for (const [id, opp, outcome] of [[d.playerId, a.playerId, 'win'], [a.playerId, d.playerId, 'loss']])
      db.raw.prepare("INSERT INTO live_results (match_id, player_id, opponent_id, mode, date, outcome, reason, status, score, attempts, time_ms, data, created_at) VALUES ('ABCDEF', ?, ?, '1x1_trivia', '2026-12-09', ?, 'pontos', 'ok', 1, 1, 1, '{}', 1)").run(id, opp, outcome);
    const duelo = (await call('GET', '/api/leaderboard/1x1?period=all')).json;
    expect(duelo.entries.map((e: any) => e.nickname)).toEqual(['Ana Clara']);
  });

  it('o perfil do dono aparece como Radiante e com todos os selos, sem nada no banco', async () => {
    await novo('OpalaTV');
    await novo('Ana Clara');
    const p = (await call('GET', '/api/ranked/profile/OpalaTV')).json;
    expect(p).toMatchObject({ frame: 'radiante', league: 8, division: 1, placement: { done: true }, badges: { fundador: true, primeiros: [4, 5, 6, 7, 8] } });
    expect(db.raw.prepare('SELECT COUNT(*) AS n FROM ranked_firsts').get()).toEqual({ n: 0 });
    expect(db.raw.prepare('SELECT COUNT(*) AS n FROM ranked_players WHERE league IS NOT NULL').get()).toEqual({ n: 0 });
    // Os outros perfis continuam de verdade.
    expect((await call('GET', '/api/ranked/profile/Ana%20Clara')).json).toMatchObject({ league: null, badges: { fundador: false, primeiros: [] } });
    expect((await call('GET', '/api/ranked/profile/Ana%20Clara')).json.frame).toBeUndefined();
  });
});
