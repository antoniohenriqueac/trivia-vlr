import { describe, expect, it } from 'vitest';
import { formaRecente, sequencias, serieRating, taxaVitoria } from '../src/core/ranked-stats';
import {
  LIGA_MAX,
  fecharGrupo,
  fimDaSemana,
  pontosDaPartida,
  semanaAnterior,
  semanaDe,
  DEGRAU_MAX,
  degrau,
  doDegrau,
  vagasDupla,
  vagasQueda,
  vagasSubida,
  zonas,
  ordenarGrupo,
  type EntradaGrupo,
} from '../src/core/leagues';
import { K_COLOCACAO, K_NORMAL, deltaRating, esperado, ligaDaColocacao } from '../src/core/rating';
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
  it('liga da colocação: Ferro a Ouro', () => {
    expect([850, 943, 959, 960, 980, 1000, 1020, 1039, 1040, 1057, 1600].map(ligaDaColocacao)).toEqual([0, 0, 0, 1, 1, 2, 2, 2, 3, 3, 3]);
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

describe('grupo: quem sobe e quem cai', () => {
  const grupo = (n: number, games = 6): EntradaGrupo[] =>
    Array.from({ length: n }, (_, i) => ({ playerId: `p${String(i).padStart(2, '0')}`, points: (n - i) * 10, games, wins: n - i, rating: 1000 }));

  it('vagas encolhem em grupos pequenos', () => {
    expect([1, 4, 5, 8, 9, 13, 17, 20].map(vagasSubida)).toEqual([1, 1, 2, 2, 3, 4, 5, 5]);
    expect([1, 7, 8, 15, 16, 20].map(vagasDupla)).toEqual([0, 0, 1, 1, 2, 2]);
    expect([1, 5, 6, 11, 12, 20].map(vagasQueda)).toEqual([0, 0, 1, 1, 2, 2]);
  });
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
  it('grupo cheio: os 2 primeiros sobem duas divisões, do 3º ao 5º sobem uma, os 2 últimos caem uma', () => {
    const f = fecharGrupo(grupo(20), 3); // todos no Ouro 1
    expect(f.filter((x) => x.result === 'subiu').map((x) => x.playerId)).toEqual(['p00', 'p01', 'p02', 'p03', 'p04']);
    expect(f.slice(0, 5).map((x) => [x.newLeague, x.newDivision])).toEqual([[3, 3], [3, 3], [3, 2], [3, 2], [3, 2]]);
    expect(f.filter((x) => x.result === 'caiu').map((x) => x.playerId)).toEqual(['p18', 'p19']);
    // Do Ouro 1, cair uma divisão leva ao Prata 3.
    expect(f[19]).toMatchObject({ newLeague: 2, newDivision: 3 });
    expect(f[10]).toMatchObject({ result: 'ficou', newLeague: 3, newDivision: 1 });
    expect(zonas(ordenarGrupo(grupo(20)), 3).slice(0, 6)).toEqual(['sobe2', 'sobe2', 'sobe', 'sobe', 'sobe', null]);
  });
  it('cada um sobe da própria divisão: passando da 3, vai para a liga de cima', () => {
    const g = grupo(20);
    g[0].division = 3; // Ouro 3 +2 = Platina 2
    g[1].division = 2; // Ouro 2 +2 = Platina 1
    g[2].division = 3; // Ouro 3 +1 = Platina 1
    g[19].division = 2; // Ouro 2 -1 = Ouro 1
    const f = fecharGrupo(g, 3);
    expect(f.slice(0, 3).map((x) => [x.newLeague, x.newDivision])).toEqual([[4, 2], [4, 1], [4, 1]]);
    expect(f[19]).toMatchObject({ result: 'caiu', newLeague: 3, newDivision: 1 });
  });
  it('sem o mínimo de partidas não sobe, e a vaga não passa para o seguinte', () => {
    const g = grupo(20);
    g[0].games = 2;
    const f = fecharGrupo(g, 3);
    expect(f.filter((x) => x.result === 'subiu').map((x) => x.playerId)).toEqual(['p01', 'p02', 'p03', 'p04']);
    // A vaga dupla do 1º não vai para o 3º.
    expect(f.slice(1, 3).map((x) => x.newDivision)).toEqual([3, 2]);
  });
  it('topo e fundo: Radiante não sobe, Imortal 3 sobe só um degrau, Ferro 1 não cai; ninguém sobe e cai ao mesmo tempo', () => {
    expect(fecharGrupo(grupo(20), LIGA_MAX).some((x) => x.result === 'subiu')).toBe(false);
    const imortal = grupo(20);
    imortal[0].division = 3;
    expect(fecharGrupo(imortal, LIGA_MAX - 1)[0]).toMatchObject({ result: 'subiu', newLeague: LIGA_MAX, newDivision: 1 });
    expect(fecharGrupo(grupo(20), 0).some((x) => x.result === 'caiu')).toBe(false);
    // No Ferro, quem está na divisão 2 ou 3 ainda cai.
    const ferro = grupo(20);
    ferro[19].division = 2;
    expect(fecharGrupo(ferro, 0)[19]).toMatchObject({ result: 'caiu', newLeague: 0, newDivision: 1 });
    expect(fecharGrupo(grupo(6), 3).map((x) => x.result)).toEqual(['subiu', 'subiu', 'ficou', 'ficou', 'ficou', 'caiu']);
    expect(fecharGrupo(grupo(1), 3).map((x) => x.result)).toEqual(['subiu']);
  });
  it('desempate: pontos, vitórias, rating', () => {
    const o = ordenarGrupo([
      { playerId: 'a', points: 50, games: 5, wins: 2, rating: 1000 },
      { playerId: 'b', points: 50, games: 5, wins: 3, rating: 900 },
      { playerId: 'c', points: 50, games: 5, wins: 3, rating: 1100 },
    ]);
    expect(o.map((x) => x.playerId)).toEqual(['c', 'b', 'a']);
    expect(zonas(o, 3)).toEqual(['sobe', null, null]);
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
