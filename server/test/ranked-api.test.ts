import { beforeEach, describe, expect, it } from 'vitest';
import { REVELA_DUELO_MS } from '../../src/game/duelo';
import { createApp } from '../src/app';
import { COUNTDOWN_MS, RANKED_JOIN_MS } from '../src/live/engine';
import { localDoItem, type DueloGame } from '../src/live/modes/duelo';
import { QueueHost, type QueuePlayer } from '../src/ranked/queue';
import { createRankedRoom } from '../src/ranked/queue-do';
import { closeRankedWeek, ensureEntry, rankedPlayer, recentSeen } from '../src/ranked/store';
import { createTestDb } from './d1-sqlite';
import { fakeRooms } from './live-fakes';

/** Ranked pela API: vínculo com o Discord (simulado), fila, sala ranked, rating no fim. */

let clock = Date.parse('2026-12-02T18:00:00Z');
let db: ReturnType<typeof createTestDb>;
let rooms: ReturnType<typeof fakeRooms>;
let env: any;
let ipSeq = 0;
/** O "Discord": cada `code` de login vira um usuário. */
let discordUsers: Record<string, { id: string; username: string; avatar?: string }>;
let discordCalls: { url: string; body?: string }[];

const fakeFetch = (async (input: any, init?: any) => {
  const url = String(input);
  discordCalls.push({ url, body: init?.body ? String(init.body) : undefined });
  if (url.endsWith('/oauth2/token')) {
    const code = new URLSearchParams(String(init.body)).get('code')!;
    return discordUsers[code] ? Response.json({ access_token: `at-${code}` }) : new Response('{}', { status: 400 });
  }
  if (url.endsWith('/users/@me')) {
    const code = String(init.headers.Authorization).replace('Bearer at-', '');
    return Response.json(discordUsers[code]);
  }
  return new Response('?', { status: 404 });
}) as typeof fetch;

const app = createApp({ now: () => new Date(clock), fetch: fakeFetch });

beforeEach(() => {
  clock = Date.parse('2026-12-02T18:00:00Z');
  db = createTestDb();
  rooms = fakeRooms(db.db, () => clock);
  const fila = new QueueHost({ now: () => clock, createRoom: (a: QueuePlayer, b: QueuePlayer) => createRankedRoom({ DB: db.db, ROOMS: rooms.ns }, a, b) });
  const queueNs = {
    idFromName: (n: string) => n,
    get: () => ({
      fetch: async (url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body));
        return Response.json(new URL(url).pathname === '/beat' ? await fila.beat(body.player) : fila.leave(body.playerId));
      },
    }),
  };
  env = { DB: db.db, EXTRA_ORIGINS: '', ROOMS: rooms.ns, QUEUE: queueNs, DISCORD_CLIENT_ID: 'cid', DISCORD_CLIENT_SECRET: 'segredo', SITE_URL: 'https://triviavlr.com.br' };
  discordUsers = {};
  discordCalls = [];
});

async function call(method: string, path: string, opts: { token?: string; body?: unknown; origin?: string } = {}) {
  const headers: Record<string, string> = { 'CF-Connecting-IP': `10.2.0.${++ipSeq % 250}` };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.origin) headers.Origin = opts.origin;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await app.request(`https://api.test${path}`, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) }, env);
  return { status: res.status, json: (await res.json().catch(() => null)) as any, location: res.headers.get('Location') };
}

async function newPlayer(nickname: string) {
  const r = await call('POST', '/api/players', { body: { nickname } });
  expect(r.status).toBe(201);
  return r.json as { playerId: string; token: string; nickname: string };
}

/** Faz o login com o Discord `discordId` para a conta. Devolve para onde o navegador foi mandado. */
async function vincular(token: string, discordId: string, origin?: string, avatar?: string, photo?: boolean) {
  const start = await call('POST', '/api/auth/discord/start', { token, origin, body: photo ? { photo: true } : undefined });
  if (start.status !== 200) return start;
  const state = new URL(start.json.url).searchParams.get('state')!;
  discordUsers[`code-${discordId}`] = { id: discordId, username: `user${discordId}`, ...(avatar ? { avatar } : {}) };
  return call('GET', `/api/auth/discord/callback?code=code-${discordId}&state=${encodeURIComponent(state)}`);
}

async function vinculado(nickname: string, discordId: string) {
  const p = await newPlayer(nickname);
  expect((await vincular(p.token, discordId)).location).toBe('https://triviavlr.com.br/#/ranked/discord/ok');
  return p;
}

