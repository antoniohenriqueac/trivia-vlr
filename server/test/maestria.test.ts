import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PONTOS_CRAVADO } from '../../src/game/maestria';
import { zerarCacheDetalhes } from '../src/core/detalhes';
import { dadosMapas } from '../src/core/mapas';
import { insertPlayer } from '../src/db';
import type { DueloItem } from '../src/live/modes/duelo';
import { chaveDoLugar, lerMaestria, maestriaJson, rodadasDeMaestria, stmtsMaestria } from '../src/ranked/maestria';
import { applyRankedMatch } from '../src/ranked/store';
import { createTestDb } from './d1-sqlite';

/** Maestria por mapa: lugares cravados nas partidas da fila, gravados junto com a partida. */

const T = Date.parse('2026-12-02T15:00:00Z');
let t: ReturnType<typeof createTestDb>;
beforeEach(() => {
  t = createTestDb();
});
afterEach(() => zerarCacheDetalhes());

const jogador = async (id: string) => {
  await insertPlayer(t.db, { id, nickname: id, key: id, tokenHash: `h-${id}`, now: T });
  return id;
};
const mapa = dadosMapas.mapas[0].id;
const [f1, f2, f3] = dadosMapas.fotos.filter((f) => f.mapa === mapa);
const outra = dadosMapas.fotos.find((f) => f.mapa !== mapa)!;
const item = (id: string): DueloItem => ({ id, tipo: 'foto', zoom: 1, oculto: false });
/** Resumo de partida: cada rodada com os pontos dos dois e quem levou o dano. */
const resumo = (rodadas: { id: string; pontos: [number, number]; palpites?: unknown[] }[]) => ({
  itens: rodadas.map((r) => item(r.id)),
  rodadas: rodadas.map((r) => ({
    palpites: r.palpites ?? [[0.5, 0.5], [0.5, 0.5]],
    pontos: r.pontos,
    alvo: r.pontos[0] === r.pontos[1] ? null : r.pontos[0] > r.pontos[1] ? 1 : 0,
  })),
});

describe('rodadas da partida para a maestria', () => {
  it('lê o mapa, a foto, os pontos e quem venceu; callout e item sem rodada ficam de fora', () => {
    const r = resumo([
      { id: f1.id, pontos: [950, 300] },
      { id: outra.id, pontos: [100, 100] },
    ]);
    const comCallout = { itens: [...r.itens, { id: dadosMapas.callouts[0].id, tipo: 'nome', zoom: 1, oculto: false }, item(f2.id)], rodadas: [...r.rodadas, { palpites: [null, null], pontos: [0, 0], alvo: null }] };
    expect(rodadasDeMaestria(comCallout)).toEqual([
      { mapa, lugar: f1.id, pontos: [950, 300], jogou: [true, true], vencedor: 0 },
      { mapa: outra.mapa, lugar: outra.id, pontos: [100, 100], jogou: [true, true], vencedor: null },
    ]);
    expect(rodadasDeMaestria(null)).toEqual([]);
  });

  it('cada detalhe da foto é um lugar: detalhes diferentes não se misturam', async () => {
    const a = await jogador('a');
    const d1 = { fx: 0.2, fy: 0.3, x: 0.5, y: 0.5 };
    const d2 = { fx: 0.8, fy: 0.6004, x: 0.4, y: 0.4 };
    expect(chaveDoLugar({ id: f1.id, det: d1 })).toBe(`${f1.id}:200:300`);
    expect(chaveDoLugar({ id: f1.id, det: d2 })).toBe(`${f1.id}:800:600`);
    expect(chaveDoLugar({ id: f1.id })).toBe(f1.id);
    const r = resumo([
      { id: f1.id, pontos: [1000, 0] },
      { id: f1.id, pontos: [400, 0] },
      { id: f1.id, pontos: [1000, 0] },
    ]);
    r.itens[0].det = d1;
    r.itens[1].det = d2;
    r.itens[2].det = d1;
    await t.db.batch(stmtsMaestria(t.db, a, 0, rodadasDeMaestria(r), T));
    const l = (await lerMaestria(t.db, a))[0];
    expect(JSON.parse(l.lugares)).toEqual({ [`${f1.id}:200:300`]: 1000, [`${f1.id}:800:600`]: 400 });
    expect(maestriaJson([l]).maps.find((x) => x.id === mapa)).toMatchObject({ mastered: 1, rounds: 3 });
  });

  it('rodada sem palpite não conta para quem não palpitou', async () => {
    const a = await jogador('a');
    const rodadas = rodadasDeMaestria(resumo([{ id: f1.id, pontos: [800, 0], palpites: [[0.1, 0.1], null] }]));
    expect(rodadas[0].jogou).toEqual([true, false]);
    expect(stmtsMaestria(t.db, a, 1, rodadas, T)).toHaveLength(0);
    expect(stmtsMaestria(t.db, a, 0, rodadas, T)).toHaveLength(1);
  });
});

