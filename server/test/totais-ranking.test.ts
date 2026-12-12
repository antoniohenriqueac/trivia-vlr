import { beforeEach, describe, expect, it } from 'vitest';
import type { D1Database } from '@cloudflare/workers-types';
import { duelStandings, fecharTotais, standings, ZERAR_TOTAIS } from '../src/db';
import { mergePlayers } from '../src/ranked/store';
import { createTestDb } from './d1-sqlite';

/**
 * Rankings "desde sempre": os dias fechados ficam somados por jogador (board_totals, duel_totals);
 * a leitura não pode reler o histórico inteiro, e tem que dar o mesmo resultado de antes.
 */

let db: D1Database;
let raw: ReturnType<typeof createTestDb>['raw'];
let sqls: { sql: string; binds: unknown[] }[] = [];

beforeEach(() => {
  const t = createTestDb();
  raw = t.raw;
  db = {
    ...t.db,
    prepare: (sql: string) => {
      const reg = { sql, binds: [] as unknown[] };
      sqls.push(reg);
      const st = t.db.prepare(sql);
      return new Proxy(st, {
        get: (alvo, prop) =>
          prop === 'bind'
            ? (...v: unknown[]) => ((reg.binds = v), (alvo as unknown as { bind: (...a: unknown[]) => unknown }).bind(...v))
            : Reflect.get(alvo, prop),
      });
    },
  } as D1Database;
  sqls = [];
});

const LANC = '2026-12-01';
const meioDia = (date: string) => new Date(`${date}T15:00:00Z`); // 12h em Brasília
const jogador = (id: string, key = id) =>
  raw.exec(`INSERT INTO players (id, nickname, nickname_key, token_hash, created_at) VALUES ('${id}', '${id}', '${key}', 'h-${id}', 0)`);
const diaria = (id: string, date: string, mode: string, score: number) =>
  raw.exec(`INSERT INTO results (player_id, mode, date, score, data, final, created_at) VALUES ('${id}', '${mode}', '${date}', ${score}, '{}', 1, 0)`);
let n = 0;
const duelo = (venc: string, perd: string, date: string, mode = '1x1_duelo') => {
  n++;
  raw.exec(`INSERT INTO live_results (match_id, player_id, opponent_id, mode, date, outcome, reason, status, score, attempts, time_ms, data, created_at) VALUES
    ('m${n}', '${venc}', '${perd}', '${mode}', '${date}', 'win', 'x', 'ok', 1, 1, 1, '{}', 0),
    ('m${n}', '${perd}', '${venc}', '${mode}', '${date}', 'loss', 'x', 'ok', 1, 1, 1, '{}', 0)`);
};
const ordenar = <T extends { playerId: string }>(l: T[]) => [...l].sort((a, b) => a.playerId.localeCompare(b.playerId));
/** Leituras do histórico de diárias/1x1 e o intervalo de datas pedido. */
const leituras = (tabela: string) => sqls.filter((q) => new RegExp(`FROM ${tabela} `).test(q.sql) && /^\s*SELECT/.test(q.sql)).map((q) => q.binds.slice(0, 2));

function cenario() {
  for (const p of ['a', 'b', 'c']) jogador(p);
  diaria('a', '2026-12-01', 'top5', 500);
  diaria('a', '2026-12-01', 'jogador_do_dia', 300); // mesmo dia, outro modo: 1 dia só no Geral
  diaria('b', '2026-12-01', 'top5', 700);
  diaria('a', '2026-12-03', 'top5', 100);
  diaria('c', '2026-12-04', 'mapas_semanal', 900); // fora do Geral
  diaria('b', '2026-12-08', 'top5', 50);
  diaria('a', '2026-12-10', 'top5', 40); // hoje
  duelo('a', 'b', '2026-12-02');
  duelo('a', 'b', '2026-12-05', '1x1_trivia');
  duelo('b', 'c', '2026-12-06', 'ranked_duelo'); // fora do ranking do 1x1
  duelo('b', 'a', '2026-12-10'); // hoje
}

