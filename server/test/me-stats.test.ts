import { beforeEach, describe, expect, it } from 'vitest';
import { createApp, resetStatsCache } from '../src/app';
import { serverPromptById } from '../src/catalog';
import { loadCalendar } from '../src/core/calendar';
import { triviaDailyIds } from '../src/core/dailies';
import { buildPublicStats, STATS_DAYS } from '../src/core/stats';
import { insertLiveResults } from '../src/db';
import { createTestDb } from './d1-sqlite';

/** Os jogos que entram no ranking pelo /api/play/acerto. */
const NOVOS = { linha_do_tempo: 0, conexoes: 0, trajetoria: 0, maior_ou_menor: 0, flash: 0, agente_do_dia: 0, habilidade_do_dia: 0, arma_do_dia: 0, frase_do_dia: 0, ranking_do_dia: 0 };

/** 15h de Brasília (UTC−3). */
let clock = new Date('2026-12-05T18:00:00Z');
let env: { DB: ReturnType<typeof createTestDb>['db']; EXTRA_ORIGINS: string };
let ipSeq = 0;
const app = createApp({ now: () => clock });
const HOUR = 3_600_000;

beforeEach(() => {
  clock = new Date('2026-12-05T18:00:00Z');
  env = { DB: createTestDb().db, EXTRA_ORIGINS: '' };
  resetStatsCache();
  ownerToken = null;
});

async function call(method: string, path: string, opts: { token?: string; body?: unknown; ip?: string; origin?: string; headers?: Record<string, string> } = {}) {
  const headers: Record<string, string> = { 'CF-Connecting-IP': opts.ip ?? `10.1.0.${++ipSeq % 250}`, ...opts.headers };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.origin) headers.Origin = opts.origin;
  const res = await app.request(path, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) }, env);
  return { status: res.status, json: (await res.json().catch(() => null)) as any, headers: res.headers };
}

async function newPlayer(nickname: string) {
  const r = await call('POST', '/api/players', { body: { nickname }, ip: `172.17.${++ipSeq % 250}.1` });
  expect(r.status).toBe(201);
  return r.json as { playerId: string; token: string; nickname: string };
}

/** O contador só responde ao dono do site (cria a conta dele na 1ª chamada do teste). */
let ownerToken: string | null = null;
async function stats() {
  ownerToken ??= (await newPlayer('OPALATV')).token;
  return call('GET', '/api/stats/public', { token: ownerToken });
}

const rename = (token: string, nickname: unknown, ip?: string) => call('PATCH', '/api/me', { token, body: { nickname }, ip });

/** Usa o calendário do próprio servidor (o sal é criado na 1ª chamada e vale a partir do dia seguinte). */
async function triviaBody(date: string) {
  const base = clock.getTime() - 10 * 60_000;
  const cal = await loadCalendar(env.DB, clock);
  return {
    mode: 'trivia_daily',
    rounds: triviaDailyIds(date, cal).map((promptId, i) => {
      const p = serverPromptById.get(promptId)!;
      const startedAt = base + i * 40_000;
      return { promptId, input: p.answers[0].name, usedHint: false, startedAt, answeredAt: startedAt + 5_000 };
    }),
  };
}

async function duel(matchId: string, a: string, b: string, date: string) {
  await insertLiveResults(env.DB, [
    { matchId, playerId: a, opponentId: b, mode: '1x1_top5', date, outcome: 'win', reason: 'acerto', status: 'ok', score: 0, attempts: 1, timeMs: 1000, data: {}, now: clock.getTime() },
    { matchId, playerId: b, opponentId: a, mode: '1x1_top5', date, outcome: 'loss', reason: 'acerto', status: 'ok', score: 0, attempts: 2, timeMs: 2000, data: {}, now: clock.getTime() },
  ]);
}