describe('maestria gravada com a partida', () => {
  it('soma rodadas, pontos e vitórias por mapa e guarda a melhor pontuação de cada lugar', async () => {
    const [a, b] = [await jogador('a'), await jogador('b')];
    const m1 = rodadasDeMaestria(resumo([
      { id: f1.id, pontos: [950, 300] },
      { id: f2.id, pontos: [400, 700] },
      { id: outra.id, pontos: [1000, 1000] },
    ]));
    expect(await applyRankedMatch(t.db, { matchId: 'x1', players: [a, b], winner: 0, items: [], maestria: m1, now: T })).toMatchObject({ applied: true });
    // A mesma partida de novo não conta duas vezes.
    expect(await applyRankedMatch(t.db, { matchId: 'x1', players: [a, b], winner: 0, items: [], maestria: m1, now: T })).toMatchObject({ applied: false });
    // Outra partida: o lugar f1 piora (fica o melhor) e o f2 melhora.
    const m2 = rodadasDeMaestria(resumo([
      { id: f1.id, pontos: [200, 100] },
      { id: f2.id, pontos: [990, 0] },
    ]));
    await applyRankedMatch(t.db, { matchId: 'x2', players: [a, b], winner: 0, items: [], maestria: m2, now: T + 1000 });

    const la = (await lerMaestria(t.db, a)).find((l) => l.mapa === mapa)!;
    expect(la).toMatchObject({ rounds: 4, points: 950 + 400 + 200 + 990, wins: 3 });
    expect(JSON.parse(la.lugares)).toEqual({ [f1.id]: 950, [f2.id]: 990 });
    const lb = (await lerMaestria(t.db, b)).find((l) => l.mapa === mapa)!;
    expect(lb).toMatchObject({ rounds: 4, points: 300 + 700 + 100 + 0, wins: 1 });
    expect(JSON.parse(lb.lugares)).toEqual({ [f1.id]: 300, [f2.id]: 700 });
    expect((await lerMaestria(t.db, a)).find((l) => l.mapa === outra.mapa)).toMatchObject({ rounds: 1, points: 1000, wins: 0 });
  });

  it('sem a tabela (migração pendente) a partida é gravada do mesmo jeito', async () => {
    const [a, b] = [await jogador('a'), await jogador('b')];
    t.raw.exec('DROP TABLE map_mastery');
    const m = rodadasDeMaestria(resumo([{ id: f1.id, pontos: [950, 300] }]));
    expect(await applyRankedMatch(t.db, { matchId: 'x1', players: [a, b], winner: 0, items: [], maestria: m, now: T })).toMatchObject({ applied: true });
    expect(await applyRankedMatch(t.db, { matchId: 'x1', players: [a, b], winner: 0, items: [], maestria: m, now: T })).toMatchObject({ applied: false });
    expect(await lerMaestria(t.db, a)).toEqual([]);
  });
});

describe('maestria como o site mostra', () => {
  it('conta só os lugares cravados em cheio, sem dizer quantos lugares existem', () => {
    const j = maestriaJson([{ mapa, rounds: 4, points: 2540, wins: 3, lugares: JSON.stringify({ [`${f1.id}:200:300`]: PONTOS_CRAVADO, [`${f1.id}:800:600`]: PONTOS_CRAVADO, [f2.id]: PONTOS_CRAVADO - 1, [f3.id]: 0 }) }]);
    const m = j.maps.find((x) => x.id === mapa)!;
    expect(m).toEqual({ id: mapa, name: dadosMapas.mapas[0].nome, mastered: 2, rounds: 4, average: 635, wins: 3 });
    expect(j.maps).toHaveLength(dadosMapas.mapas.length);
    expect(j.maps.find((x) => x.id === outra.mapa)).toMatchObject({ mastered: 0, rounds: 0, average: null });
    expect(j).toMatchObject({ threshold: 1000, mastered: 2, rounds: 4 });
    expect(Object.keys(j).sort()).toEqual(['maps', 'mastered', 'rounds', 'threshold']);
  });

  it('linha estragada não derruba a resposta', () => {
    const j = maestriaJson([{ mapa, rounds: 2, points: 100, wins: 0, lugares: '{' }]);
    expect(j.maps.find((x) => x.id === mapa)).toMatchObject({ mastered: 0, rounds: 2, average: 50 });
  });
});
