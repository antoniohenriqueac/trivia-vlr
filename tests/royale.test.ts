import { describe, expect, it } from 'vitest';
import { corteDaRodada, quantosCaem, type PalpiteRoyale } from '../src/game/royale';

const p = (pid: string, pontos: number, dist: number | null, ms = 1000, palpitou = true): PalpiteRoyale => ({ pid, pontos, dist, ms, palpitou });

describe('quantos caem por rodada', () => {
  it('um quarto dos vivos, arredondado, sempre ao menos 1 e nunca todos', () => {
    expect(quantosCaem(1)).toBe(0);
    expect(quantosCaem(2)).toBe(1);
    expect(quantosCaem(3)).toBe(1);
    expect(quantosCaem(8)).toBe(2);
    expect(quantosCaem(100)).toBe(25);
    expect(quantosCaem(300)).toBe(75);
  });
});

describe('corte da rodada', () => {
  it('caem os piores: menos pontos, depois mais longe, depois mais lento', () => {
    const r = corteDaRodada([p('a', 900, 20), p('b', 100, 300), p('c', 500, 120), p('d', 100, 300, 500), p('e', 700, 60), p('f', 0, 600), p('g', 800, 40), p('h', 300, 200)]);
    expect(r.ordem.map((x) => x.pid)).toEqual(['a', 'g', 'e', 'c', 'h', 'd', 'b', 'f']);
    expect(r.caem).toEqual(['b', 'f']);
  });

  it('quem empata em tudo com o último que ficaria também fica', () => {
    const r = corteDaRodada([p('a', 900, 20), p('b', 500, 100), p('c', 500, 100), p('d', 800, 30)]);
    expect(r.caem).toEqual([]);
    const r2 = corteDaRodada([p('a', 900, 20), p('b', 500, 100), p('c', 500, 100), p('d', 100, 300)]);
    expect(r2.caem).toEqual(['d']);
  });

  it('quem não palpitou cai mesmo passando da conta; ninguém palpitou, ninguém cai', () => {
    const r = corteDaRodada([p('a', 900, 20), p('b', 0, null, 30000, false), p('c', 0, null, 30000, false), p('d', 600, 90), p('e', 0, null, 30000, false)]);
    expect(r.caem.sort()).toEqual(['b', 'c', 'e']);
    expect(corteDaRodada([p('a', 0, null, 30000, false), p('b', 0, null, 30000, false)]).caem).toEqual([]);
  });

  it('com dois, cai um (a final); com um, ninguém', () => {
    expect(corteDaRodada([p('a', 400, 150), p('b', 600, 90)]).caem).toEqual(['a']);
    expect(corteDaRodada([p('a', 400, 150)]).caem).toEqual([]);
  });
});
