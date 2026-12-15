import { describe, expect, it } from 'vitest';
import { NIVEIS_MAESTRIA, PONTOS_CRAVADO, fracaoMaestria, nivelMaestria } from '../src/game/maestria';
import type { RankedMastery } from '../src/online/ranked';
import { maestriaHtml } from '../src/ui/ranked-maestria';

describe('níveis de maestria', () => {
  it('a fração fica entre 0 e 1 e mapa sem lugares vale 0', () => {
    expect(fracaoMaestria(3, 12)).toBe(0.25);
    expect(fracaoMaestria(20, 10)).toBe(1);
    expect(fracaoMaestria(1, 0)).toBe(0);
  });
  it('sem rodadas não há nível; depois, o nível sai da parte cravada', () => {
    expect(nivelMaestria(0, 10, 0)).toBeNull();
    expect(nivelMaestria(0, 10, 3)?.nome).toBe('Turista');
    expect(nivelMaestria(2, 10, 3)?.nome).toBe('Explorador');
    expect(nivelMaestria(5, 10, 9)?.nome).toBe('Conhecedor');
    expect(nivelMaestria(8, 10, 9)?.nome).toBe('Especialista');
    expect(nivelMaestria(10, 10, 20)?.nome).toBe('Mestre');
    expect(NIVEIS_MAESTRIA.map((n) => n.de)).toEqual([...NIVEIS_MAESTRIA.map((n) => n.de)].sort((a, b) => b - a));
  });
});

describe('tela da maestria', () => {
  const mapa = (name: string, o: Partial<RankedMastery['maps'][number]> = {}) => ({ id: name.toLowerCase(), name, places: 10, seen: 0, mastered: 0, rounds: 0, average: null, wins: 0, ...o });
  const m: RankedMastery = {
    threshold: PONTOS_CRAVADO,
    places: 30,
    seen: 9,
    mastered: 6,
    rounds: 15,
    maps: [mapa('Ascent'), mapa('Bind', { seen: 4, mastered: 1, rounds: 5, average: 512 }), mapa('<Haven>', { seen: 5, mastered: 5, rounds: 10, average: 880 })],
  };

  it('mostra o total, ordena do mais dominado para o menos e deixa os sem rodada no fim', () => {
    const h = maestriaHtml(m);
    expect(h).toContain('<b>6</b> de 30 lugares cravados');
    expect(h).toContain('20%');
    const ordem = ['&lt;Haven&gt;', 'Bind', 'Ascent'].map((n) => h.indexOf(`<b>${n}</b>`));
    expect(ordem.every((i) => i >= 0)).toBe(true);
    expect(ordem).toEqual([...ordem].sort((a, b) => a - b));
    expect(h).toContain('Conhecedor');
    expect(h).toContain('média 512 · 5 rodadas · 6 lugares sem ver');
    expect(h).toContain('Ainda sem rodadas neste mapa');
    expect(h).toContain('Você crava');
    expect(maestriaHtml(m, false)).toContain('O jogador crava');
  });

  it('sem lugares no sorteio, avisa em vez de mostrar barras vazias', () => {
    expect(maestriaHtml({ ...m, places: 0, maps: [] })).toContain('A maestria aparece quando');
  });
});
