import { beforeEach, describe, expect, it } from 'vitest';
import type { D1Database } from '@cloudflare/workers-types';
import { camerasAte, historicoCameras, marcarCamera, sincronizarCameras, zerarCacheCameras } from '../src/core/cameras';
import {
  descartadasAte,
  detalhesNoArEm,
  historicoDescartes,
  lerLinhasDetalhes,
  marcarDetalhe,
  publicarDetalhes,
  sincronizarDescartes,
  sincronizarDetalhes,
  zerarCacheDescartes,
  zerarCacheDetalhes,
} from '../src/core/detalhes';
import { gravarSnapshot, lerSnapshot } from '../src/core/snapshot';
import { fecharDiasDeStats, publicStats } from '../src/db';
import { createTestDb } from './d1-sqlite';

/**
 * As leituras do D1 não podem depender do número de instâncias do Worker nem crescer com o
 * histórico: o jogo lê o retrato de 1 linha (map_snapshot) em vez dos logs, e os números públicos
 * usam os dias já fechados (stats_days).
 */

let db: D1Database;
let raw: ReturnType<typeof createTestDb>['raw'];
/** Os SQLs pedidos ao banco desde a última limpeza. */
let sqls: string[] = [];
const lendoLog = (tabela: string) => sqls.filter((s) => new RegExp(`FROM ${tabela} ORDER BY`).test(s)).length;
/** Uma instância nova do Worker: memória zerada. */
const instanciaNova = () => {
  zerarCacheCameras();
  zerarCacheDescartes();
  zerarCacheDetalhes();
  sqls = [];
};

beforeEach(() => {
  const t = createTestDb();
  raw = t.raw;
  db = { ...t.db, prepare: (sql: string) => (sqls.push(sql), t.db.prepare(sql)) } as D1Database;
  instanciaNova();
});

const T0 = Date.parse('2026-12-10T12:00:00Z');