describe('vínculo com o Discord', () => {
  it('começa o login com a URL certa e, na volta, grava o vínculo', async () => {
    const p = await newPlayer('Ana Clara');
    const start = await call('POST', '/api/auth/discord/start', { token: p.token, origin: 'http://localhost:5173' });
    expect(start.status).toBe(200);
    const u = new URL(start.json.url);
    expect(u.origin + u.pathname).toBe('https://discord.com/oauth2/authorize');
    expect(Object.fromEntries(u.searchParams)).toMatchObject({ client_id: 'cid', response_type: 'code', scope: 'identify', redirect_uri: 'https://api.test/api/auth/discord/callback' });
    discordUsers.c1 = { id: '123456789', username: 'ana' };
    const back = await call('GET', `/api/auth/discord/callback?code=c1&state=${u.searchParams.get('state')}`);
    expect(back.status).toBe(302);
    expect(back.location).toBe('http://localhost:5173/#/ranked/discord/ok');
    // O segredo vai só para o Discord, no corpo do pedido do token.
    expect(discordCalls[0].body).toContain('client_secret=segredo');
    const me = await call('GET', '/api/ranked/me', { token: p.token });
    expect(me.json.discord).toEqual({ configured: true, linked: true, name: 'ana' });
    expect(me.json.hasLogin).toBe(true);
    // O mesmo `state` não vale duas vezes.
    expect((await call('GET', `/api/auth/discord/callback?code=c1&state=${u.searchParams.get('state')}`)).location).toMatch(/discord\/expirou$/);
  });

  it('origem desconhecida volta para o site de produção; state inventado não vincula', async () => {
    const p = await newPlayer('Beto Vlr');
    expect((await vincular(p.token, '222222', 'https://malvado.example')).location).toBe('https://triviavlr.com.br/#/ranked/discord/ok');
    const q = await newPlayer('Caio Vlr');
    expect((await call('GET', '/api/auth/discord/callback?code=x&state=inventado')).location).toMatch(/discord\/expirou$/);
    expect((await call('GET', '/api/ranked/me', { token: q.token })).json.discord.linked).toBe(false);
  });

  it('conta já vinculada não vincula de novo', async () => {
    const a = await vinculado('Ana Clara', '111111');
    expect((await call('POST', '/api/auth/discord/start', { token: a.token })).status).toBe(409);
  });

  /** Outro aparelho (conta `b`) entra com o Discord que já é da conta `a`: devolve o código de login. */
  async function pedirLogin(bToken: string, discordId: string) {
    const loc = (await vincular(bToken, discordId)).location!;
    expect(loc).toMatch(/discord\/entrar-[A-Za-z0-9_-]{20,}$/);
    return loc.split('entrar-')[1];
  }
  const diaria = (id: string, date: string, score: number) =>
    db.raw.prepare("INSERT INTO results (player_id, mode, date, score, data, created_at) VALUES (?, 'top5', ?, ?, '{}', 1)").run(id, date, score);
  const resultados = (id: string) => db.raw.prepare('SELECT date, score FROM results WHERE player_id = ? ORDER BY date').all(id);

  it('Discord que já é de outra conta: entra nela neste aparelho, sem juntar', async () => {
    const a = await vinculado('Ana Clara', '111111');
    const b = await newPlayer('Beto Vlr');
    diaria(b.playerId, '2026-12-01', 500);
    const code = await pedirLogin(b.token, '111111');
    // O código só serve a quem pediu.
    expect((await call('POST', '/api/auth/discord/pending', { token: a.token, body: { code } })).status).toBe(409);
    const pend = await call('POST', '/api/auth/discord/pending', { token: b.token, body: { code } });
    expect(pend.json).toEqual({ provider: 'discord', isNew: false, nickname: 'Ana Clara', name: 'user111111', current: 'Beto Vlr', history: 1 });
    const login = await call('POST', '/api/auth/discord/login', { token: b.token, body: { code } });
    expect(login.json).toMatchObject({ playerId: a.playerId, nickname: 'Ana Clara', merged: false });
    // A chave nova abre a conta da Ana; a antiga dela continua valendo; o Beto fica como estava.
    expect((await call('GET', '/api/me', { token: login.json.token })).json).toMatchObject({ playerId: a.playerId });
    expect((await call('GET', '/api/me', { token: a.token })).json).toMatchObject({ playerId: a.playerId });
    expect((await call('GET', '/api/me', { token: b.token })).json).toMatchObject({ playerId: b.playerId, nickname: 'Beto Vlr' });
    expect(resultados(b.playerId)).toHaveLength(1);
    // Uso único.
    expect((await call('POST', '/api/auth/discord/login', { token: b.token, body: { code } })).status).toBe(409);
  });

  it('entrar juntando: o histórico do apelido passa para a conta do Discord', async () => {
    const a = await vinculado('Ana Clara', '111111');
    const b = await newPlayer('Beto Vlr');
    diaria(a.playerId, '2026-12-01', 900);
    diaria(b.playerId, '2026-12-01', 100); // mesmo dia: vale o da conta do Discord
    diaria(b.playerId, '2026-12-02', 700);
    const code = await pedirLogin(b.token, '111111');
    const login = await call('POST', '/api/auth/discord/login', { token: b.token, body: { code, merge: true } });
    expect(login.json).toMatchObject({ playerId: a.playerId, merged: true });
    expect(resultados(a.playerId)).toEqual([
      { date: '2026-12-01', score: 900 },
      { date: '2026-12-02', score: 700 },
    ]);
    expect(resultados(b.playerId)).toHaveLength(0);
    // A chave antiga do Beto agora abre a conta da Ana, e o apelido dele ficou livre.
    expect((await call('GET', '/api/me', { token: b.token })).json).toMatchObject({ playerId: a.playerId, nickname: 'Ana Clara' });
    expect((await newPlayer('Beto Vlr')).nickname).toBe('Beto Vlr');
  });

  it('conta com Discord próprio não é juntada em outra', async () => {
    const { mergePlayers } = await import('../src/ranked/store');
    const a = await vinculado('Ana Clara', '111111');
    const b = await vinculado('Beto Vlr', '222222');
    expect(await mergePlayers(db.db, b.playerId, a.playerId, 1)).toBe(false);
  });

  it('exige conta; sem configuração responde 503; usuário cancelou não vincula', async () => {
    expect((await call('POST', '/api/auth/discord/start')).status).toBe(401);
    const p = await newPlayer('Ana Clara');
    const start = await call('POST', '/api/auth/discord/start', { token: p.token });
    const state = new URL(start.json.url).searchParams.get('state');
    expect((await call('GET', `/api/auth/discord/callback?error=access_denied&state=${state}`)).location).toMatch(/discord\/cancelado$/);
    env.DISCORD_CLIENT_SECRET = '';
    expect((await call('GET', '/api/ranked/status')).json).toEqual({ open: true }); // o ranked não depende do Discord
    expect((await call('POST', '/api/auth/discord/start', { token: p.token })).status).toBe(503);
  });
});

