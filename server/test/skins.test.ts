import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { EXCLUSIVOS_PIXEL } from '../../src/game/avatar-pixel';
import { createTestDb } from './d1-sqlite';

/** Skins do avatar: ganhar pelas metas, guardar o que ganhou e só usar o que tem. */

const clock = Date.parse('2026-12-10T18:00:00Z');
let db: ReturnType<typeof createTestDb>;
let env: any;
let ipSeq = 0;
const app = createApp({ now: () => new Date(clock) });
const BONECO = 'av:a:0.0.1.0.0.0.0.0.0.0';

beforeEach(() => {
  db = createTestDb();
  env = { DB: db.db, EXTRA_ORIGINS: '', SITE_URL: 'https://triviavlr.com.br' };
});

async function call(method: string, path: string, opts: { token?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = { 'CF-Connecting-IP': `10.8.0.${++ipSeq % 250}` };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await app.request(`https://api.test${path}`, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) }, env);
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
async function novo(nickname: string) {
  const r = await call('POST', '/api/players', { body: { nickname } });
  expect(r.status).toBe(201);
  return r.json as { playerId: string; token: string };
}
const jogou = (id: string, dias: number) => {
  for (let i = 0; i < dias; i++) db.raw.prepare("INSERT INTO results (player_id, mode, date, score, data, created_at) VALUES (?, 'trivia_daily', ?, 500, '{}', 1)").run(id, `2026-11-${String(i + 1).padStart(2, '0')}`);
};

describe('skins do avatar', () => {
  it('conta nova não tem skin e não consegue usar uma', async () => {
    const a = await novo('Ana Clara');
    expect((await call('GET', '/api/me/skins')).status).toBe(401);
    const s = (await call('GET', '/api/me/skins', { token: a.token })).json;
    expect(s.owned).toEqual([]);
    expect(s.progress).toEqual({ dias: 0, seguidos: 0, v1x1: 0, jrank: 0, vrank: 0, liga: -1, degrau: -1, amigos: 0, indicados: 0 });
    // Sem skin, o boneco salva normalmente.
    expect((await call('POST', '/api/me/avatar', { token: a.token, body: { custom: BONECO } })).status).toBe(200);
    expect((await call('POST', '/api/me/avatar', { token: a.token, body: { custom: `${BONECO}~1.0.0.0` } })).status).toBe(403);
    // Peça que não existe nem chega a ser conferida.
    expect((await call('POST', '/api/me/avatar', { token: a.token, body: { custom: `${BONECO}~99.0.0.0` } })).status).toBe(400);
  });

  it('bater a meta libera a skin, e ela fica', async () => {
    const a = await novo('Ana Clara');
    jogou(a.playerId, 7);
    const s = (await call('GET', '/api/me/skins', { token: a.token })).json;
    expect(s.progress.dias).toBe(7);
    // 7 dias seguidos: também vem o Foguinho.
    expect(s.progress.seguidos).toBe(7);
    expect(s.owned.sort()).toEqual(['acessorio:gato', 'borda:chama', 'borda:faisca', 'fundo:neon', 'mascote:foguinho', 'mascote:pintinho']);
    expect(s.novas.sort()).toEqual(s.owned);
    expect((await call('GET', '/api/me/skins', { token: a.token })).json.novas).toEqual([]);
    const r = await call('POST', '/api/me/avatar', { token: a.token, body: { custom: `${BONECO}~1.1.0.1` } });
    expect(r.json.avatar.custom).toBe(`${BONECO}~1.1.0.1`);
    // Galáxia pede 30 dias.
    expect((await call('POST', '/api/me/avatar', { token: a.token, body: { custom: `${BONECO}~3.1.0.1` } })).status).toBe(403);
  });

  it('a liga libera a moldura e ela continua depois de cair', async () => {
    const a = await novo('Ana Clara');
    db.raw.prepare('INSERT INTO ranked_players (player_id, rating, games, wins, league, division, placed_at, updated_at) VALUES (?, 1500, 10, 6, 3, 1, 1, 1)').run(a.playerId);
    const s = (await call('GET', '/api/me/skins', { token: a.token })).json;
    expect(s.owned.sort()).toEqual(['acessorio:headset', 'borda:bronze1', 'borda:bronze2', 'borda:bronze3', 'borda:ferro1', 'borda:ferro2', 'borda:ferro3', 'borda:ouro1', 'borda:prata1', 'borda:prata2', 'borda:prata3', 'moldura:ouro']);
    db.raw.prepare('UPDATE ranked_players SET league = 1 WHERE player_id = ?').run(a.playerId);
    expect((await call('POST', '/api/me/avatar', { token: a.token, body: { custom: `${BONECO}~0.3.1.0` } })).status).toBe(200);
  });

  it('salvar o avatar já conta a meta batida, sem precisar abrir a lista antes', async () => {
    const a = await novo('Ana Clara');
    jogou(a.playerId, 3);
    expect((await call('POST', '/api/me/avatar', { token: a.token, body: { custom: `${BONECO}~1.0.0.0` } })).status).toBe(200);
  });

  it('o dono tem todas', async () => {
    const d = await novo('OpalaTV');
    // As 65 skins das metas e as exclusivas (de pessoas reais).
    const owned = (await call('GET', '/api/me/skins', { token: d.token })).json.owned;
    expect(owned).toHaveLength(65 + EXCLUSIVOS_PIXEL.length);
    expect(owned).toContain('exclusivo:soca-fofo');
    expect((await call('POST', '/api/me/avatar', { token: d.token, body: { custom: `${BONECO}~9.9.7.7.3` } })).status).toBe(200);
  });
});