describe('PATCH /api/me — trocar apelido', () => {
  it('troca o nome e mantém o mesmo jogador, com pontos e histórico', async () => {
    const p = await newPlayer('Antigo');
    expect((await call('POST', `/api/daily/2026-12-05/submit`, { token: p.token, body: await triviaBody('2026-12-05') })).status).toBe(201);
    const before = await call('GET', '/api/leaderboard?mode=all&period=day');
    expect(before.json.entries[0].nickname).toBe('Antigo');

    const r = await rename(p.token, '  Novo   Nome ');
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ playerId: p.playerId, nickname: 'Novo Nome', nextChangeAt: new Date(clock.getTime() + 24 * HOUR).toISOString() });

    // Mesmo token, mesmo id, nome novo.
    expect((await call('GET', '/api/me', { token: p.token })).json).toEqual({ playerId: p.playerId, nickname: 'Novo Nome' });
    // O ranking já mostra o nome novo (sem esperar o cache), com a mesma pontuação.
    const after = await call('GET', '/api/leaderboard?mode=all&period=day', { token: p.token });
    expect(after.json.entries).toHaveLength(1);
    expect(after.json.entries[0]).toMatchObject({ nickname: 'Novo Nome', score: before.json.entries[0].score, me: true });
    // A diária enviada continua sendo dele.
    expect((await call('POST', `/api/daily/2026-12-05/submit`, { token: p.token, body: await triviaBody('2026-12-05') })).status).toBe(409);
    // O nome antigo fica livre para outra pessoa.
    expect((await newPlayer('Antigo')).nickname).toBe('Antigo');
  });

  it('exige token', async () => {
    expect((await call('PATCH', '/api/me', { body: { nickname: 'Alguem' } })).status).toBe(401);
    expect((await call('PATCH', '/api/me', { token: 'x'.repeat(40), body: { nickname: 'Alguem' } })).status).toBe(401);
  });

  it('mesmas validações da criação: tamanho, caracteres, palavrão, reservado', async () => {
    const p = await newPlayer('Valido');
    for (const nickname of ['ab', 'a'.repeat(21), 'oi<script>', 'caralho123', 'P0rra', 'admin', 42, null]) {
      expect((await rename(p.token, nickname)).status, String(nickname)).toBe(400);
    }
    expect((await rename(p.token, 'Valido')).json.error).toBe('esse já é o seu apelido');
    // Nenhuma tentativa recusada gasta a troca do dia.
    expect((await rename(p.token, 'Outro Nome')).status).toBe(200);
  });

  it('unicidade sem caixa/acento: recusa o apelido de outra pessoa, sem sufixo', async () => {
    await newPlayer('Sacy');
    const p = await newPlayer('Fulano');
    for (const nickname of ['sacy', 'SÁCY', 'Sa-cy']) {
      const r = await rename(p.token, nickname);
      expect(r.status, nickname).toBe(409);
      expect(r.json.error).toMatch(/já está em uso/);
    }
    // Mudar só a caixa/acento do PRÓPRIO apelido vale.
    const r = await rename(p.token, 'FULANO');
    expect(r.status).toBe(200);
    expect(r.json.nickname).toBe('FULANO');
  });

  it('no máximo uma troca a cada 24h', async () => {
    const p = await newPlayer('Primeiro');
    expect((await rename(p.token, 'Segundo')).status).toBe(200);
    clock = new Date(clock.getTime() + 23 * HOUR);
    const blocked = await rename(p.token, 'Terceiro');
    expect(blocked.status).toBe(429);
    expect(blocked.json.nextChangeAt).toBe('2026-12-06T18:00:00.000Z');
    expect((await call('GET', '/api/me', { token: p.token })).json.nickname).toBe('Segundo');
    clock = new Date(clock.getTime() + HOUR);
    expect((await rename(p.token, 'Terceiro')).status).toBe(200);
  });

  it('rate limit por IP: no máximo 10 tentativas por hora', async () => {
    const p = await newPlayer('Testador');
    const codes = [];
    for (let i = 0; i < 11; i++) codes.push((await rename(p.token, 'ab', '8.8.8.8')).status);
    expect(codes.slice(0, 10).every((s) => s === 400)).toBe(true);
    expect(codes[10]).toBe(429);
  });

  it('CORS libera o PATCH para o site', async () => {
    const r = await call('OPTIONS', '/api/me', {
      origin: 'https://triviavlr.com.br',
      headers: { 'Access-Control-Request-Method': 'PATCH', 'Access-Control-Request-Headers': 'authorization,content-type' },
    });
    expect(r.status).toBe(204);
    expect(r.headers.get('Access-Control-Allow-Origin')).toBe('https://triviavlr.com.br');
    expect(r.headers.get('Access-Control-Allow-Methods')).toContain('PATCH');
  });

  it('o nome novo aparece no ranking do 1x1', async () => {
    const a = await newPlayer('Duelista');
    const b = await newPlayer('Rival');
    await duel('m1', a.playerId, b.playerId, '2026-12-05');
    await rename(a.token, 'Campeao');
    const r = await call('GET', '/api/leaderboard/1x1');
    expect(r.json.entries.map((e: any) => e.nickname)).toEqual(['Campeao', 'Rival']);
  });
});

