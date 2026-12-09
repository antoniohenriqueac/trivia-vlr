import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { serverPromptById, serverPrompts } from '../src/catalog';
import { dailyPromptIds, MIN_SAMPLE } from '../src/core/trivia';
import { jogadorDoDia } from '../../src/game/jogador';
import { ordemInicial, top5DoDia } from '../../src/game/top5';
import { top5Rounds } from '../data/top5';
import { LETRAS } from '../src/core/puzzles';
import { players as proPlayers } from '../data/players';
import { createTestDb } from './d1-sqlite';

const DATE = '2026-12-05';
/** 15h de Brasília (UTC−3). */
let clock = new Date('2026-12-05T18:00:00Z');
let env: { DB: ReturnType<typeof createTestDb>['db']; EXTRA_ORIGINS: string };
let ipSeq = 0;
const app = createApp({ now: () => clock });

beforeEach(() => {
  clock = new Date('2026-12-05T18:00:00Z');
  env = { DB: createTestDb().db, EXTRA_ORIGINS: '' };
});

async function call(method: string, path: string, opts: { token?: string; body?: unknown; ip?: string; origin?: string } = {}) {
  const headers: Record<string, string> = { 'CF-Connecting-IP': opts.ip ?? `10.0.0.${++ipSeq % 250}` };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.origin) headers.Origin = opts.origin;
  const res = await app.request(path, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) }, env);
  return { status: res.status, json: (await res.json().catch(() => null)) as any, headers: res.headers };
}

async function newPlayer(nickname: string) {
  const r = await call('POST', '/api/players', { body: { nickname }, ip: `172.16.${++ipSeq % 250}.1` });
  expect(r.status).toBe(201);
  return r.json as { playerId: string; token: string; nickname: string };
}

/**
 * Top 5: o cliente manda as tentativas como LETRAS dos itens na ordem inicial. Aqui convertemos
 * de "colocação real por posição" (ex.: "01234" = ordem certa) para as letras daquela data.
 */
function top5Letters(date: string, codes: string[]): string[] {
  const initial = ordemInicial(top5DoDia(date, top5Rounds).id, date);
  return codes.map((code) => [...code].map((real) => LETRAS[initial.indexOf(Number(real))]).join(''));
}

/** Partida da Trivia: `pick(i)` escolhe o índice da resposta no round i (null = sem acerto). */
function triviaBody(date: string, pick: (round: number) => number | null, hint = false) {
  const base = clock.getTime() - 10 * 60_000;
  return {
    mode: 'trivia_daily',
    rounds: dailyPromptIds(date, serverPrompts).map((promptId, i) => {
      const p = serverPromptById.get(promptId)!;
      const idx = pick(i);
      const startedAt = base + i * 40_000;
      return { promptId, input: idx === null ? null : p.answers[idx].name, usedHint: hint, startedAt, answeredAt: startedAt + 5_000 };
    }),
  };
}

describe('POST /api/players', () => {
  it('cria jogador anônimo e o token autentica', async () => {
    const p = await newPlayer('  Tenz  Fã ');
    expect(p.nickname).toBe('Tenz Fã');
    expect(p.token.length).toBeGreaterThan(30);
    const me = await call('GET', '/api/me', { token: p.token });
    expect(me.json).toEqual({ playerId: p.playerId, nickname: 'Tenz Fã' });
    expect((await call('GET', '/api/me', { token: 'x'.repeat(40) })).status).toBe(401);
  });

  it('recusa apelido inválido ou com palavrão', async () => {
    for (const nickname of ['ab', 'a'.repeat(21), 'oi<script>', 'caralho123', 'P0rra', 'admin', 42]) {
      expect((await call('POST', '/api/players', { body: { nickname } })).status, String(nickname)).toBe(400);
    }
  });

  it('apelido repetido ganha sufixo numérico', async () => {
    const a = await newPlayer('Sacy');
    const b = await newPlayer('SACY');
    expect(a.nickname).toBe('Sacy');
    expect(b.nickname).toMatch(/^SACY \d{4}$/);
  });

  it('rate limit: no máximo 5 apelidos por hora por IP', async () => {
    const codes = [];
    for (let i = 0; i < 6; i++) codes.push((await call('POST', '/api/players', { body: { nickname: `Jogador ${i}` }, ip: '9.9.9.9' })).status);
    expect(codes).toEqual([201, 201, 201, 201, 201, 429]);
  });
});

