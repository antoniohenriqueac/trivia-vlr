import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { MAX_AMIGOS } from '../src/ranked/friends';
import { createTestDb } from './d1-sqlite';

/** Amigos do competitivo: pedir pelo apelido, aceitar, recusar, desfazer e a lista ordenada. */

let clock = Date.parse('2026-12-02T18:00:00Z');
let db: ReturnType<typeof createTestDb>;
let env: any;
let ipSeq = 0;
const app = createApp({ now: () => new Date(clock) });

beforeEach(() => {
  clock = Date.parse('2026-12-02T18:00:00Z');
  db = createTestDb();
  env = { DB: db.db, EXTRA_ORIGINS: '', SITE_URL: 'https://triviavlr.com.br' };
});

async function call(method: string, path: string, opts: { token?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = { 'CF-Connecting-IP': `10.3.0.${++ipSeq % 250}` };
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
const naLiga = (id: string, league: number, division: number, rating: number) =>
  db.raw.prepare('INSERT INTO ranked_players (player_id, rating, games, wins, league, division, placed_at, updated_at) VALUES (?, ?, 10, 6, ?, ?, 1, 1)').run(id, rating, league, division);
const nomes = (l: { nickname: string }[]) => l.map((x) => x.nickname);

describe('amigos', () => {
  it('pedir, ver o pedido dos dois lados, aceitar e desfazer', async () => {
    const a = await novo('Ana Clara');
    const b = await novo('Beto Vlr');
    expect((await call('GET', '/api/friends')).status).toBe(401);
    expect((await call('POST', '/api/friends', { body: { nickname: 'Beto Vlr' } })).status).toBe(401);
    // O apelido vale sem caixa, acento ou pontuação.
    expect((await call('POST', '/api/friends', { token: a.token, body: { nickname: 'beto vlr!' } })).json).toEqual({ nickname: 'Beto Vlr', status: 'pending' });
    // Pedir de novo não muda nada.
    expect((await call('POST', '/api/friends', { token: a.token, body: { nickname: 'Beto Vlr' } })).json.status).toBe('pending');
    const la = (await call('GET', '/api/friends', { token: a.token })).json;
    const lb = (await call('GET', '/api/friends', { token: b.token })).json;
    expect([nomes(la.friends), nomes(la.incoming), nomes(la.outgoing)]).toEqual([[], [], ['Beto Vlr']]);
    expect([nomes(lb.friends), nomes(lb.incoming), nomes(lb.outgoing)]).toEqual([[], ['Ana Clara'], []]);
    // Quem pediu não aceita o próprio pedido.
    expect((await call('POST', '/api/friends/accept', { token: a.token, body: { nickname: 'Beto Vlr' } })).status).toBe(404);
    expect((await call('POST', '/api/friends/accept', { token: b.token, body: { nickname: 'Ana Clara' } })).json).toEqual({ nickname: 'Ana Clara', status: 'accepted' });
    expect(nomes((await call('GET', '/api/friends', { token: a.token })).json.friends)).toEqual(['Beto Vlr']);
    expect(nomes((await call('GET', '/api/friends', { token: b.token })).json.friends)).toEqual(['Ana Clara']);
    expect((await call('POST', '/api/friends', { token: b.token, body: { nickname: 'Ana Clara' } })).json.status).toBe('accepted');
    // Desfazer vale para os dois.
    expect((await call('POST', '/api/friends/remove', { token: b.token, body: { nickname: 'Ana Clara' } })).json).toEqual({ ok: true });
    expect((await call('GET', '/api/friends', { token: a.token })).json).toMatchObject({ friends: [], incoming: [], outgoing: [] });
  });

  it('pedidos cruzados viram amizade; recusar apaga o pedido', async () => {
    const a = await novo('Ana Clara');
    const b = await novo('Beto Vlr');
    const c = await novo('Caio Vlr');
    await call('POST', '/api/friends', { token: a.token, body: { nickname: 'Beto Vlr' } });
    expect((await call('POST', '/api/friends', { token: b.token, body: { nickname: 'Ana Clara' } })).json.status).toBe('accepted');
    await call('POST', '/api/friends', { token: c.token, body: { nickname: 'Ana Clara' } });
    await call('POST', '/api/friends/remove', { token: a.token, body: { nickname: 'Caio Vlr' } });
    expect((await call('GET', '/api/friends', { token: c.token })).json.outgoing).toEqual([]);
    expect((await call('POST', '/api/friends/accept', { token: a.token, body: { nickname: 'Caio Vlr' } })).status).toBe(404);
  });

  it('apelido que não existe, você mesmo e corpo inválido são recusados', async () => {
    const a = await novo('Ana Clara');
    expect((await call('POST', '/api/friends', { token: a.token, body: { nickname: 'Ninguem' } })).status).toBe(404);
    expect((await call('POST', '/api/friends', { token: a.token, body: {} })).status).toBe(404);
    expect((await call('POST', '/api/friends', { token: a.token, body: { nickname: 'ana clara' } })).status).toBe(400);
    expect((await call('POST', '/api/friends/remove', { token: a.token, body: { nickname: 'Ninguem' } })).json).toEqual({ ok: true });
  });

  it('a lista vem por liga e divisão, depois pontos da semana; o rating só de quem já o tem visível', async () => {
    const eu = await novo('Eu Mesmo');
    const amigos = [await novo('Prata Tres'), await novo('Ouro Um'), await novo('Sem Liga'), await novo('Ouro Dois')];
    naLiga(amigos[0].playerId, 2, 3, 1010);
    naLiga(amigos[1].playerId, 3, 1, 1100);
    naLiga(amigos[3].playerId, 3, 2, 1150);
    for (const x of amigos) {
      await call('POST', '/api/friends', { token: eu.token, body: { nickname: x.nickname } });
      await call('POST', '/api/friends/accept', { token: x.token, body: { nickname: 'Eu Mesmo' } });
    }
    const g = db.raw.prepare("INSERT INTO ranked_groups (week, league, size) VALUES ('2026-11-30', 3, 1)").run();
    db.raw.prepare("INSERT INTO ranked_entries (week, player_id, group_id, league, points, games, wins) VALUES ('2026-11-30', ?, ?, 3, 75, 3, 3)").run(amigos[1].playerId, g.lastInsertRowid);
    const l = (await call('GET', '/api/friends', { token: eu.token })).json;
    expect(l.max).toBe(MAX_AMIGOS);
    expect(l.friends).toEqual([
      { nickname: 'Ouro Dois', avatar: null, league: 3, division: 2, rating: 1150, games: 10, wins: 6, weekPoints: 0 },
      { nickname: 'Ouro Um', avatar: null, league: 3, division: 1, rating: 1100, games: 10, wins: 6, weekPoints: 75 },
      { nickname: 'Prata Tres', avatar: null, league: 2, division: 3, rating: null, games: 10, wins: 6, weekPoints: 0 },
      { nickname: 'Sem Liga', avatar: null, league: null, division: null, rating: null, games: 0, wins: 0, weekPoints: 0 },
    ]);
  });

  it('há um limite de amizades por jogador', async () => {
    const a = await novo('Ana Clara');
    await novo('Beto Vlr');
    const ins = db.raw.prepare("INSERT INTO friendships (player_lo, player_hi, requested_by, status, created_at) VALUES (?, ?, ?, 'accepted', 1)");
    for (let i = 0; i < MAX_AMIGOS; i++) {
      const id = `zz-${String(i).padStart(3, '0')}`;
      db.raw.prepare('INSERT INTO players (id, nickname, nickname_key, token_hash, created_at) VALUES (?, ?, ?, ?, 1)').run(id, `Bot ${i}`, `bot${i}`, `h${i}`);
      const [lo, hi] = a.playerId < id ? [a.playerId, id] : [id, a.playerId];
      ins.run(lo, hi, id);
    }
    expect((await call('POST', '/api/friends', { token: a.token, body: { nickname: 'Beto Vlr' } })).status).toBe(409);
  });
});