describe('ranking de diárias desde sempre', () => {
  it('dá o mesmo resultado que somar o histórico, e depois só lê os dias em aberto', async () => {
    cenario();
    const agora = meioDia('2026-12-10');
    // De antes: o período que não começa no lançamento não usa os totais (lê o histórico).
    const esperadoGeral = [
      { playerId: 'a', nickname: 'a', score: 940, days: 3 },
      { playerId: 'b', nickname: 'b', score: 750, days: 2 },
    ];
    expect(ordenar(await standings(db, 'all', LANC, '2026-12-10', agora))).toEqual(esperadoGeral);
    expect(ordenar(await standings(db, 'top5', LANC, '2026-12-10', agora))).toEqual([
      { playerId: 'a', nickname: 'a', score: 640, days: 3 },
      { playerId: 'b', nickname: 'b', score: 750, days: 2 },
    ]);
    expect(await standings(db, 'mapas_semanal' as never, LANC, '2026-12-10', agora)).toEqual([{ playerId: 'c', nickname: 'c', score: 900, days: 1 }]);
    expect(raw.prepare("SELECT ate FROM totals_ate WHERE k = 'totais'").get()?.ate).toBe('2026-12-09');

    // Segunda leitura: do histórico, só hoje.
    sqls = [];
    expect(ordenar(await standings(db, 'all', LANC, '2026-12-10', agora))).toEqual(esperadoGeral);
    expect(leituras('results')).toEqual([['2026-12-10', '2026-12-10']]);
  });

  it('o dia vira: soma só o dia que fechou, uma vez, mesmo com duas instâncias ao mesmo tempo', async () => {
    cenario();
    await standings(db, 'all', LANC, '2026-12-10', meioDia('2026-12-10'));
    diaria('b', '2026-12-10', 'top5', 60);
    const amanha = meioDia('2026-12-11');
    const [x, y] = await Promise.all([standings(db, 'all', LANC, '2026-12-11', amanha), standings(db, 'all', LANC, '2026-12-11', amanha)]);
    const esperado = [
      { playerId: 'a', nickname: 'a', score: 940, days: 3 },
      { playerId: 'b', nickname: 'b', score: 810, days: 3 },
    ];
    expect(ordenar(x)).toEqual(esperado);
    expect(ordenar(y)).toEqual(esperado);
    expect(ordenar(await standings(db, 'all', LANC, '2026-12-11', amanha))).toEqual(esperado);
    // Somar de novo com o `ate` antigo não muda nada (a trava é no banco).
    raw.exec(`INSERT INTO board_totals (mode, player_id, score, days)
      SELECT mode, player_id, SUM(score), COUNT(*) FROM results WHERE date BETWEEN '2026-12-10' AND '2026-12-10'
        AND (SELECT ate FROM totals_ate WHERE k = 'totais') = '2026-12-09' GROUP BY mode, player_id
      ON CONFLICT (mode, player_id) DO UPDATE SET score = score + excluded.score, days = days + excluded.days`);
    expect(raw.prepare("SELECT score FROM board_totals WHERE mode = 'top5' AND player_id = 'b'").get()?.score).toBe(810);
  });

  it('de madrugada, ontem ainda aceita envio: só fecha até anteontem', async () => {
    cenario();
    const madrugada = new Date('2026-12-10T04:00:00Z'); // 01h em Brasília
    expect(await fecharTotais(db, madrugada)).toBe('2026-12-08');
    diaria('c', '2026-12-09', 'top5', 30); // envio atrasado de ontem
    const r = await standings(db, 'top5', LANC, '2026-12-10', meioDia('2026-12-10'));
    expect(r.find((e) => e.playerId === 'c')).toMatchObject({ score: 30, days: 1 });
  });

  it('dia da Trivia ainda sem pontuação final é fechado antes de entrar nos totais', async () => {
    jogador('a');
    raw.exec(`INSERT INTO results (player_id, mode, date, score, data, final, created_at) VALUES ('a', 'trivia_daily', '2026-12-02', 123, '{}', 0, 0)`);
    raw.exec("INSERT INTO trivia_answers (player_id, date, prompt_id, answer_id) VALUES ('a', '2026-12-02', 'skins-12', NULL)");
    await standings(db, 'trivia_daily', LANC, '2026-12-10', meioDia('2026-12-10'));
    const linha = raw.prepare("SELECT final, score FROM results WHERE player_id = 'a'").get();
    expect(linha?.final).toBe(1);
    expect(raw.prepare("SELECT score FROM board_totals WHERE mode = 'trivia_daily' AND player_id = 'a'").get()?.score).toBe(linha?.score);
  });

  it('o dono e as datas passadas: dono fora; ranking "até uma data antiga" lê o histórico', async () => {
    cenario();
    raw.exec("UPDATE players SET nickname_key = 'opalatv' WHERE id = 'b'");
    const agora = meioDia('2026-12-10');
    expect((await standings(db, 'all', LANC, '2026-12-10', agora)).map((r) => r.playerId)).toEqual(['a']);
    expect(ordenar(await standings(db, 'top5', LANC, '2026-12-02', agora))).toEqual([{ playerId: 'a', nickname: 'a', score: 500, days: 1 }]);
  });

  it('jogador banido sai do ranking, mesmo com os pontos já nos totais', async () => {
    cenario();
    const agora = meioDia('2026-12-10');
    await standings(db, 'all', LANC, '2026-12-10', agora);
    raw.exec("UPDATE players SET banned_until = 9999999999999 WHERE id = 'b'");
    expect((await standings(db, 'all', LANC, '2026-12-10', agora)).map((r) => r.playerId)).toEqual(['a']);
  });

  it('diárias zeradas pelo dono: os totais são refeitos', async () => {
    cenario();
    const agora = meioDia('2026-12-10');
    await standings(db, 'all', LANC, '2026-12-10', agora);
    await db.batch([db.prepare("DELETE FROM results WHERE player_id = 'b'"), ...ZERAR_TOTAIS.map((q) => db.prepare(q))]);
    expect((await standings(db, 'all', LANC, '2026-12-10', agora)).map((r) => r.playerId)).toEqual(['a']);
    expect((await standings(db, 'all', LANC, '2026-12-10', agora)).map((r) => r.score)).toEqual([940]);
  });

  it('contas juntadas: os totais são refeitos e os pontos passam para a conta que ficou', async () => {
    cenario();
    const agora = meioDia('2026-12-10');
    await standings(db, 'all', LANC, '2026-12-10', agora);
    expect(await mergePlayers(db, 'b', 'c', 1)).toBe(true);
    expect(raw.prepare('SELECT COUNT(*) AS n FROM board_totals').get()?.n).toBe(0);
    expect(ordenar(await standings(db, 'all', LANC, '2026-12-10', agora))).toEqual([
      { playerId: 'a', nickname: 'a', score: 940, days: 3 },
      { playerId: 'c', nickname: 'c', score: 750, days: 2 },
    ]);
  });

  it('sem as tabelas (migração pendente): lê o histórico, como antes', async () => {
    cenario();
    raw.exec('DROP TABLE board_totals; DROP TABLE duel_totals; DROP TABLE totals_ate');
    const agora = meioDia('2026-12-10');
    expect(ordenar(await standings(db, 'all', LANC, '2026-12-10', agora)).map((r) => r.score)).toEqual([940, 750]);
    expect(await duelStandings(db, [], LANC, '2026-12-10', agora)).toHaveLength(2);
  });
});