describe('POST /api/daily/:date/submit — Trivia', () => {
  it('valida no servidor, pontua e aceita só um envio por dia', async () => {
    const p = await newPlayer('Primeiro');
    const r = await call('POST', `/api/daily/${DATE}/submit`, { token: p.token, body: triviaBody(DATE, () => 0) });
    expect(r.status).toBe(201);
    expect(r.json.rounds).toHaveLength(7);
    expect(r.json.rounds.every((x: any) => x.answerId)).toBe(true);
    expect(r.json.rank).toBe(1);
    expect(r.json.usingEstimate).toBe(true);
    expect(r.json.score).toBeGreaterThan(0);

    const again = await call('POST', `/api/daily/${DATE}/submit`, { token: p.token, body: triviaBody(DATE, () => 1) });
    expect(again.status).toBe(409);
    expect(again.json.result.score).toBe(r.json.score);
  });

  it('o servidor ignora texto que não é resposta válida e tempos impossíveis', async () => {
    const p = await newPlayer('Espertinho');
    const body = triviaBody(DATE, () => 0);
    body.rounds[0].input = 'nada a ver xyz';
    body.rounds[1].answeredAt = body.rounds[1].startedAt + 100; // 0,1 s
    body.rounds[6].answeredAt = body.rounds[6].startedAt + 45_000; // depois dos 30 s
    const r = await call('POST', `/api/daily/${DATE}/submit`, { token: p.token, body });
    expect(r.status).toBe(201);
    const zeroed = [0, 1, 6].map((i) => [r.json.rounds[i].answerId, r.json.rounds[i].points]);
    expect(zeroed).toEqual([[null, 0], [null, 0], [null, 0]]);
    expect(r.json.rounds[6].flag).toBe('resposta depois do tempo');
    expect(r.json.rounds[3].points).toBeGreaterThan(0);
    expect(r.json.rounds[1].flag).toBe('resposta rápida demais');
  });

  it('recusa perguntas que não são as da diária, sem token, e datas fora da janela', async () => {
    const p = await newPlayer('Fiscal');
    const wrong = triviaBody(DATE, () => 0);
    wrong.rounds.reverse();
    expect((await call('POST', `/api/daily/${DATE}/submit`, { token: p.token, body: wrong })).status).toBe(422);
    expect((await call('POST', `/api/daily/${DATE}/submit`, { body: triviaBody(DATE, () => 0) })).status).toBe(401);
    expect((await call('POST', '/api/daily/2026-12-06/submit', { token: p.token, body: triviaBody('2026-12-06', () => 0) })).status).toBe(422);
    expect((await call('POST', '/api/daily/2026-12-03/submit', { token: p.token, body: triviaBody('2026-12-03', () => 0) })).status).toBe(422);
    expect((await call('POST', `/api/daily/${DATE}/submit`, { token: p.token, body: { mode: 'ilimitado' } })).status).toBe(400);
  });

  it('aceita ontem só dentro da janela de graça (até 2h de Brasília)', async () => {
    const p = await newPlayer('Madrugada');
    clock = new Date('2026-12-06T04:30:00Z'); // 01h30 BRT do dia 06
    expect((await call('POST', `/api/daily/${DATE}/submit`, { token: p.token, body: triviaBody(DATE, () => 0) })).status).toBe(201);
    const q = await newPlayer('Atrasado');
    clock = new Date('2026-12-06T05:10:00Z'); // 02h10 BRT
    expect((await call('POST', `/api/daily/${DATE}/submit`, { token: q.token, body: triviaBody(DATE, () => 0) })).status).toBe(422);
  });
});