describe('foguinho', () => {
  it('conta os dias seguidos da conta', async () => {
    const a = await novo('Ana Clara');
    expect((await call('GET', '/api/me/streak')).status).toBe(401);
    expect((await call('GET', '/api/me/streak', { token: a.token })).json).toEqual({ current: 0, best: 0, last: null });
    const ins = (d: string, m = 'trivia_daily') => db.raw.prepare("INSERT INTO results (player_id, mode, date, score, data, created_at) VALUES (?, ?, ?, 500, '{}', 1)").run(a.playerId, m, d);
    for (const d of ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-08', '2026-12-09', '2026-12-10']) ins(d);
    ins('2026-12-10', 'top5');
    expect((await call('GET', '/api/me/streak', { token: a.token })).json).toEqual({ current: 3, best: 4, last: '2026-12-10' });
  });

  it('Linha do tempo, Conexões e Trajetória também contam, vencidas ou não', async () => {
    const a = await novo('Ana Clara');
    const ins = (d: string, jogo: string, won: number) => db.raw.prepare('INSERT INTO acertos_diarios (player_id, jogo, date, won, created_at) VALUES (?, ?, ?, ?, 1)').run(a.playerId, jogo, d, won);
    db.raw.prepare("INSERT INTO results (player_id, mode, date, score, data, created_at) VALUES (?, 'trivia_daily', '2026-12-07', 500, '{}', 1)").run(a.playerId);
    ins('2026-12-08', 'linha', 0);
    ins('2026-12-09', 'conexoes', 1);
    ins('2026-12-09', 'trajetoria', 0);
    ins('2026-12-10', 'trajetoria', 1);
    expect((await call('GET', '/api/me/streak', { token: a.token })).json).toEqual({ current: 4, best: 4, last: '2026-12-10' });
  });
});

describe('indique um amigo', () => {
  const link = async (token: string) => (await call('GET', '/api/friends/link', { token })).json.code as string;
  it('conta nova que entra pelo link vira indicada, e vale depois de 3 dias de diário', async () => {
    const a = await novo('Ana Clara');
    const code = await link(a.token);
    const b = await novo('Beto Vlr');
    expect((await call('POST', `/api/friends/link/${code}`, { token: b.token, body: {} })).status).toBe(200);
    let r = (await call('GET', '/api/me/referrals', { token: a.token })).json;
    expect(r).toMatchObject({ code, valid: 0, needDays: 3 });
    expect(r.list).toEqual([{ nickname: 'Beto Vlr', avatar: null, at: clock, days: 0, valid: false }]);
    expect((await call('GET', '/api/me/skins', { token: a.token })).json.progress.indicados).toBe(0);
    jogou(b.playerId, 3);
    r = (await call('GET', '/api/me/referrals', { token: a.token })).json;
    expect(r.list[0]).toMatchObject({ days: 3, valid: true });
    const s = (await call('GET', '/api/me/skins', { token: a.token })).json;
    expect(s.progress.indicados).toBe(1);
    expect(s.owned).toContain('borda:anfitriao1');
    // Abrir o link de novo (ou o de outra pessoa) não conta duas vezes.
    await call('POST', `/api/friends/link/${code}`, { token: b.token, body: {} });
    const c2 = await novo('Caio');
    await call('POST', `/api/friends/link/${await link(c2.token)}`, { token: b.token, body: {} });
    expect((await call('GET', '/api/me/referrals', { token: a.token })).json.list).toHaveLength(1);
    expect((await call('GET', '/api/me/referrals', { token: c2.token })).json.list).toHaveLength(0);
  });
  it('conta antiga vira amiga, mas não conta como indicada', async () => {
    const a = await novo('Ana Clara');
    const b = await novo('Beto Vlr');
    db.raw.prepare('UPDATE players SET created_at = ? WHERE id = ?').run(clock - 8 * 86_400_000, b.playerId);
    expect((await call('POST', `/api/friends/link/${await link(a.token)}`, { token: b.token, body: {} })).status).toBe(200);
    expect((await call('GET', '/api/me/referrals', { token: a.token })).json.list).toEqual([]);
    expect((await call('GET', '/api/me/referrals')).status).toBe(401);
  });
});
