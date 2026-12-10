import { describe, expect, it } from 'vitest';
import { janelaDaSubida, subidaNoGrupo, type LinhaGrupo } from '../src/game/ranked';

const grupo = (pts: number[], eu: number, wins?: number[]): LinhaGrupo[] => pts.map((p, i) => ({ nickname: `j${i + 1}`, points: p, wins: wins?.[i] ?? 0, me: i === eu }));

describe('subida no grupo (fim de partida do competitivo)', () => {
  it('vitória: tira os pontos da partida e mostra de onde o jogador veio', () => {
    const l = subidaNoGrupo(grupo([100, 80, 75, 60], 1), 25, true);
    expect(l.find((x) => x.me)).toMatchObject({ posAntes: 4, posDepois: 2, ptsAntes: 55, ptsDepois: 80 });
    expect(l.map((x) => x.posAntes)).toEqual([1, 4, 2, 3]);
    expect(l.map((x) => x.posDepois)).toEqual([1, 2, 3, 4]);
  });

  it('derrota: o jogador estava acima; o piso é zero', () => {
    const l = subidaNoGrupo(grupo([100, 80, 75, 60], 2), -10, false);
    expect(l.find((x) => x.me)).toMatchObject({ posAntes: 2, posDepois: 3, ptsAntes: 85, ptsDepois: 75 });
    expect(subidaNoGrupo(grupo([10, 0], 1), 25, true)[1]).toMatchObject({ ptsAntes: 0, posAntes: 2 });
  });

  it('sem pontos na partida, ninguém muda de lugar', () => {
    const l = subidaNoGrupo(grupo([100, 80, 75], 1), 0, false);
    expect(l.every((x) => x.posAntes === x.posDepois && x.ptsAntes === x.ptsDepois)).toBe(true);
  });

  it('empate de pontos antes da partida: quem tinha mais vitórias fica na frente', () => {
    // j2 (eu) tinha 50 pts e 1 vitória antes; j3 tem 50 pts e 3 vitórias.
    const l = subidaNoGrupo(grupo([90, 75, 50], 1, [5, 2, 3]), 25, true);
    expect(l.find((x) => x.me)).toMatchObject({ posAntes: 3, posDepois: 2 });
  });
});

describe('janela da subida', () => {
  const vinte = (eu: number, delta: number) => subidaNoGrupo(grupo(Array.from({ length: 20 }, (_, i) => 400 - i * 20), eu), delta, delta > 0);

  it('grupo pequeno aparece inteiro', () => {
    expect(janelaDaSubida(subidaNoGrupo(grupo([3, 2, 1], 0), 0, false))).toHaveLength(3);
  });

  it('mostra onde o jogador estava e onde ficou, com um vizinho acima', () => {
    const j = janelaDaSubida(vinte(8, 25)); // 240 pts agora, tinha 215: era o 10º, virou o 9º
    const eu = j.find((x) => x.me)!;
    expect(eu).toMatchObject({ posAntes: 10, posDepois: 9 });
    expect(Math.min(...j.map((x) => x.posDepois))).toBe(8);
    expect(j.length).toBeGreaterThanOrEqual(6);
    expect(j.length).toBeLessThanOrEqual(7);
  });

  it('no fim da tabela a janela não passa do último', () => {
    const j = janelaDaSubida(vinte(19, 0));
    expect(j.map((x) => x.posDepois)).toEqual([15, 16, 17, 18, 19, 20]);
  });
});