describe('ranking do 1x1 desde sempre', () => {
  it('dá o mesmo resultado que somar o histórico, e depois só lê os dias em aberto', async () => {
    cenario();
    const agora = meioDia('2026-12-10');
    const bruto = ordenar(await duelStandings(db, [], LANC, '2026-12-10')); // sem `now`: o caminho antigo
    expect(bruto).toEqual([
      { playerId: 'a', nickname: 'a', wins: 2, losses: 1, draws: 0, played: 3 },
      { playerId: 'b', nickname: 'b', wins: 1, losses: 2, draws: 0, played: 3 },
    ]);
    expect(ordenar(await duelStandings(db, [], LANC, '2026-12-10', agora))).toEqual(bruto);
    expect(ordenar(await duelStandings(db, ['1x1_trivia'], LANC, '2026-12-10', agora))).toEqual([
      { playerId: 'a', nickname: 'a', wins: 1, losses: 0, draws: 0, played: 1 },
      { playerId: 'b', nickname: 'b', wins: 0, losses: 1, draws: 0, played: 1 },
    ]);
    sqls = [];
    expect(ordenar(await duelStandings(db, [], LANC, '2026-12-10', agora))).toEqual(bruto);
    expect(leituras('live_results')).toEqual([['2026-12-10', '2026-12-10']]);
  });
});
