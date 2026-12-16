import { describe, expect, it } from 'vitest';
import { formaRecente, sequencias, serieRating, taxaVitoria } from '../src/core/ranked-stats';
import {
  LIGA_MAX,
  MIN_PARTIDAS_MEDALHA,
  medalhas,
  fimDaSemana,
  pontosDaPartida,
  semanaAnterior,
  semanaDe,
  DEGRAU_MAX,
  degrau,
  doDegrau,
  ordenarGrupo,
  type EntradaGrupo,
} from '../src/core/leagues';
import { K_COLOCACAO, K_NORMAL, MARGEM_QUEDA, PISOS, degrauDepois, degrauDoRating, deltaRating, esperado } from '../src/core/rating';
import { ligaDoDegrau, proximoDegrau } from '../../src/game/elo';
import { JANELA_INICIAL, QUEUE_STALE_MS, QueueHost, REPETE_APOS_MS, beat, janela, pair, prune, type Queue, type QueuePlayer } from '../src/ranked/queue';

const p = (id: string, rating = 1000, lastOpponent: string | null = null): QueuePlayer => ({ playerId: id, nickname: id.toUpperCase(), rating, lastOpponent });

describe('rating (Elo)', () => {
  it('ratings iguais: vitória vale metade do K; soma zero com o mesmo K', () => {
    expect(esperado(1000, 1000)).toBe(0.5);
    expect(deltaRating(1000, 0, 1000, 1)).toBe(K_COLOCACAO / 2);
    expect(deltaRating(1000, 20, 1000, 1)).toBe(K_NORMAL / 2);
    expect(deltaRating(1000, 20, 1000, 0)).toBe(-K_NORMAL / 2);
    expect(deltaRating(1000, 20, 1000, 0.5)).toBe(0);
  });
  it('ganhar do mais forte vale mais; perder do mais fraco custa mais', () => {
    expect(deltaRating(1000, 20, 1300, 1)).toBeGreaterThan(deltaRating(1000, 20, 1000, 1));
    expect(deltaRating(1300, 20, 1000, 0)).toBeLessThan(deltaRating(1000, 20, 1000, 0));
  });
  it('faixas: cada degrau tem um piso de rating, em ordem crescente, de Ferro I a Radiante', () => {
    expect(PISOS).toHaveLength(DEGRAU_MAX + 1);
    expect(PISOS.every((p, i) => i === 0 || p > PISOS[i - 1])).toBe(true);
    // 1000 (o rating de quem começa) é o piso do Prata I.
    expect([0, 849, 850, 999, 1000, 1029, 1030, 1091, 1629, 1630, 3000].map(degrauDoRating)).toEqual([0, 0, 1, 5, 6, 6, 7, 9, 23, 24, 24]);
    expect(doDegrau(degrauDoRating(1091))).toEqual({ league: 3, division: 1 });
    expect(ligaDoDegrau(24)).toEqual(doDegrau(24));
    expect(ligaDoDegrau(10)).toEqual(doDegrau(10));
  });
  it('sobe ao alcançar o piso de cima; só cai passando da margem abaixo do piso', () => {
    expect(degrauDepois(6, 1030)).toBe(7);
    expect(degrauDepois(6, 1095)).toBe(9); // pode pular mais de um degrau
    expect(degrauDepois(7, 1029)).toBe(7);
    expect(degrauDepois(7, 1030 - MARGEM_QUEDA)).toBe(7);
    expect(degrauDepois(7, 1030 - MARGEM_QUEDA - 1)).toBe(6);
    expect(degrauDepois(0, 100)).toBe(0);
    expect(degrauDepois(24, 5000)).toBe(24);
  });
  it('quanto falta para o degrau de cima', () => {
    expect(proximoDegrau(9, 1105)).toEqual({ degrau: 10, piso: 1120, falta: 15, progresso: 0.5 });
    expect(proximoDegrau(9, 1080)).toMatchObject({ falta: 40, progresso: 0 }); // segurou o degrau dentro da margem
    expect(proximoDegrau(24, 1700)).toBeNull();
    expect(proximoDegrau(0, 835)).toMatchObject({ piso: 850, falta: 15, progresso: 0.5 });
  });
});

