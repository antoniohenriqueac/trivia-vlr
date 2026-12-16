import { beforeEach, describe, expect, it } from 'vitest';
import { loadCalendar } from '../src/core/calendar';
import { mmSementeDoDia, mmTemaDoDia, trajetoriaDoDiaServer } from '../src/core/dailies';
import { conexoesScore, flashScore, maiorMenorScore, top5Score, trajetoriaScore } from '../src/core/puzzles';
import { RODADAS_DIARIA, respostaCerta, sequencia } from '../../src/game/maiormenor';
import { trajJogadores } from '../data/trajetoria';
import { createApp } from '../src/app';
import { createTestDb } from './d1-sqlite';

/** Linha do tempo, Conexões, Trajetória, Maior ou menor e Flash no ranking das diárias (pelo /api/play/acerto). */

let clock = Date.parse('2026-12-15T18:00:00Z');
const HOJE = '2026-12-15';
let db: ReturnType<typeof createTestDb>;
let env: any;
let ipSeq = 0;
const app = createApp({ now: () => new Date(clock) });

beforeEach(() => {
  clock = Date.parse('2026-12-15T18:00:00Z');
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
  return r.json as { playerId: string; token: string };
}
const placar = async (mode: string) => (await call('GET', `/api/leaderboard?mode=${mode}&period=day&date=${HOJE}`)).json.entries.map((e: any) => [e.nickname, e.score]);

describe('pontuação dos jogos novos no ranking', () => {
  it('Trajetória: 1.000 no 1º palpite, −150 por palpite, errar vale 0', () => {
    expect([1, 2, 6].map((n) => trajetoriaScore(true, n))).toEqual([1000, 850, 250]);
    expect(trajetoriaScore(false, 6)).toBe(0);
  });
  it('Conexões: 1.000 − 200 por erro; perdendo, 100 por grupo', () => {
    expect([0, 1, 3].map((e) => conexoesScore(true, e, 4))).toEqual([1000, 800, 400]);
    expect(conexoesScore(false, 4, 2)).toBe(200);
  });
  it('Maior ou menor: 100 por acerto', () => {
    expect([0, 3, 10].map(maiorMenorScore)).toEqual([0, 300, 1000]);
  });
  it('Flash: até 200 por carta, −40 por erro; carta errada vale 0', () => {
    expect(flashScore(Array(5).fill({ won: true, erros: 0 }))).toBe(1000);
    expect(flashScore([{ won: true, erros: 4 }, { won: false, erros: 5 }, { won: true, erros: 1 }])).toBe(40 + 0 + 160);
  });
  it('Linha do tempo usa a conta do Top 5', () => {
    expect([1, 2, 3].map((n) => top5Score(true, n, 5))).toEqual([1000, 800, 600]);
  });
});

describe('/api/play/acerto grava no ranking', () => {
  it('Trajetória e Maior ou menor entram no ranking do jogo e no Geral; repetir não duplica', async () => {
    const a = await novo('Ana Clara');
    const b = await novo('Bruno');
    const k = await loadCalendar(env.DB, new Date(clock));
    const secreto = trajetoriaDoDiaServer(HOJE, k);
    const outro = trajJogadores.find((j) => j.id !== secreto.id)!;
    const traj = (token: string, guesses: string[]) => call('POST', '/api/play/acerto', { token, body: { jogo: 'trajetoria', date: HOJE, guesses } });
    expect((await traj(a.token, [secreto.id])).status).toBe(200);
    expect((await traj(b.token, [outro.id, secreto.id])).status).toBe(200);
    // A primeira partida é a que vale.
    expect((await traj(b.token, [secreto.id])).status).toBe(200);
    expect(await placar('trajetoria')).toEqual([['Ana Clara', 1000], ['Bruno', 850]]);

    const tema = mmTemaDoDia(HOJE, k);
    const seq = sequencia(tema, mmSementeDoDia(HOJE, k), RODADAS_DIARIA + 1);
    const certos = Array.from({ length: seq.length - 1 }, (_, i) => respostaCerta(seq, i));
    const errado = certos[3] === 'maior' ? 'menor' : 'maior';
    const mm = await call('POST', '/api/play/acerto', { token: b.token, body: { jogo: 'maiormenor', date: HOJE, palpites: [...certos.slice(0, 3), errado] } });
    expect(mm.status).toBe(200);
    expect(await placar('maior_ou_menor')).toEqual([['Bruno', 300]]);
    expect(await placar('all')).toEqual([['Bruno', 1150], ['Ana Clara', 1000]]);

    // O passe lê a partida de acertos_diarios, não de results: não conta em dobro.
    expect(db.raw.prepare("SELECT COUNT(*) AS n FROM results WHERE player_id = ? AND mode = 'trajetoria'").get(b.playerId)).toEqual({ n: 1 });
    expect(db.raw.prepare('SELECT COUNT(*) AS n FROM acertos_diarios WHERE player_id = ?').get(b.playerId)).toEqual({ n: 2 });
  });

  it('o envio de diárias recusa os jogos que entram pelo acerto', async () => {
    const a = await novo('Ana Clara');
    for (const mode of ['conexoes', 'trajetoria', 'flash', 'linha_do_tempo', 'maior_ou_menor'])
      expect((await call('POST', `/api/daily/${HOJE}/submit`, { token: a.token, body: { mode } })).status, mode).toBe(400);
  });
});