describe('raridade real e estatísticas', () => {
  it('com amostra suficiente, a resposta rara vale mais que a comum', async () => {
    const ids = dailyPromptIds(DATE, serverPrompts);
    const p0 = serverPromptById.get(ids[0])!;
    // Escolhe a resposta que o JSON acha MAIS comum, para mostrar que o dado real manda.
    const common = p0.answers.reduce((best, a, i) => (a.rarity > p0.answers[best].rarity ? i : best), 0);
    const other = common === 0 ? 1 : 0;
    const tokens: string[] = [];
    for (let i = 0; i < MIN_SAMPLE + 5; i++) {
      const pl = await newPlayer(`Massa ${i}`);
      tokens.push(pl.token);
      // Todo mundo responde `other` no round 1, exceto um jogador que responde `common`.
      const r = await call('POST', `/api/daily/${DATE}/submit`, {
        token: pl.token,
        body: triviaBody(DATE, (round) => (round === 0 ? (i === 3 ? common : other) : null)),
      });
      expect(r.status).toBe(201);
    }
    const stats = await call('GET', `/api/daily/${DATE}/stats`, { token: tokens[0] });
    expect(stats.status).toBe(200);
    expect(stats.json.submissions).toBe(MIN_SAMPLE + 5);
    expect(stats.json.usingEstimate).toBe(false);
    const round0 = stats.json.rounds[0];
    const rare = round0.answers.find((a: any) => a.answerId === p0.answers[common].id);
    const popular = round0.answers.find((a: any) => a.answerId === p0.answers[other].id);
    expect(rare.count).toBe(1);
    expect(rare.pct).toBeCloseTo(100 / (MIN_SAMPLE + 5));
    expect(rare.points).toBeGreaterThan(popular.points);
    expect(popular.points).toBe(100); // 96% → piso da zona comum

    // O ranking do dia reflete a raridade real: quem deu a resposta rara lidera.
    const board = await call('GET', `/api/leaderboard?mode=trivia_daily&period=day&date=${DATE}`, { token: tokens[3] });
    expect(board.json.entries[0].me).toBe(true);
    expect(board.json.me.rank).toBe(1);
    expect(board.json.entries[1].rank).toBe(2);
    expect(board.json.entries[2].rank).toBe(2); // empate divide a posição
    expect(board.json.provisional).toBe(true);
  });

  it('estatísticas de hoje só para quem já jogou (sem spoiler); dias fechados são públicos', async () => {
    const p = await newPlayer('Curioso');
    expect((await call('GET', `/api/daily/${DATE}/stats`)).status).toBe(403);
    expect((await call('GET', `/api/daily/${DATE}/stats`, { token: p.token })).status).toBe(403);
    expect((await call('GET', '/api/daily/2026-12-03/stats')).status).toBe(200);
  });

  it('o dia fecha depois da janela de graça e a pontuação vira final', async () => {
    const p = await newPlayer('Fechamento');
    await call('POST', `/api/daily/${DATE}/submit`, { token: p.token, body: triviaBody(DATE, () => 0) });
    clock = new Date('2026-12-07T12:00:00Z');
    const board = await call('GET', `/api/leaderboard?mode=trivia_daily&period=day&date=${DATE}`, { token: p.token });
    expect(board.json.provisional).toBe(false);
    expect(board.json.me.score).toBeGreaterThan(0);
    const me = await call('GET', `/api/daily/${DATE}/me`, { token: p.token });
    expect(me.json.results[0].final).toBe(true);
  });
});