describe('fila e partida ranked', () => {
  it('a fila exige conta, mas não o Discord', async () => {
    expect((await call('POST', '/api/ranked/queue')).status).toBe(401);
    const p = await newPlayer('Sem Discord');
    const r = await call('POST', '/api/ranked/queue', { token: p.token });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ status: 'waiting', inQueue: 1 });
    const me = await call('GET', '/api/ranked/me', { token: p.token });
    expect(me.json).toMatchObject({ open: true, discord: { linked: false }, hasLogin: false });
    // Com senha, a conta já pode ser recuperada: o aviso some.
    expect((await call('POST', '/api/me/password', { token: p.token, body: { password: 'senha-forte-123' } })).status).toBe(200);
    expect((await call('GET', '/api/ranked/me', { token: p.token })).json.hasLogin).toBe(true);
  });

  it('novato: situação inicial (colocação 0/3, sem liga, sem grupo)', async () => {
    const p = await vinculado('Ana Clara', '111111');
    const me = await call('GET', '/api/ranked/me', { token: p.token });
    expect((await call('GET', '/api/ranked/status')).json).toEqual({ open: true });
    expect(me.json).toMatchObject({ open: true, league: null, placement: { played: 0, total: 3, done: false }, entry: null, group: null, last: null });
    expect(me.json.leagues).toHaveLength(9);
    expect(me.json.week).toMatchObject({ from: '2026-11-30', endsAt: Date.parse('2026-12-07T03:00:00Z') });
  });

  it('dois na fila viram uma sala; a partida larga sozinha, e o resultado mexe no rating (fora do ranking 1x1)', async () => {
    const a = await vinculado('Ana Clara', '111111');
    const b = await vinculado('Beto Vlr', '222222');
    // Ana já tem liga (Ouro); Beto ainda está na colocação: a sala leva o emblema de cada um.
    db.raw.prepare('INSERT INTO ranked_players (player_id, rating, games, league, placed_at, updated_at) VALUES (?, 1000, 0, 3, 1, 1)').run(a.playerId);
    expect((await call('POST', '/api/ranked/queue', { token: a.token })).json).toMatchObject({ status: 'waiting', inQueue: 1 });
    clock += 2000;
    const mb = (await call('POST', '/api/ranked/queue', { token: b.token })).json;
    expect(mb).toMatchObject({ status: 'matched', opponent: 'Ana Clara' });
    clock += 2000;
    const ma = (await call('POST', '/api/ranked/queue', { token: a.token })).json;
    expect(ma).toMatchObject({ status: 'matched', code: mb.code, opponent: 'Beto Vlr' });
    expect(ma.ticket).not.toBe(mb.ticket);

    const room = rooms.room(ma.code);
    const wa = (await room.connect(ma.ticket))!;
    expect(wa.state).toMatchObject({ phase: 'waiting', ranked: true, mode: 'duelo' });
    expect(wa.state.leagues[wa.state.you]).toBe(3);
    expect(wa.state.leagues[1 - wa.state.you]).toBeNull();
    await room.send(wa, { t: 'ready' });
    expect(wa.last('error').error).toMatch(/larga sozinha/);
    const wb = (await room.connect(mb.ticket))!;
    expect(wb.state.phase).toBe('ready'); // os dois conectaram: contagem, sem "pronto"
    clock += COUNTDOWN_MS;
    await room.runAlarm();
    expect(wa.state.phase).toBe('playing');

    // A acerta em cheio, B erra feio, até a vida de B zerar.
    for (let guard = 0; guard < 20 && wa.state.phase === 'playing'; guard++) {
      const g = room.stored!.game as DueloGame;
      const it = g.itens[g.round];
      const l = localDoItem(it);
      const certo = it.oculto ? [l.x, l.y, l.mapa] : [l.x, l.y];
      const longe = [l.x < 0.5 ? 1 : 0, l.y < 0.5 ? 1 : 0, ...(it.oculto ? [l.mapa] : [])];
      clock += 1000;
      await room.send(wa, { t: 'move', m: { t: 'pin', round: g.round, p: certo } });
      await room.send(wb, { t: 'move', m: { t: 'pin', round: g.round, p: longe } });
      clock += REVELA_DUELO_MS;
      await room.runAlarm();
    }
    expect(wa.state).toMatchObject({ phase: 'finished', result: { winner: wa.seat, reason: 'vida' } });
    await room.send(wa, { t: 'rematch' });
    expect(wa.last('error').error).toMatch(/não há revanche/);

    expect(await rankedPlayer(db.db, a.playerId)).toMatchObject({ rating: 1020, games: 1, wins: 1, lastOpponent: b.playerId });
    expect(await rankedPlayer(db.db, b.playerId)).toMatchObject({ rating: 980, games: 1, losses: 1 });
    expect((await recentSeen(db.db, [a.playerId])).length).toBeGreaterThan(0);
    const modos = db.raw.prepare('SELECT DISTINCT mode FROM live_results').all();
    expect(modos).toEqual([{ mode: 'ranked_duelo' }]);
    expect((await call('GET', '/api/leaderboard/1x1')).json.entries).toEqual([]);
    expect((await call('GET', '/api/ranked/me', { token: a.token })).json).toMatchObject({
      placement: { played: 1 },
      record: { games: 1, wins: 1 },
      form: ['win'],
      streak: { current: 1, best: 1 },
      lastMatch: { opponent: 'Beto Vlr', outcome: 'win', points: 25 },
      last: null,
    });
    expect((await call('GET', '/api/ranked/me', { token: b.token })).json).toMatchObject({ form: ['loss'], streak: { current: 0, best: 0 } });

    // Histórico: a partida aparece para os dois, cada um do seu lado, com o resumo das rodadas.
    expect((await call('GET', '/api/ranked/history')).status).toBe(401);
    expect((await call('POST', '/api/me/avatar', { token: b.token, body: { custom: 'av:3:7' } })).status).toBe(200);
    const ha = (await call('GET', '/api/ranked/history', { token: a.token })).json.matches;
    const hb = (await call('GET', '/api/ranked/history', { token: b.token })).json.matches;
    expect(ha).toHaveLength(1);
    expect(ha[0]).toMatchObject({ opponent: 'Beto Vlr', opponentAvatar: 'av:3:7', outcome: 'win', reason: 'vida', life: { opp: 0 } });
    expect(hb[0]).toMatchObject({ opponent: 'Ana Clara', opponentAvatar: null, outcome: 'loss', reason: 'vida', life: { me: 0 } });
    expect(ha[0].rounds.length).toBeGreaterThan(0);
    expect(ha[0].rounds[0]).toMatchObject({ me: 1000, target: 'opp' });
    expect(hb[0].rounds[0]).toMatchObject({ opp: 1000, target: 'me' });
    expect(typeof ha[0].rounds[0].place).toBe('string');
    expect(ha[0].rounds[0].damage).toBe(hb[0].rounds[0].damage);
    // Nada de gabarito nem palpites crus na resposta.
    expect(JSON.stringify(ha)).not.toMatch(/palpites|itens/);
    // A variação do rating só aparece para quem já vê o rating (Ana, no Ouro).
    expect(ha[0].delta).toBe(20);
    expect(hb[0].delta).toBeNull();

    // Rating visível a partir do Ouro, com a curva; na colocação, não.
    expect((await call('GET', '/api/ranked/me', { token: a.token })).json.rating).toEqual({ value: 1020, peak: 1020, series: [1000, 1020] });
    expect((await call('GET', '/api/ranked/me', { token: b.token })).json.rating).toBeNull();

    // Resultados da partida, rodada a rodada: o lugar, os dois palpites, o dano e a vida depois de cada rodada.
    expect((await call('GET', `/api/ranked/match/${ha[0].matchId}`)).status).toBe(401);
    const pa = (await call('GET', `/api/ranked/match/${ha[0].matchId}`, { token: a.token })).json;
    const pb = (await call('GET', `/api/ranked/match/${ha[0].matchId}`, { token: b.token })).json;
    expect(pa).toMatchObject({ opponent: 'Beto Vlr', outcome: 'win', startLife: 6000, life: { opp: 0 } });
    expect(pa.rounds).toHaveLength(ha[0].rounds.length);
    const r0 = pa.rounds[0];
    expect(r0).toMatchObject({ pontos: 1000, dist: 0, target: 'opp' });
    expect(r0.palpite.slice(0, 2)).toEqual([r0.x, r0.y]);
    expect(r0.opp.palpite).not.toBeNull();
    expect(r0.life).toEqual({ me: 6000, opp: 6000 - r0.damage });
    expect(pa.rounds[pa.rounds.length - 1].life.opp).toBe(0);
    expect(pb.rounds[0]).toMatchObject({ target: 'me', life: { me: 6000 - r0.damage, opp: 6000 }, opp: { pontos: 1000 } });
    // Quem não jogou a partida não a vê.
    const c = await newPlayer('Curioso');
    expect((await call('GET', `/api/ranked/match/${ha[0].matchId}`, { token: c.token })).status).toBe(404);
    expect((await call('GET', '/api/ranked/match/nao-existe', { token: a.token })).status).toBe(404);

    // Perfil público: liga, números e as últimas partidas; o rating só de quem já o vê.
    const perfA = await call('GET', '/api/ranked/profile/ana%20clara');
    expect(perfA.json).toMatchObject({ nickname: 'Ana Clara', league: 3, rating: { value: 1020 }, record: { games: 1, wins: 1 }, form: ['win'], matches: [{ opponent: 'Beto Vlr', outcome: 'win' }] });
    const perfB = await call('GET', '/api/ranked/profile/Beto%20Vlr');
    expect(perfB.json).toMatchObject({ league: null, rating: null, placement: { played: 1, done: false }, matches: [{ opponent: 'Ana Clara', outcome: 'loss' }] });

    // Maestria: Ana cravou todos os lugares da partida (1.000 em cada rodada); Beto jogou as mesmas rodadas sem cravar nenhum.
    expect((await call('GET', '/api/ranked/mastery')).status).toBe(401);
    const mtA = (await call('GET', '/api/ranked/mastery', { token: a.token })).json;
    const mtB = (await call('GET', '/api/ranked/mastery', { token: b.token })).json;
    const rodadas = ha[0].rounds.length;
    expect(mtA).toMatchObject({ threshold: 900, rounds: rodadas, mastered: rodadas, seen: rodadas });
    expect(mtB).toMatchObject({ rounds: rodadas, mastered: 0, seen: rodadas });
    expect(mtA.places).toBeGreaterThan(rodadas);
    expect(mtA.maps.filter((m: { rounds: number }) => m.rounds > 0).every((m: { average: number; wins: number; rounds: number }) => m.average === 1000 && m.wins === m.rounds)).toBe(true);
    expect(perfA.json.mastery).toEqual(mtA);
    expect(perfB.json.mastery).toEqual(mtB);
    // Nada de id de foto na resposta (o id diz o lugar).
    expect(JSON.stringify(mtA)).not.toMatch(/lugares|"f:/);
    // O rating escondido (980) não aparece como valor em lugar nenhum (o id da partida é sorteado e pode ter esses dígitos).
    expect(JSON.stringify(perfB.json)).not.toMatch(/[:[,]980[,}\]]/);
    // Replay público: o perfil diz qual é a partida e qualquer um a revê, do lado do dono do perfil.
    expect(perfA.json.matches[0]).toMatchObject({ matchId: ha[0].matchId, rounds: pa.rounds.length, life: { opp: 0 } });
    const pub = await call('GET', `/api/ranked/profile/beto%20vlr/match/${ha[0].matchId}`);
    expect(pub.status).toBe(200);
    expect(pub.json).toMatchObject({ player: 'Beto Vlr', opponent: 'Ana Clara', outcome: 'loss', startLife: 6000 });
    expect(pub.json.rounds).toEqual(pb.rounds);
    expect(JSON.stringify(pub.json)).not.toMatch(/[:[,]980[,}\]]|delta|reported/);
    expect((await call('GET', `/api/ranked/profile/curioso/match/${ha[0].matchId}`)).status).toBe(404);
    expect((await call('GET', '/api/ranked/profile/ana%20clara/match/nao-existe')).status).toBe(404);
    expect((await call('GET', '/api/ranked/profile/ninguem')).status).toBe(404);
  });

  it('perfil traz os pontos das diárias (Geral): hoje, semana e desde sempre, com a posição', async () => {
    const a = await newPlayer('Ana Clara');
    const b = await newPlayer('Beto Vlr');
    const c = await newPlayer('Caio');
    clock = Date.parse('2026-12-03T18:00:00Z'); // outro dia: o ranking em cache (30 s) dos testes anteriores não vale
    const hoje = '2026-12-03';
    const ins = db.raw.prepare("INSERT INTO results (player_id, mode, date, score, data, final, created_at) VALUES (?, ?, ?, ?, '{}', 1, 1)");
    ins.run(a.playerId, 'top5', hoje, 700);
    ins.run(a.playerId, 'jogador_do_dia', hoje, 200);
    ins.run(b.playerId, 'top5', hoje, 950);
    ins.run(a.playerId, 'top5', '2026-12-01', 400);
    const perf = (await call('GET', '/api/ranked/profile/ana%20clara')).json;
    expect(perf.daily.day).toEqual({ score: 900, days: 1, rank: 2, totalPlayers: 2 });
    expect(perf.daily.all).toEqual({ score: 1300, days: 2, rank: 1, totalPlayers: 2 });
    expect((await call('GET', '/api/ranked/profile/caio')).json.daily.all).toEqual({ score: 0, days: 0, rank: null, totalPlayers: 2 });
    void c;
  });

  it('busca de jogadores: pelo começo do apelido, sem caixa nem acento, em ordem e com limite', async () => {
    for (const n of ['Ana Clara', 'Anabel', 'Mariana', 'Ánakin']) await newPlayer(n);
    const busca = async (q: string) => (await call('GET', `/api/ranked/search?q=${encodeURIComponent(q)}`)).json.players as { nickname: string; league: number | null; avatar: string | null }[];
    expect((await busca('ANA')).map((p) => p.nickname)).toEqual(['Anabel', 'Ana Clara', 'Ánakin']);
    expect(await busca('ana c')).toEqual([{ nickname: 'Ana Clara', avatar: null, league: null, division: null }]);
    expect(await busca('zzz')).toEqual([]);
    // Curto demais (ou só pontuação): não procura.
    expect(await busca('a')).toEqual([]);
    expect(await busca('%_')).toEqual([]);
    expect((await call('GET', '/api/ranked/search')).json).toEqual({ players: [] });
    for (let i = 0; i < 10; i++) await newPlayer(`Fila ${i}`);
    expect(await busca('fila')).toHaveLength(8);
  });

  it('depois da virada, /me traz o resultado da semana passada com a posição final no grupo', async () => {
    const a = await newPlayer('Ana Clara');
    const b = await newPlayer('Beto Vlr');
    for (const p of [a, b]) db.raw.prepare('INSERT INTO ranked_players (player_id, rating, games, league, placed_at, updated_at) VALUES (?, 1000, 10, 2, 1, 1)').run(p.playerId);
    const semana = '2026-11-30';
    await ensureEntry(db.db, semana, a.playerId, 2);
    await ensureEntry(db.db, semana, b.playerId, 2);
    db.raw.prepare('UPDATE ranked_entries SET points = 60, games = 5, wins = 3 WHERE player_id = ?').run(a.playerId);
    db.raw.prepare('UPDATE ranked_entries SET points = 20, games = 5, wins = 1 WHERE player_id = ?').run(b.playerId);
    clock = Date.parse('2026-12-07T12:00:00Z'); // segunda seguinte
    await closeRankedWeek(db.db, semana, clock);
    const ma = (await call('GET', '/api/ranked/me', { token: a.token })).json;
    expect(ma.week.from).toBe('2026-12-07');
    // Grupo de 2: uma vaga de subida, de uma divisão (Prata 1 para Prata 2).
    expect(ma).toMatchObject({ league: 2, division: 2, last: { week: semana, league: 2, division: 1, result: 'subiu', newLeague: 2, newDivision: 2, position: 1, size: 2, points: 60 }, lastMatch: null });
    const mb = (await call('GET', '/api/ranked/me', { token: b.token })).json;
    expect(mb.last).toMatchObject({ result: 'ficou', newLeague: 2, newDivision: 1, position: 2, size: 2, points: 20 });
  });

  it('quem não aparece na sala em 30 s perde; se ninguém aparece, ninguém ganha', async () => {
    const a = await vinculado('Ana Clara', '111111');
    const b = await vinculado('Beto Vlr', '222222');
    await call('POST', '/api/ranked/queue', { token: a.token });
    const mb = (await call('POST', '/api/ranked/queue', { token: b.token })).json;
    const room = rooms.room(mb.code);
    const wb = (await room.connect(mb.ticket))!;
    clock += RANKED_JOIN_MS;
    await room.runAlarm();
    expect(wb.state).toMatchObject({ phase: 'finished', result: { winner: wb.seat, reason: 'abandono' } });
    expect((await rankedPlayer(db.db, b.playerId)).wins).toBe(1);
    expect((await rankedPlayer(db.db, a.playerId)).losses).toBe(1);
  });

  it('sair da fila antes de parear tira o jogador dela', async () => {
    const a = await vinculado('Ana Clara', '111111');
    const b = await vinculado('Beto Vlr', '222222');
    await call('POST', '/api/ranked/queue', { token: a.token });
    expect((await call('DELETE', '/api/ranked/queue', { token: a.token })).status).toBe(200);
    expect((await call('POST', '/api/ranked/queue', { token: b.token })).json).toMatchObject({ status: 'waiting', inQueue: 1 });
  });

  it('terceiro não entra numa sala ranked', async () => {
    const a = await vinculado('Ana Clara', '111111');
    const b = await vinculado('Beto Vlr', '222222');
    const c = await newPlayer('Curioso');
    await call('POST', '/api/ranked/queue', { token: a.token });
    const mb = (await call('POST', '/api/ranked/queue', { token: b.token })).json;
    expect((await call('POST', `/api/live/rooms/${mb.code}/join`, { token: c.token })).status).toBe(409);
  });
});