describe('câmeras: retrato de 1 linha', () => {
  it('a primeira instância monta o retrato a partir do log; as seguintes não leem o log', async () => {
    raw.exec(`INSERT INTO map_cameras_log (foto_id, x, y, at) VALUES ('a', 0.1, 0.2, ${T0}), ('b', 0.3, 0.4, ${T0 + 1})`);
    await sincronizarCameras(db, T0 + 10);
    expect(lendoLog('map_cameras_log')).toBe(1);
    expect(camerasAte(historicoCameras(), Infinity).get('b')).toEqual({ x: 0.3, y: 0.4 });

    for (let i = 0; i < 5; i++) {
      instanciaNova();
      await sincronizarCameras(db, T0 + 20 + i);
      expect(lendoLog('map_cameras_log')).toBe(0);
      expect(camerasAte(historicoCameras(), Infinity).size).toBe(2);
    }
  });

  it('marcar entra no retrato sem reler o log, e as outras instâncias veem', async () => {
    await sincronizarCameras(db, T0); // retrato vazio
    sqls = [];
    await marcarCamera(db, 'a', { x: 0.5, y: 0.6 }, T0 + 1);
    await marcarCamera(db, 'a', null, T0 + 2);
    await marcarCamera(db, 'c', { x: 0.7, y: 0.8 }, T0 + 3);
    expect(lendoLog('map_cameras_log')).toBe(0);

    instanciaNova();
    await sincronizarCameras(db, T0 + 10);
    expect(lendoLog('map_cameras_log')).toBe(0);
    expect([...camerasAte(historicoCameras(), Infinity).keys()]).toEqual(['c']); // a foi apagada
    expect(camerasAte(historicoCameras(), T0 + 2).get('a')).toEqual({ x: 0.5, y: 0.6 }); // o histórico continua lá
  });

  it('sem mudança, a lista na memória é a mesma (não refaz as fotos do dia)', async () => {
    await marcarCamera(db, 'a', { x: 0.5, y: 0.6 }, T0);
    await sincronizarCameras(db, T0 + 1);
    const antes = historicoCameras();
    await sincronizarCameras(db, T0 + 2, true);
    expect(historicoCameras()).toBe(antes);
  });

  it('linha gravada por fora (retrato atrasado): relê o log uma vez e conserta o retrato', async () => {
    await marcarCamera(db, 'a', { x: 0.5, y: 0.6 }, T0);
    await sincronizarCameras(db, T0 + 1);
    raw.exec(`INSERT INTO map_cameras_log (foto_id, x, y, at) VALUES ('z', 0.9, 0.9, ${T0 + 5})`);

    instanciaNova();
    await sincronizarCameras(db, T0 + 10);
    expect(lendoLog('map_cameras_log')).toBe(1);
    expect(camerasAte(historicoCameras(), Infinity).has('z')).toBe(true);

    instanciaNova();
    await sincronizarCameras(db, T0 + 20);
    expect(lendoLog('map_cameras_log')).toBe(0);
    expect(camerasAte(historicoCameras(), Infinity).has('z')).toBe(true);
  });

  it('um retrato remontado com log velho não passa por cima de um mais novo', async () => {
    expect(await gravarSnapshot(db, 'cameras', [['a', 0.1, 0.1, T0 + 5]], T0 + 5)).toBe(1);
    expect(await gravarSnapshot(db, 'cameras', [], T0)).toBeNull();
    expect((await lerSnapshot<unknown[]>(db, 'cameras'))?.dados).toHaveLength(1);
  });

  it('sem a tabela do retrato (migração pendente): lê o log, como antes', async () => {
    raw.exec(`INSERT INTO map_cameras_log (foto_id, x, y, at) VALUES ('a', 0.1, 0.2, ${T0})`);
    raw.exec('DROP TABLE map_snapshot');
    await sincronizarCameras(db, T0 + 10);
    expect(camerasAte(historicoCameras(), Infinity).has('a')).toBe(true);
    await marcarCamera(db, 'b', { x: 0.2, y: 0.2 }, T0 + 11); // não quebra
    await sincronizarCameras(db, T0 + 12, true);
    expect(camerasAte(historicoCameras(), Infinity).has('b')).toBe(true);
  });
});

describe('detalhes, descartes e publicações: retrato de 1 linha', () => {
  it('marcar e publicar entram no retrato; instância nova lê tudo sem tocar no log', async () => {
    await sincronizarDetalhes(db, T0); // retrato vazio
    await marcarDetalhe(db, 'f1', 1, { estado: 'ok', fx: 0.1, fy: 0.2, x: 0.3, y: 0.4 }, T0 + 1);
    await marcarDetalhe(db, 'f2', 0, { estado: 'descartada' }, T0 + 2);
    await publicarDetalhes(db, T0 + 3);
    await marcarDetalhe(db, 'f3', 1, { estado: 'ok', fx: 0.5, fy: 0.5, x: 0.5, y: 0.5 }, T0 + 4); // ainda não publicado

    instanciaNova();
    await sincronizarDescartes(db, T0 + 10);
    await sincronizarDetalhes(db, T0 + 10);
    expect(lendoLog('map_details_log')).toBe(0);
    expect(sqls.some((s) => /FROM map_details_log WHERE slot = 0/.test(s))).toBe(false);
    expect([...descartadasAte(historicoDescartes(), Infinity)]).toEqual(['f2']);
    expect([...detalhesNoArEm(T0 + 10).keys()]).toEqual(['f1']); // f3 só depois de publicar
    expect(await lerLinhasDetalhes(db)).toHaveLength(3); // a tela do dono também vem do retrato
    expect(lendoLog('map_details_log')).toBe(0);

    await publicarDetalhes(db, T0 + 20);
    instanciaNova();
    await sincronizarDetalhes(db, T0 + 30);
    expect(lendoLog('map_details_log')).toBe(0);
    expect([...detalhesNoArEm(T0 + 30).keys()].sort()).toEqual(['f1', 'f3']);
    expect([...detalhesNoArEm(T0 + 10).keys()]).toEqual(['f1']); // o que valia antes continua valendo para antes
  });

  it('log gravado por fora: uma releitura conserta o retrato', async () => {
    // (a migração das publicações já deixa uma publicação com a hora de agora: o "por fora" vem depois dela)
    const T = Date.now() + 60_000;
    await sincronizarDetalhes(db, T);
    raw.exec(`INSERT INTO map_details_log (foto_id, slot, estado, at) VALUES ('g', 0, 'descartada', ${T + 5})`);
    instanciaNova();
    await sincronizarDescartes(db, T + 10);
    expect(lendoLog('map_details_log')).toBe(1);
    expect([...descartadasAte(historicoDescartes(), Infinity)]).toEqual(['g']);
    instanciaNova();
    await sincronizarDescartes(db, T + 20);
    expect(lendoLog('map_details_log')).toBe(0);
    expect([...descartadasAte(historicoDescartes(), Infinity)]).toEqual(['g']);
  });
});