describe('semana e pontos', () => {
  it('a semana começa na segunda 00h00 de Brasília', () => {
    expect(semanaDe(new Date('2026-12-07T02:59:00Z'))).toBe('2026-11-30'); // domingo 23h59 BRT
    expect(semanaDe(new Date('2026-12-07T03:00:00Z'))).toBe('2026-12-07'); // segunda 00h00 BRT
    expect(fimDaSemana('2026-11-30')).toBe(Date.parse('2026-12-07T03:00:00Z'));
    expect(semanaAnterior('2026-12-07')).toBe('2026-11-30');
  });
  it('vitória +25 (+5 por liga acima), derrota −10, empate 0', () => {
    expect(pontosDaPartida('win', 2, 2)).toBe(25);
    expect(pontosDaPartida('win', 2, 4)).toBe(35);
    expect(pontosDaPartida('win', 4, 2)).toBe(25);
    expect(pontosDaPartida('win', 2, null)).toBe(25);
    expect(pontosDaPartida('loss', 2, 8)).toBe(-10);
    expect(pontosDaPartida('draw', 2, 2)).toBe(0);
  });
});

describe('grupo da semana: medalhas', () => {
  const grupo = (n: number, games = 6): EntradaGrupo[] =>
    Array.from({ length: n }, (_, i) => ({ playerId: `p${String(i).padStart(2, '0')}`, points: (n - i) * 10, games, wins: n - i, rating: 1000 }));

  it('escada: Ferro 1 é o degrau 0, cada liga tem 3 divisões e o Radiante é um degrau só', () => {
    expect([degrau(0, 1), degrau(0, 3), degrau(3, 2), degrau(7, 3), degrau(LIGA_MAX, 1), degrau(LIGA_MAX, 3)]).toEqual([0, 2, 10, 23, 24, 24]);
    expect(DEGRAU_MAX).toBe(24);
    expect([0, 2, 3, 10, 23, 24, 99, -5].map(doDegrau)).toEqual([
      { league: 0, division: 1 },
      { league: 0, division: 3 },
      { league: 1, division: 1 },
      { league: 3, division: 2 },
      { league: 7, division: 3 },
      { league: LIGA_MAX, division: 1 },
      { league: LIGA_MAX, division: 1 },
      { league: 0, division: 1 },
    ]);
  });
  it('os três primeiros levam ouro, prata e bronze', () => {
    expect(medalhas(ordenarGrupo(grupo(20))).slice(0, 5)).toEqual(['ouro', 'prata', 'bronze', null, null]);
    expect(medalhas(ordenarGrupo(grupo(2)))).toEqual(['ouro', 'prata']);
  });
  it('sem pontos ou sem o mínimo de partidas não há medalha, e ela não passa para o seguinte', () => {
    const g = grupo(5);
    g[1].games = MIN_PARTIDAS_MEDALHA - 1;
    expect(medalhas(g)).toEqual(['ouro', null, 'bronze', null, null]);
    const zerado = grupo(3).map((e) => ({ ...e, points: 0 }));
    expect(medalhas(zerado)).toEqual([null, null, null]);
  });
  it('desempate: pontos, vitórias, rating', () => {
    const o = ordenarGrupo([
      { playerId: 'a', points: 50, games: 5, wins: 2, rating: 1000 },
      { playerId: 'b', points: 50, games: 5, wins: 3, rating: 900 },
      { playerId: 'c', points: 50, games: 5, wins: 3, rating: 1100 },
    ]);
    expect(o.map((x) => x.playerId)).toEqual(['c', 'b', 'a']);
  });
});

