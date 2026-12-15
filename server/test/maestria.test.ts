import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PONTOS_CRAVADO } from '../../src/game/maestria';
import { zerarCacheDetalhes, type Linha } from '../src/core/detalhes';
import { dadosMapas } from '../src/core/mapas';
import { insertPlayer } from '../src/db';
import type { DueloItem } from '../src/live/modes/duelo';
import { lerMaestria, maestriaJson, rodadasDeMaestria, stmtsMaestria } from '../src/ranked/maestria';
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
      { mapa, foto: f1.id, pontos: [950, 300], jogou: [true, true], vencedor: 0 },
      { mapa: outra.mapa, foto: outra.id, pontos: [100, 100], jogou: [true, true], vencedor: null },
    ]);
    expect(rodadasDeMaestria(null)).toEqual([]);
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
  const linha = (foto_id: string): Linha => ({ foto_id, slot: 1, estado: 'ok', fx: 0.5, fy: 0.5, x: 0.25, y: 0.75, at: T - 5 * 86_400_000 });

  it('conta os lugares do sorteio de hoje: vistos, cravados (900+) e a média', () => {
    // O competitivo sorteia só fotos com detalhe: f3 fica de fora dos lugares.
    const comDetalhe = dadosMapas.fotos.filter((f) => f.id !== f3.id);
    zerarCacheDetalhes(comDetalhe.map((f) => linha(f.id)));
    const j = maestriaJson([{ mapa, rounds: 4, points: 2540, wins: 3, lugares: JSON.stringify({ [f1.id]: PONTOS_CRAVADO, [f2.id]: PONTOS_CRAVADO - 1, [f3.id]: 1000, sumiu: 1000 }) }], T);
    const m = j.maps.find((x) => x.id === mapa)!;
    expect(m).toMatchObject({ places: comDetalhe.filter((f) => f.mapa === mapa).length, seen: 2, mastered: 1, rounds: 4, average: 635, wins: 3 });
    expect(j.maps).toHaveLength(dadosMapas.mapas.length);
    expect(j.maps.find((x) => x.id === outra.mapa)).toMatchObject({ seen: 0, mastered: 0, rounds: 0, average: null });
    expect(j).toMatchObject({ threshold: PONTOS_CRAVADO, places: comDetalhe.length, seen: 2, mastered: 1, rounds: 4 });
  });

  it('linha estragada não derruba a resposta', () => {
    const j = maestriaJson([{ mapa, rounds: 2, points: 100, wins: 0, lugares: '{' }], T);
    expect(j.maps.find((x) => x.id === mapa)).toMatchObject({ seen: 0, mastered: 0, rounds: 2, average: 50 });
  });
});