describe('Jogador do dia e Top 5', () => {
  it('Jogador do dia: o servidor confere os palpites e calcula os pontos', async () => {
    const p = await newPlayer('Palpiteiro');
    const secret = jogadorDoDia(DATE, proPlayers).id;
    const others = proPlayers.filter((x) => x.id !== secret).map((x) => x.id);
    const r = await call('POST', `/api/daily/${DATE}/submit`, {
      token: p.token,
      body: { mode: 'jogador_do_dia', guesses: [others[0], others[1], secret] },
    });
    expect(r.status).toBe(201);
    expect(r.json).toMatchObject({ won: true, attempts: 3, score: 800, rank: 1 });

    const q = await newPlayer('Mentiroso');
    // Não terminou (nem acertou nem usou os 8 palpites): recusado.
    expect((await call('POST', `/api/daily/${DATE}/submit`, { token: q.token, body: { mode: 'jogador_do_dia', guesses: [others[0]] } })).status).toBe(422);
    // Palpite depois do acerto: recusado.
    expect(
      (await call('POST', `/api/daily/${DATE}/submit`, { token: q.token, body: { mode: 'jogador_do_dia', guesses: [secret, others[0]] } })).status,
    ).toBe(422);
    // Jogador inexistente: recusado.
    expect((await call('POST', `/api/daily/${DATE}/submit`, { token: q.token, body: { mode: 'jogador_do_dia', guesses: ['nao-existe'] } })).status).toBe(422);
  });

  it('Top 5: vitória e derrota com crédito parcial', async () => {
    const a = await newPlayer('Ordenador');
    const r = await call('POST', `/api/daily/${DATE}/submit`, { token: a.token, body: { mode: 'top5', guesses: top5Letters(DATE, ['10234', '01234']) } });
    expect(r.json).toMatchObject({ won: true, attempts: 2, score: 800 });
    const b = await newPlayer('Bagunçado');
    const s = await call('POST', `/api/daily/${DATE}/submit`, {
      token: b.token,
      body: { mode: 'top5', guesses: top5Letters(DATE, ['10234', '10243', '01243']) },
    });
    expect(s.json).toMatchObject({ won: false, attempts: 3, score: 150 });
    expect((await call('POST', `/api/daily/${DATE}/submit`, { token: b.token, body: { mode: 'top5', guesses: top5Letters(DATE, ['01234']) } })).status).toBe(409);
  });

  it('ranking geral soma os pontos normalizados de todos os jogos', async () => {
    const a = await newPlayer('Completo');
    const b = await newPlayer('Só Top5');
    await call('POST', `/api/daily/${DATE}/submit`, { token: a.token, body: { mode: 'top5', guesses: top5Letters(DATE, ['01234']) } });
    await call('POST', `/api/daily/${DATE}/submit`, { token: a.token, body: triviaBody(DATE, () => null) });
    await call('POST', `/api/daily/${DATE}/submit`, { token: b.token, body: { mode: 'top5', guesses: top5Letters(DATE, ['10234', '01234']) } });
    const secret = jogadorDoDia(DATE, proPlayers).id;
    await call('POST', `/api/daily/${DATE}/submit`, { token: a.token, body: { mode: 'jogador_do_dia', guesses: [secret] } });

    const all = await call('GET', '/api/leaderboard?mode=all&period=day', { token: b.token });
    expect(all.json.entries.map((e: any) => [e.nickname, e.score])).toEqual([
      ['Completo', 2000],
      ['Só Top5', 800],
    ]);
    expect(all.json.me).toMatchObject({ rank: 2, score: 800, me: true });
    const week = await call('GET', '/api/leaderboard?mode=all&period=week');
    expect(week.json.from).toBe('2026-11-30');
    expect(week.json.entries).toHaveLength(2);
    const top5 = await call('GET', '/api/leaderboard?mode=top5&period=all');
    expect(top5.json.entries.map((e: any) => e.score)).toEqual([1000, 800]);
    expect((await call('GET', '/api/leaderboard?mode=livre')).status).toBe(400);
  });
});

describe('CORS', () => {
  it('libera só o domínio do site e localhost', async () => {
    const ok = await call('GET', '/api/health', { origin: 'https://triviavlr.com.br' });
    expect(ok.headers.get('Access-Control-Allow-Origin')).toBe('https://triviavlr.com.br');
    const dev = await call('GET', '/api/health', { origin: 'http://localhost:5173' });
    expect(dev.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:5173');
    const bad = await call('GET', '/api/health', { origin: 'https://evil.example' });
    expect(bad.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });
});