describe('números públicos: dias fechados somados uma vez', () => {
  const jogador = (id: string) => raw.exec(`INSERT INTO players (id, nickname, nickname_key, token_hash, created_at) VALUES ('${id}', '${id}', '${id}', 'h-${id}', 0)`);
  const diaria = (id: string, date: string, mode = 'top5') => raw.exec(`INSERT INTO results (player_id, mode, date, score, data, final, created_at) VALUES ('${id}', '${mode}', '${date}', 500, '{}', 1, 0)`);

  it('fecha os dias passados uma vez; depois só lê hoje e a semana', async () => {
    for (const p of ['a', 'b', 'c']) jogador(p);
    diaria('a', '2026-12-01');
    diaria('b', '2026-12-01');
    diaria('c', '2026-12-01');
    diaria('a', '2026-12-03');
    diaria('a', '2026-12-05');
    diaria('b', '2026-12-05', 'trivia_daily');

    const s = await publicStats(db, '2026-12-05', '2026-11-29', '2026-11-06');
    expect(s.dailyMatches).toBe(6);
    expect(s.record).toEqual({ date: '2026-12-01', players: 3 });
    expect(s.activeToday).toBe(2);
    expect(s.daily).toEqual([
      { date: '2026-12-01', n: 3 },
      { date: '2026-12-03', n: 1 },
      { date: '2026-12-05', n: 2 },
    ]);
    // 01 a 04/12 ficaram fechados, com o acumulado.
    const fechados = raw.prepare('SELECT date, matches, cum_matches FROM stats_days ORDER BY date').all();
    expect(fechados.map((r) => [r.date, r.matches, r.cum_matches])).toEqual([
      ['2026-12-01', 3, 3],
      ['2026-12-02', 0, 3],
      ['2026-12-03', 1, 4],
      ['2026-12-04', 0, 4],
    ]);

    // Segundo pedido: nenhuma consulta sem data, nem dos dias já fechados.
    sqls = [];
    const s2 = await publicStats(db, '2026-12-05', '2026-11-29', '2026-11-06');
    expect(s2).toEqual(s);
    expect(sqls.filter((q) => /FROM (results|live_results)/.test(q) && !/date (=|BETWEEN)/.test(q))).toEqual([]);
    expect(sqls.some((q) => /GROUP BY date/.test(q))).toBe(false);

    // Virou o dia: só o dia 05 é fechado, e o total continua certo.
    const ult = await fecharDiasDeStats(db, '2026-12-06');
    expect(ult).toMatchObject({ date: '2026-12-05', matches: 2, cum_matches: 6, rec_date: '2026-12-01', rec_players: 3 });
  });

  it('hoje bate o recorde dos dias fechados', async () => {
    for (const p of ['a', 'b']) jogador(p);
    diaria('a', '2026-12-01');
    diaria('a', '2026-12-05');
    diaria('b', '2026-12-05');
    const s = await publicStats(db, '2026-12-05', '2026-11-29', '2026-11-06');
    expect(s.record).toEqual({ date: '2026-12-05', players: 2 });
  });
});
