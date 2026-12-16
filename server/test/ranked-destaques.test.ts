import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { FIM_TEMPORADA } from '../../src/game/temporada';
import { createTestDb } from './d1-sqlite';

/** Rotas públicas dos incentivos: lista por divisão, selos no perfil e os destaques da página inicial. */

const clock = Date.parse('2026-12-09T18:00:00Z');
let db: ReturnType<typeof createTestDb>;
let env: any;
let ip = 0;
const app = createApp({ now: () => new Date(clock) });

beforeEach(() => {
  db = createTestDb();
  env = { DB: db.db, EXTRA_ORIGINS: '' };
});

async function call(path: string) {
  const res = await app.request(`https://api.test${path}`, { headers: { 'CF-Connecting-IP': `10.9.0.${++ip % 250}` } }, env);
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}

async function jogador(nick: string, league: number, division: number, placedAt = clock) {
  const r = await app.request('https://api.test/api/players', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': `10.8.0.${++ip % 250}` }, body: JSON.stringify({ nickname: nick }) }, env);
  const id = ((await r.json()) as any).id ?? db.raw.prepare('SELECT id FROM players WHERE nickname = ?').get(nick)!.id;
  db.raw.prepare('INSERT INTO ranked_players (player_id, rating, games, league, division, placed_at, updated_at) VALUES (?, 1000, 5, ?, ?, ?, ?)').run(id, league, division, placedAt, clock);
  return id as string;
}

describe('incentivos do competitivo', () => {
  it('leaderboard por divisão: só a divisão pedida, e diz se a liga ainda não tem 1º', async () => {
    await jogador('Alfa', 4, 1);
    await jogador('Bravo', 4, 2);
    const r = await call('/api/ranked/leaderboard?league=4&division=2');
    expect(r.status).toBe(200);
    expect(r.json.rows.map((x: any) => x.nickname)).toEqual(['Bravo']);
    expect(r.json).toMatchObject({ division: 2, divCounts: [1, 1, 0], first: null, firstBadge: true });
    expect((await call('/api/ranked/leaderboard?league=4&division=4')).status).toBe(400);
    expect((await call('/api/ranked/leaderboard?league=8&division=2')).status).toBe(400);
    expect((await call('/api/ranked/leaderboard?league=2')).json.firstBadge).toBe(false);
  });

  it('perfil traz os selos; destaques trazem a temporada e os 1º a chegar', async () => {
    const id = await jogador('Fundadora', 5, 1);
    db.raw.prepare("INSERT INTO ranked_firsts (league, player_id, week, at) VALUES (5, ?, '2026-11-30', ?)").run(id, clock);
    const p = await call('/api/ranked/profile/Fundadora');
    expect(p.json.badges).toEqual({ fundador: true, primeiros: [5], temporadas: [], medalhas: { ouro: 0, prata: 0, bronze: 0 } });
    const d = await call('/api/ranked/destaques');
    expect(d.json.season).toEqual({ number: 1, endsAt: FIM_TEMPORADA, ended: false });
    expect(d.json.firsts.map((f: any) => [f.league, f.nickname])).toEqual([[5, 'Fundadora']]);
    expect(d.json.top).toEqual([]);
    expect(d.json.promoted).toEqual({ week: null, rows: [] });
    expect((await call('/api/ranked/leaderboard?league=5')).json.first).toMatchObject({ nickname: 'Fundadora' });
  });
});