describe('GET /api/stats/public', () => {
  it('banco vazio: zeros, 30 dias e sem recorde', async () => {
    const r = await stats();
    expect(r.status).toBe(200);
    expect(r.headers.get('Cache-Control')).toBe('private, no-store');
    expect(r.json.totals).toEqual({ matches: 0, dailyMatches: 0, duels: 0, players: 1 }); // só o dono
    expect(r.json.activePlayers).toEqual({ today: 0, last7Days: 0 });
    expect(r.json.record).toBeNull();
    expect(r.json.todayByMode).toEqual({ trivia_daily: 0, jogador_do_dia: 0, top5: 0, mapas_daily: 0, ...NOVOS });
    expect(r.json.matchesPerDay).toHaveLength(STATS_DAYS);
    expect(r.json.matchesPerDay[0].date).toBe('2026-11-06');
    expect(r.json.matchesPerDay.at(-1)).toEqual({ date: '2026-12-05', daily: 0, duels: 0, total: 0 });
  });

  it('conta diárias e duelos, jogadores únicos, recorde e diária por modo — sem dados pessoais', async () => {
    const [a, b, c] = [await newPlayer('Ana Stats'), await newPlayer('Beto Stats'), await newPlayer('Caio Stats')];
    // Ontem (03/12 e 04/12 são de antes): A e B jogaram a Trivia de 04/12 dentro do prazo.
    clock = new Date('2026-12-04T18:00:00Z');
    for (const p of [a, b]) expect((await call('POST', '/api/daily/2026-12-04/submit', { token: p.token, body: await triviaBody('2026-12-04') })).status).toBe(201);
    await duel('d0', a.playerId, c.playerId, '2026-12-04');
    // Hoje: A joga a Trivia; um duelo A × B.
    clock = new Date('2026-12-05T18:00:00Z');
    expect((await call('POST', '/api/daily/2026-12-05/submit', { token: a.token, body: await triviaBody('2026-12-05') })).status).toBe(201);
    await duel('d1', a.playerId, b.playerId, '2026-12-05');
    // Um duelo de 10 dias atrás (fora dos 7 dias) com um jogador que não jogou mais nada.
    const d = await newPlayer('Duda Stats');
    await duel('d2', d.playerId, c.playerId, '2026-11-25');

    const r = await stats();
    const s = r.json;
    expect(s.totals).toEqual({ matches: 3 + 3, dailyMatches: 3, duels: 3, players: 5 });
    expect(s.activePlayers).toEqual({ today: 2, last7Days: 3 }); // hoje: A, B · 7 dias: A, B, C
    expect(s.record).toEqual({ date: '2026-12-04', players: 3 }); // 04/12: A, B (Trivia) + C (duelo)
    expect(s.todayByMode).toEqual({ trivia_daily: 1, jogador_do_dia: 0, top5: 0, mapas_daily: 0, ...NOVOS });
    const byDate = Object.fromEntries(s.matchesPerDay.map((p: any) => [p.date, p]));
    expect(byDate['2026-12-04']).toEqual({ date: '2026-12-04', daily: 2, duels: 1, total: 3 });
    expect(byDate['2026-12-05']).toEqual({ date: '2026-12-05', daily: 1, duels: 1, total: 2 });
    expect(byDate['2026-11-25'].duels).toBe(1);

    // Nada de apelido, id ou token na resposta.
    const text = JSON.stringify(s);
    for (const p of [a, b, c, d]) {
      expect(text).not.toContain(p.playerId);
      expect(text).not.toContain(p.nickname);
      expect(text).not.toContain(p.token);
    }
  });

  it('cache de 60 s: números novos só aparecem depois de um minuto', async () => {
    expect((await stats()).json.totals.players).toBe(1); // o dono
    await newPlayer('Novato');
    clock = new Date(clock.getTime() + 30_000);
    expect((await stats()).json.totals.players).toBe(1);
    clock = new Date(clock.getTime() + 31_000);
    expect((await stats()).json.totals.players).toBe(2);
  });

  it('só o dono vê: sem login 401, outro apelido 403', async () => {
    expect((await call('GET', '/api/stats/public')).status).toBe(401);
    const outro = await newPlayer('Curioso');
    expect((await call('GET', '/api/stats/public', { token: outro.token })).status).toBe(403);
    expect((await stats()).status).toBe(200);
  });

  it('buildPublicStats preenche os dias sem partida e ignora modos desconhecidos', () => {
    const s = buildPublicStats(
      {
        dailyMatches: 5,
        duels: 2,
        players: 4,
        activeToday: 1,
        active7d: 2,
        record: { date: '2026-12-01', players: 0 },
        todayByMode: [{ mode: 'top5', n: 3 }, { mode: 'outro', n: 9 }],
        daily: [{ date: '2026-12-05', n: 3 }],
        duelsByDay: [{ date: '2026-12-05', n: 2 }],
      },
      '2026-12-05',
      clock,
    );
    expect(s.totals.matches).toBe(7);
    expect(s.record).toBeNull();
    expect(s.todayByMode).toEqual({ trivia_daily: 0, jogador_do_dia: 0, top5: 3, mapas_daily: 0, ...NOVOS });
    expect(s.matchesPerDay.filter((p) => p.total > 0)).toEqual([{ date: '2026-12-05', daily: 3, duels: 2, total: 5 }]);
    expect(s.matchesPerDay.map((p) => p.date)).toEqual([...new Set(s.matchesPerDay.map((p) => p.date))]);
  });
});