describe('ranking das ligas', () => {
  /** Jogador já colocado na liga, com (ou sem) pontos nesta semana. */
  async function naLiga(nickname: string, league: number, semana?: { points: number; games: number; wins: number }, rating = 1000) {
    const p = await newPlayer(nickname);
    db.raw.prepare('INSERT INTO ranked_players (player_id, rating, games, league, placed_at, updated_at) VALUES (?, ?, 20, ?, 1, 1)').run(p.playerId, rating, league);
    if (semana) {
      const g = db.raw.prepare("INSERT INTO ranked_groups (week, league, size) VALUES ('2026-11-30', ?, 1)").run(league);
      db.raw
        .prepare("INSERT INTO ranked_entries (week, player_id, group_id, league, points, games, wins) VALUES ('2026-11-30', ?, ?, ?, ?, ?, ?)")
        .run(p.playerId, g.lastInsertRowid, league, semana.points, semana.games, semana.wins);
    }
    return p;
  }

  it('o grupo vem com as vagas pelo tamanho dele (grupo pequeno: sobe 1, ninguém cai)', async () => {
    const p = await naLiga('Prata Um', 2, { points: 50, games: 5, wins: 2 });
    const g = (await call('GET', '/api/ranked/me', { token: p.token })).json.group;
    expect(g.slots).toEqual({ up: 1, up2: 0, down: 0 });
    expect(g.rows).toHaveLength(1);
  });

  it('lista só quem está na liga, pelos pontos da semana (sem partida = 0), e conta os jogadores de cada liga', async () => {
    await naLiga('Ouro Parado', 3, undefined, 1300);
    await naLiga('Ouro Forte', 3, { points: 90, games: 4, wins: 4 });
    await naLiga('Ouro Medio', 3, { points: 90, games: 5, wins: 3 });
    await naLiga('Prata Um', 2, { points: 200, games: 8, wins: 8 });
    await naLiga('Radiante Um', 8);
    const r = await call('GET', '/api/ranked/leaderboard?league=3');
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ week: '2026-11-30', league: 3, total: 3, counts: [0, 0, 1, 3, 0, 0, 0, 0, 1] });
    expect(r.json.rows).toEqual([
      { rank: 1, nickname: 'Ouro Forte', avatar: null, division: 1, points: 90, games: 4, wins: 4 },
      { rank: 2, nickname: 'Ouro Medio', avatar: null, division: 1, points: 90, games: 5, wins: 3 },
      { rank: 3, nickname: 'Ouro Parado', avatar: null, division: 1, points: 0, games: 0, wins: 0 },
    ]);
    // O rating não sai na resposta.
    expect(JSON.stringify(r.json)).not.toMatch(/rating|1300/);
    expect((await call('GET', '/api/ranked/leaderboard?league=0')).json).toMatchObject({ total: 0, rows: [] });
  });

  it('ranking global sem ninguém de Ouro para cima: todas as ligas juntas, pela liga, divisão e pontos da semana', async () => {
    await naLiga('Bronze Forte', 1, { points: 300, games: 9, wins: 9 });
    await naLiga('Prata Parado', 2, undefined, 1400);
    await naLiga('Prata Forte', 2, { points: 40, games: 2, wins: 2 });
    const d3 = await naLiga('Prata Tres', 2);
    db.raw.prepare('UPDATE ranked_players SET division = 3 WHERE player_id = ?').run(d3.playerId);
    await newPlayer('Sem Liga');
    const r = await call('GET', '/api/ranked/top');
    expect(r.json.rows).toEqual([]);
    expect(r.json.all).toEqual([
      { rank: 1, nickname: 'Prata Tres', avatar: null, league: 2, division: 3, points: 0, games: 0, wins: 0 },
      { rank: 2, nickname: 'Prata Forte', avatar: null, league: 2, division: 1, points: 40, games: 2, wins: 2 },
      { rank: 3, nickname: 'Prata Parado', avatar: null, league: 2, division: 1, points: 0, games: 0, wins: 0 },
      { rank: 4, nickname: 'Bronze Forte', avatar: null, league: 1, division: 1, points: 300, games: 9, wins: 9 },
    ]);
    // O rating não sai na resposta.
    expect(JSON.stringify(r.json)).not.toMatch(/rating|1400/);
  });

  it('ranking global: só de Ouro para cima, por rating', async () => {
    await naLiga('Ouro Alto', 3, undefined, 1300);
    await naLiga('Platina Baixa', 4, undefined, 1100);
    await naLiga('Prata Forte', 2, undefined, 1500);
    const r = await call('GET', '/api/ranked/top');
    expect(r.status).toBe(200);
    expect(r.json).toEqual({
      visibleFrom: 3,
      rows: [
        { rank: 1, nickname: 'Ouro Alto', avatar: null, league: 3, division: 1, rating: 1300, games: 20, wins: 0 },
        { rank: 2, nickname: 'Platina Baixa', avatar: null, league: 4, division: 1, rating: 1100, games: 20, wins: 0 },
      ],
    });
  });

  it('foto de perfil: vem do Discord, aparece no ranking e no perfil, e o jogador pode esconder', async () => {
    const hash = 'a'.repeat(32);
    const p = await naLiga('Com Foto', 3);
    expect((await vincular(p.token, '333333', undefined, hash)).location).toBe('https://triviavlr.com.br/#/ranked/discord/ok');
    const url = `https://cdn.discordapp.com/avatars/333333/${hash}.png?size=128`;
    expect((await call('GET', '/api/ranked/me', { token: p.token })).json.avatar).toBe(url);
    expect((await call('GET', '/api/ranked/leaderboard?league=3')).json.rows[0]).toMatchObject({ nickname: 'Com Foto', avatar: url });
    expect((await call('GET', '/api/ranked/top')).json.rows[0].avatar).toBe(url);
    expect((await call('GET', '/api/ranked/profile/comfoto')).json.avatar).toBe(url);
    expect((await call('GET', '/api/me/login', { token: p.token })).json.avatar).toEqual({ url, has: true, hidden: false, custom: null, linkPhotos: ['discord'] });

    // Já vinculado: só com `photo` o login recomeça, e a volta troca a foto (avatar inválido = sem foto).
    expect((await vincular(p.token, '333333')).status).toBe(409);
    const novo = 'b'.repeat(32);
    expect((await vincular(p.token, '333333', undefined, novo, true)).location).toBe('https://triviavlr.com.br/#/ranked/discord/ok');
    expect((await call('GET', '/api/ranked/me', { token: p.token })).json.avatar).toBe(url.replace(hash, novo));
    // Atualizar a foto com OUTRO Discord não troca o vínculo nem a foto.
    expect((await vincular(p.token, '444444', undefined, hash, true)).location).toMatch(/em-uso$/);
    expect((await call('GET', '/api/ranked/me', { token: p.token })).json.avatar).toBe(url.replace(hash, novo));

    // Esconder: some para todo mundo; mostrar de novo: volta.
    expect((await call('POST', '/api/me/avatar', { body: { hidden: true } })).status).toBe(401);
    expect((await call('POST', '/api/me/avatar', { token: p.token, body: {} })).status).toBe(400);
    expect((await call('POST', '/api/me/avatar', { token: p.token, body: { hidden: true } })).json.avatar).toEqual({ url: null, has: true, hidden: true, custom: null, source: 'discord', linkPhotos: ['discord'] });
    expect((await call('GET', '/api/ranked/leaderboard?league=3')).json.rows[0].avatar).toBeNull();
    expect((await call('POST', '/api/me/avatar', { token: p.token, body: { hidden: false } })).json.avatar.url).toBe(url.replace(hash, novo));

    // Borda na foto: só uma que a conta já ganhou (Ouro 1 é a posição 13; Radiante, a 28). Ela vai no fim do endereço, para todo mundo.
    const foto = url.replace(hash, novo);
    expect((await call('POST', '/api/me/avatar', { token: p.token, body: { photoBorder: 99 } })).status).toBe(400);
    expect((await call('POST', '/api/me/avatar', { token: p.token, body: { photoBorder: 28 } })).status).toBe(403);
    expect((await call('POST', '/api/me/avatar', { token: p.token, body: { photoBorder: 13 } })).json.avatar).toEqual({ url: `${foto}#borda=13`, has: true, hidden: false, custom: null, photoBorder: 13, source: 'discord', linkPhotos: ['discord'] });
    expect((await call('GET', '/api/ranked/profile/comfoto')).json.avatar).toBe(`${foto}#borda=13`);
    expect((await call('GET', '/api/ranked/leaderboard?league=3')).json.rows[0].avatar).toBe(`${foto}#borda=13`);
    expect((await call('POST', '/api/me/avatar', { token: p.token, body: { photoBorder: 0 } })).json.avatar.url).toBe(foto);

    await vincular(p.token, '333333', undefined, 'javascript:alert(1)', true);
    expect((await call('GET', '/api/ranked/me', { token: p.token })).json.avatar).toBeNull();
  });

  it('liga inválida é recusada', async () => {
    for (const q of ['', '?league=9', '?league=-1', '?league=ouro']) expect((await call('GET', `/api/ranked/leaderboard${q}`)).status).toBe(400);
  });
});
