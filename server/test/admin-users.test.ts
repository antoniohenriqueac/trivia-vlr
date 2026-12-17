import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { BAN_SEMPRE } from '../src/routes/admin-users';
import { createTestDb } from './d1-sqlite';

/** Painel de usuários: só o dono, banimento do site, punições diretas e edição da conta. */

let clock = Date.parse('2026-12-10T18:00:00Z');
const DIA = 86_400_000;

describe('painel de usuários', () => {
  let db: ReturnType<typeof createTestDb>;
  let env: any;
  let sala: { path: string; body: any }[];
  let fila: any[];
  let ipSeq = 0;
  const app = createApp({ now: () => new Date(clock) });

  beforeEach(() => {
    clock = Date.parse('2026-12-10T18:00:00Z');
    db = createTestDb();
    sala = [];
    fila = [];
    const ok = () => new Response('{"ok":true,"ticket":"t"}', { headers: { 'Content-Type': 'application/json' } });
    env = {
      DB: db.db,
      EXTRA_ORIGINS: '',
      SITE_URL: 'https://triviavlr.com.br',
      PAPO: { idFromName: (n: string) => n, get: () => ({ fetch: async (url: string, init?: RequestInit) => (new URL(url).pathname === '/ticket' || sala.push({ path: new URL(url).pathname, body: JSON.parse(String(init?.body)) }), ok()) }) },
      QUEUE: { idFromName: (n: string) => n, get: () => ({ fetch: async (_u: string, init?: RequestInit) => (fila.push(JSON.parse(String(init?.body))), ok()) }) },
    };
  });

  async function call(method: string, path: string, opts: { token?: string; body?: unknown } = {}) {
    const headers: Record<string, string> = { 'CF-Connecting-IP': `10.8.${Math.floor(++ipSeq / 250)}.${ipSeq % 250}` };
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
  const agir = (token: string, body: object) => call('POST', '/api/admin/users', { token, body });
  const naLiga = (id: string, league: number, rating = 1200) =>
    db.raw.prepare('INSERT INTO ranked_players (player_id, rating, games, wins, league, placed_at, updated_at) VALUES (?, ?, 20, 9, ?, 1, 1)').run(id, rating, league);

  it('só o dono entra no painel', async () => {
    const a = await novo('Ana Clara');
    expect((await call('GET', '/api/admin/users')).status).toBe(401);
    expect((await call('GET', '/api/admin/users', { token: a.token })).status).toBe(403);
    expect((await call('GET', '/api/admin/users/Ana Clara', { token: a.token })).status).toBe(403);
    expect((await agir(a.token, { nickname: 'Ana Clara', action: 'unban' })).status).toBe(403);
  });

  it('procura pelo começo do apelido e mostra a ficha', async () => {
    const d = await novo('OpalaTV');
    const a = await novo('Ana Clara');
    await novo('Anderson');
    await novo('Bia');
    naLiga(a.playerId, 2);
    const r = await call('GET', '/api/admin/users?q=an', { token: d.token });
    expect(r.json.found.map((u: any) => u.nickname)).toEqual(['Ana Clara', 'Anderson']);
    expect(r.json.found[0]).toMatchObject({ league: 2, bannedUntil: null, suspendedUntil: null });
    const f = await call('GET', `/api/admin/users/${encodeURIComponent('ana clara')}`, { token: d.token });
    expect(f.json.user).toMatchObject({ nickname: 'Ana Clara', owner: false, hasEmail: false, ranked: { league: 2, rating: 1200, games: 20, wins: 9 }, daily: { results: 0, days: 0 }, bannedUntil: null });
    expect((await call('GET', '/api/admin/users/Ninguem', { token: d.token })).status).toBe(404);
    // Sem busca: quem está punido e as contas mais novas.
    const l = await call('GET', '/api/admin/users', { token: d.token });
    expect(l.json.punished).toEqual([]);
    expect(l.json.recent.length).toBe(4);
  });

  it('banir: a conta não escreve mais nada, some dos rankings e da busca, e sai do chat e da fila', async () => {
    const d = await novo('OpalaTV');
    const a = await novo('Ana Clara');
    naLiga(a.playerId, 3, 1500);
    expect((await call('GET', '/api/ranked/top')).json.rows.length).toBe(1);
    const r = await agir(d.token, { nickname: 'Ana Clara', action: 'ban', days: 7 });
    expect(r.json.user.bannedUntil).toBe(clock + 7 * DIA);
    expect(sala).toEqual([{ path: '/mudo', body: { pid: a.playerId } }]);
    expect(fila).toEqual([{ playerId: a.playerId }]);
    // Ler ainda dá; escrever não.
    expect((await call('GET', '/api/me', { token: a.token })).status).toBe(200);
    const w = await call('POST', '/api/chat/ticket', { token: a.token, body: {} });
    expect(w.status).toBe(403);
    expect(w.json).toMatchObject({ banned: true, bannedUntil: clock + 7 * DIA });
    expect((await call('PATCH', '/api/me', { token: a.token, body: { nickname: 'Outro Nome' } })).status).toBe(403);
    expect((await call('GET', '/api/ranked/top')).json.rows).toEqual([]);
    expect((await call('GET', '/api/ranked/leaderboard?league=3')).json.rows).toEqual([]);
    expect((await call('GET', '/api/ranked/search?q=ana')).json.players).toEqual([]);
    expect((await call('GET', '/api/admin/users', { token: d.token })).json.punished.map((u: any) => u.nickname)).toEqual(['Ana Clara']);
    // Desbanir devolve tudo.
    expect((await agir(d.token, { nickname: 'Ana Clara', action: 'unban' })).json.user.bannedUntil).toBeNull();
    expect((await call('POST', '/api/chat/ticket', { token: a.token, body: {} })).status).toBe(200);
    expect((await call('GET', '/api/ranked/top')).json.rows.length).toBe(1);
  });

  it('banimento com prazo vence sozinho; para sempre não', async () => {
    const d = await novo('OpalaTV');
    const a = await novo('Ana Clara');
    const b = await novo('Bia Souza');
    await agir(d.token, { nickname: 'Ana Clara', action: 'ban', days: 1 });
    expect((await agir(d.token, { nickname: 'Bia Souza', action: 'ban', days: 0 })).json.user.bannedUntil).toBe(BAN_SEMPRE);
    clock += DIA + 1;
    expect((await call('POST', '/api/chat/ticket', { token: a.token, body: {} })).status).toBe(200);
    expect(db.raw.prepare('SELECT banned_until AS u FROM players WHERE id = ?').get(a.playerId)).toEqual({ u: null });
    const w = await call('POST', '/api/chat/ticket', { token: b.token, body: {} });
    expect(w.status).toBe(403);
    expect(w.json.bannedUntil).toBeNull();
  });

  it('suspender direto, e desfazer; não vale contra o dono; silenciar não existe mais (só o banimento)', async () => {
    const d = await novo('OpalaTV');
    const a = await novo('Ana Clara');
    for (const action of ['mute', 'unmute']) expect((await agir(d.token, { nickname: 'Ana Clara', action, days: 0 })).status).toBe(400);
    expect((await call('POST', '/api/chat/mute', { token: d.token, body: { nickname: 'Ana Clara', days: 1 } })).status).toBe(404);
    const s = await agir(d.token, { nickname: 'Ana Clara', action: 'suspend', days: 3 });
    expect(s.json.user.suspendedUntil).toBe(clock + 3 * DIA);
    expect(fila).toEqual([{ playerId: a.playerId }]);
    expect((await agir(d.token, { nickname: 'Ana Clara', action: 'suspend', days: 0 })).status).toBe(400);
    expect((await agir(d.token, { nickname: 'Ana Clara', action: 'unsuspend' })).json.user.suspendedUntil).toBeNull();
    for (const action of ['ban', 'suspend']) expect((await agir(d.token, { nickname: 'OpalaTV', action, days: 1 })).status).toBe(400);
    expect((await agir(d.token, { nickname: 'Ana Clara', action: 'apagar' })).status).toBe(400);
    expect((await agir(d.token, { nickname: 'Ninguem', action: 'unban' })).status).toBe(404);
  });

  it('toda ação do dono fica no registro, com quem, o quê, o detalhe e quando', async () => {
    const d = await novo('OpalaTV');
    const a = await novo('Ana Clara');
    await novo('Bia Souza');
    await agir(d.token, { nickname: 'Ana Clara', action: 'ban', days: 7 });
    clock += 60_000;
    await agir(d.token, { nickname: 'Ana Clara', action: 'unban' });
    await agir(d.token, { nickname: 'Ana Clara', action: 'rename', newNickname: 'Ana Nova' });
    await agir(d.token, { nickname: 'Bia Souza', action: 'ban', days: 0 });
    // Ação recusada não entra no registro.
    await agir(d.token, { nickname: 'OpalaTV', action: 'ban', days: 1 });
    await agir(a.token, { nickname: 'Bia Souza', action: 'ban', days: 1 });

    const geral = (await call('GET', '/api/admin/users', { token: d.token })).json.log;
    expect(geral.map((l: any) => [l.action, l.target, l.detail])).toEqual([
      ['ban', 'Bia Souza', 'para sempre'],
      ['rename', 'Ana Nova', 'de “Ana Clara” para “Ana Nova”'],
      ['unban', 'Ana Nova', null],
      ['ban', 'Ana Nova', '7 dias'],
    ]);
    expect(geral[3]).toMatchObject({ admin: 'OpalaTV', at: clock - 60_000, targetThen: 'Ana Clara' });
    // Na ficha, só as ações sobre aquela conta.
    const ficha = await call('GET', '/api/admin/users/Ana Nova', { token: d.token });
    expect(ficha.json.log.map((l: any) => l.action)).toEqual(['rename', 'unban', 'ban']);
    expect((await agir(d.token, { nickname: 'Ana Nova', action: 'clear-avatar' })).json.log[0]).toMatchObject({ action: 'clear-avatar', target: 'Ana Nova' });
  });

  it('o apelido do dono não sai da conta dele (ninguém consegue pegá-lo depois)', async () => {
    const d = await novo('OpalaTV');
    expect((await call('PATCH', '/api/me', { token: d.token, body: { nickname: 'Outro Nome' } })).status).toBe(400);
    // Só maiúsculas e pontuação podem mudar.
    expect((await call('PATCH', '/api/me', { token: d.token, body: { nickname: 'OPALATV' } })).json.nickname).toBe('OPALATV');
    expect((await call('GET', '/api/admin/users', { token: d.token })).status).toBe(200);
    // Quem tenta criar o mesmo apelido ganha um sufixo, e não vira dono.
    const x = await call('POST', '/api/players', { body: { nickname: 'opalatv' } });
    expect(x.json.nickname).not.toBe('opalatv');
    expect((await call('GET', '/api/admin/users', { token: x.json.token })).status).toBe(403);
  });

  it('troca o apelido, tira a foto e zera as diárias e o competitivo', async () => {
    const d = await novo('OpalaTV');
    const a = await novo('Ana Clara');
    await novo('Bia Souza');
    expect((await agir(d.token, { nickname: 'Ana Clara', action: 'rename', newNickname: 'bia souza' })).status).toBe(409);
    expect((await agir(d.token, { nickname: 'Ana Clara', action: 'rename', newNickname: 'x' })).status).toBe(400);
    const r = await agir(d.token, { nickname: 'Ana Clara', action: 'rename', newNickname: 'Ana Nova' });
    expect(r.json.user.nickname).toBe('Ana Nova');
    expect((await call('GET', '/api/me', { token: a.token })).json.nickname).toBe('Ana Nova');

    db.raw.prepare("UPDATE players SET avatar_custom = 'av:1:2', photo_border = 3 WHERE id = ?").run(a.playerId);
    const f = await agir(d.token, { nickname: 'Ana Nova', action: 'clear-avatar' });
    expect(f.json.user.avatar).toBeNull();
    expect(sala[sala.length - 1]).toEqual({ path: '/perfil', body: { pid: a.playerId, avatar: null } });
    expect(db.raw.prepare('SELECT avatar_custom AS c, avatar_hidden AS h, photo_border AS b FROM players WHERE id = ?').get(a.playerId)).toEqual({ c: null, h: 1, b: 0 });

    db.raw.prepare("INSERT INTO results (player_id, mode, date, score, data, created_at) VALUES (?, 'trivia_daily', '2026-12-09', 500, '{}', 1)").run(a.playerId);
    expect((await call('GET', '/api/admin/users/Ana Nova', { token: d.token })).json.user.daily).toMatchObject({ results: 1, days: 1 });
    expect((await agir(d.token, { nickname: 'Ana Nova', action: 'reset-daily' })).json.user.daily).toMatchObject({ results: 0, days: 0 });

    naLiga(a.playerId, 4, 1700);
    const g = db.raw.prepare("INSERT INTO ranked_groups (week, league, size) VALUES ('2026-12-07', 4, 1)").run();
    db.raw.prepare("INSERT INTO ranked_entries (week, player_id, group_id, league, points, games, wins) VALUES ('2026-12-07', ?, ?, 4, 80, 3, 3)").run(a.playerId, g.lastInsertRowid);
    db.raw.prepare('UPDATE ranked_players SET suspended_until = ? WHERE player_id = ?').run(clock + DIA, a.playerId);
    const z = await agir(d.token, { nickname: 'Ana Nova', action: 'reset-ranked' });
    expect(z.json.user.ranked).toEqual({ league: null, division: 1, rating: 1000, games: 0, wins: 0, losses: 0 });
    expect(z.json.user.suspendedUntil).toBe(clock + DIA);
    expect(db.raw.prepare('SELECT COUNT(*) AS n FROM ranked_entries WHERE player_id = ?').get(a.playerId)).toEqual({ n: 0 });
    expect(db.raw.prepare('SELECT size FROM ranked_groups WHERE id = ?').get(g.lastInsertRowid)).toEqual({ size: 0 });
  });

  it('libera tudo para uma conta (skins e passe, como a do dono) e tira a liberação', async () => {
    const d = await novo('OpalaTV');
    const a = await novo('Ana Clara');
    const COD = 'av:x:6.0.0.0.0.0.0.0~0.1.2';
    const usar = () => call('POST', '/api/me/avatar', { token: a.token, body: { custom: COD } });
    const skins = async (token: string) => (await call('GET', '/api/me/skins', { token })).json;
    const passe = async (token: string) => (await call('GET', '/api/passe', { token })).json.owned;
    expect((await usar()).status).toBe(403);
    // Só o dono libera.
    expect((await agir(a.token, { nickname: 'Ana Clara', action: 'unlock-all' })).status).toBe(403);
    const g = await agir(d.token, { nickname: 'Ana Clara', action: 'unlock-all' });
    expect(g.json.user.allUnlocked).toBe(true);
    expect(g.json.log[0]).toMatchObject({ action: 'unlock-all' });
    expect((await call('GET', '/api/admin/users', { token: d.token })).json.unlocked.map((u: any) => u.nickname)).toEqual(['Ana Clara']);
    const [dela, doDono] = [await skins(a.token), await skins(d.token)];
    expect(dela.owned.sort()).toEqual(doDono.owned.sort());
    expect(dela.passe.sort()).toEqual(doDono.passe.sort());
    expect((await passe(a.token)).sort()).toEqual((await passe(d.token)).sort());
    expect((await usar()).status).toBe(200);
    expect((await agir(d.token, { nickname: 'Ana Clara', action: 'lock-all' })).json.user.allUnlocked).toBe(false);
    expect((await skins(a.token)).owned).not.toContain('exclusivo:soca-fofo');
  });

  it('libera e tira a skin exclusiva; só quem tem pode usar o avatar dela', async () => {
    const d = await novo('OpalaTV');
    const a = await novo('Ana Clara');
    const SKIN = 'exclusivo:soca-fofo';
    const COD = 'av:x:6.0.0.0.0.0.0.0~0.1.2';
    const usar = (token: string) => call('POST', '/api/me/avatar', { token, body: { custom: COD } });
    // A pose do código é um prêmio do passe: a Ana já tem (o teste é da skin exclusiva).
    db.raw.prepare("INSERT INTO player_skins (player_id, skin, origem, created_at) VALUES (?, 'px:pose:double-biceps', 'passe', 0)").run(a.playerId);
    expect((await usar(a.token)).status).toBe(403);
    // O dono tem todas.
    expect((await usar(d.token)).status).toBe(200);
    expect((await call('GET', '/api/admin/users/Ana Clara', { token: d.token })).json.user.exclusives).toEqual([{ id: SKIN, name: 'Soca Fofo', extras: ['E daança'], granted: false }]);
    expect((await agir(d.token, { nickname: 'Ana Clara', action: 'grant-skin', skin: 'exclusivo:nada' })).status).toBe(400);
    const g = await agir(d.token, { nickname: 'Ana Clara', action: 'grant-skin', skin: SKIN });
    expect(g.json.user.exclusives[0].granted).toBe(true);
    expect(g.json.log[0]).toMatchObject({ action: 'grant-skin', detail: 'Soca Fofo' });
    // Liberou: a conta já fica vestida com o personagem (e a dança dele), sem precisar escolher.
    expect(db.raw.prepare('SELECT avatar_custom AS c, avatar_pixel AS p, avatar_source AS s FROM players WHERE id = ?').get(a.playerId)).toEqual({ c: 'av:x:6.0.0.0.0.0.0.0~0.5.2', p: 'av:x:6.0.0.0.0.0.0.0~0.5.2', s: 'custom' });
    expect((await call('GET', '/api/me/skins', { token: a.token })).json.owned).toContain(SKIN);
    expect((await usar(a.token)).status).toBe(200);
    // Tirar a skin que está em uso: o avatar volta ao boneco (pose e fundo ficam).
    const t = await agir(d.token, { nickname: 'Ana Clara', action: 'revoke-skin', skin: SKIN });
    expect(t.json.user.exclusives[0].granted).toBe(false);
    expect(db.raw.prepare('SELECT avatar_custom AS c FROM players WHERE id = ?').get(a.playerId)).toEqual({ c: 'av:x:6.0.0.0.0.0.0.0~0.1' });
    expect((await usar(a.token)).status).toBe(403);
    // Com a "E daança" (a pose só dele): ao tirar a skin, a dança sai junto e o boneco volta a girar.
    await agir(d.token, { nickname: 'Ana Clara', action: 'grant-skin', skin: SKIN });
    expect((await call('POST', '/api/me/avatar', { token: a.token, body: { custom: 'av:x:6.0.0.0.0.0.0.0~0.5.2' } })).status).toBe(200);
    await agir(d.token, { nickname: 'Ana Clara', action: 'revoke-skin', skin: SKIN });
    expect(db.raw.prepare('SELECT avatar_custom AS c FROM players WHERE id = ?').get(a.playerId)).toEqual({ c: 'av:x:6.0.0.0.0.0.0.0' });
  });
});