describe('fila', () => {
  it('a janela de rating abre com a espera', () => {
    expect(janela(0)).toBe(JANELA_INICIAL);
    expect(janela(4999)).toBe(100);
    expect(janela(5000)).toBe(150);
    expect(janela(60_000)).toBe(700);
  });
  it('pareia o rating mais próximo; quem está longe espera a janela abrir', () => {
    const q: Queue = new Map();
    beat(q, p('a', 1000), 0);
    beat(q, p('b', 1400), 0);
    beat(q, p('c', 1050), 0);
    expect(pair(q, 0).map((x) => x.map((e) => e.playerId))).toEqual([['a', 'c']]);
    q.delete('c');
    expect(pair(q, 0)).toEqual([]);
    expect(pair(q, 30_000).map((x) => x.map((e) => e.playerId))).toEqual([['a', 'b']]);
  });
  it('evita repetir o adversário da última partida, até os dois esperarem bastante', () => {
    const q: Queue = new Map();
    beat(q, p('a', 1000, 'b'), 0);
    beat(q, p('b', 1000), 0);
    expect(pair(q, 1000)).toEqual([]);
    expect(pair(q, REPETE_APOS_MS)).toHaveLength(1);
  });
  it('quem para de bater sai da fila', () => {
    const q: Queue = new Map();
    beat(q, p('a'), 0);
    prune(q, QUEUE_STALE_MS - 1);
    expect(q.size).toBe(1);
    prune(q, QUEUE_STALE_MS);
    expect(q.size).toBe(0);
  });
  it('QueueHost: os dois recebem a mesma sala, cada um com o seu ingresso; sair depois não desfaz', async () => {
    let now = 0;
    let salas = 0;
    const host = new QueueHost({ now: () => now, createRoom: async () => ({ code: `SALA${++salas}`, tickets: ['ta', 'tb'] }) });
    expect(await host.beat(p('a'))).toMatchObject({ status: 'waiting', inQueue: 1 });
    now = 2000;
    expect(await host.beat(p('b'))).toEqual({ status: 'matched', code: 'SALA1', ticket: 'tb', opponent: 'A' });
    now = 4000;
    expect(await host.beat(p('a'))).toEqual({ status: 'matched', code: 'SALA1', ticket: 'ta', opponent: 'B' });
    host.leave('a');
    expect(await host.beat(p('a'))).toMatchObject({ status: 'matched', code: 'SALA1' });
    expect(salas).toBe(1);
    // Passado o prazo, entra na fila de novo do zero.
    now = 40_000;
    expect(await host.beat(p('a'))).toMatchObject({ status: 'waiting', waitedMs: 0 });
  });
  it('duas batidas ao mesmo tempo, com a sala demorando para criar: uma sala só para o par', async () => {
    let salas = 0;
    const host = new QueueHost({
      now: () => 0,
      createRoom: async () => {
        const code = `SALA${++salas}`;
        await new Promise((r) => setTimeout(r, 20));
        return { code, tickets: ['ta', 'tb'] };
      },
    });
    await host.beat(p('a'));
    const [rb, ra] = await Promise.all([host.beat(p('b')), host.beat(p('a'))]);
    expect(salas).toBe(1);
    expect(rb).toMatchObject({ status: 'matched', code: 'SALA1' });
    expect(ra).toMatchObject({ status: 'matched', code: 'SALA1' });
  });
  it('se criar a sala falhar, os dois continuam na fila', async () => {
    let ok = false;
    const host = new QueueHost({ now: () => 0, createRoom: async () => (ok ? { code: 'X', tickets: ['1', '2'] } : null) });
    await host.beat(p('a'));
    expect(await host.beat(p('b'))).toMatchObject({ status: 'waiting' });
    ok = true;
    expect(await host.beat(p('a'))).toMatchObject({ status: 'matched' });
  });
});

describe('números do jogador', () => {
  it('sequência atual e melhor sequência: derrota e empate quebram', () => {
    expect(sequencias([])).toEqual({ current: 0, best: 0 });
    expect(sequencias(['win', 'win', 'loss', 'win'])).toEqual({ current: 1, best: 2 });
    expect(sequencias(['win', 'win', 'win', 'draw'])).toEqual({ current: 0, best: 3 });
  });
  it('forma recente: os últimos 10, do mais antigo para o mais novo', () => {
    const r = Array.from({ length: 12 }, (_, i) => (i % 2 ? 'win' : 'loss') as 'win' | 'loss');
    expect(formaRecente(r)).toHaveLength(10);
    expect(formaRecente(r).at(-1)).toBe('win');
    expect(formaRecente(['win'])).toEqual(['win']);
  });
  it('curva do rating: os últimos 15 pontos (mais o de partida) e o pico de sempre', () => {
    expect(serieRating([], 1000)).toEqual({ series: [1000], peak: 1000 });
    expect(serieRating([20, -10, 5], 1000)).toEqual({ series: [1000, 1020, 1010, 1015], peak: 1020 });
    const longa = serieRating([200, ...Array.from({ length: 20 }, () => -5)], 1000);
    expect(longa.series).toHaveLength(16);
    expect(longa.series.at(-1)).toBe(1100);
    expect(longa.peak).toBe(1200);
  });
  it('taxa de vitória', () => {
    expect(taxaVitoria(0, 0)).toBe(0);
    expect(taxaVitoria(6, 15)).toBe(40);
  });
});
