import { describe, expect, it } from 'vitest';
import { NIVEIS_MAESTRIA, PONTOS_CRAVADO, nivelMaestria, progressoMaestria, proximoNivel } from '../src/game/maestria';
import type { RankedMastery } from '../src/online/ranked';
import { maestriaHtml } from '../src/ui/ranked-maestria';

describe('níveis de maestria', () => {
  it('só o acerto em cheio crava', () => {
    expect(PONTOS_CRAVADO).toBe(1000);
  });
  it('sem rodadas não há nível; depois, o nível sai de quantos lugares foram cravados', () => {
    expect(nivelMaestria(0, 0)).toBeNull();
    expect(nivelMaestria(0, 3)?.nome).toBe('Turista');
    expect(nivelMaestria(3, 3)?.nome).toBe('Explorador');
    expect(nivelMaestria(10, 30)?.nome).toBe('Conhecedor');
    expect(nivelMaestria(49, 90)?.nome).toBe('Especialista');
    expect(nivelMaestria(400, 900)?.nome).toBe('Mestre');
    expect(NIVEIS_MAESTRIA.map((n) => n.de)).toEqual([...NIVEIS_MAESTRIA.map((n) => n.de)].sort((a, b) => b - a));
  });
  it('a barra anda do nível atual até o seguinte e fica cheia no último', () => {
    expect(proximoNivel(0)?.nome).toBe('Explorador');
    expect(proximoNivel(10)?.nome).toBe('Especialista');
    expect(proximoNivel(50)).toBeNull();
    expect(progressoMaestria(0)).toBe(0);
    expect(progressoMaestria(3)).toBe(0);
    expect(progressoMaestria(6.5)).toBe(0.5);
    expect(progressoMaestria(70)).toBe(1);
  });
});

describe('tela da maestria', () => {
  const mapa = (name: string, o: Partial<RankedMastery['maps'][number]> = {}) => ({ id: name.toLowerCase(), name, mastered: 0, rounds: 0, average: null, wins: 0, ...o });
  const m: RankedMastery = {
    threshold: PONTOS_CRAVADO,
    mastered: 13,
    rounds: 45,
    maps: [mapa('Ascent'), mapa('Bind', { mastered: 1, rounds: 5, average: 512 }), mapa('<Haven>', { mastered: 12, rounds: 40, average: 880 })],
  };

  it('mostra a conta, ordena do mais dominado para o menos e deixa os sem rodada no fim', () => {
    const h = maestriaHtml(m);
    expect(h).toContain('<b>13</b> lugares cravados');
    const ordem = ['&lt;Haven&gt;', 'Bind', 'Ascent'].map((n) => h.indexOf(`<b>${n}</b>`));
    expect(ordem.every((i) => i >= 0)).toBe(true);
    expect(ordem).toEqual([...ordem].sort((a, b) => a - b));
    expect(h).toContain('Conhecedor');
    expect(h).toContain('<b>1</b> lugar cravado');
    expect(h).toContain('faltam 2 para Explorador · média 512 · 5 rodadas');
    expect(h).toContain('faltam 13 para Especialista');
    expect(h).toContain('Ainda sem rodadas neste mapa');
    expect(h).toContain('Você crava');
    expect(maestriaHtml(m, false)).toContain('O jogador crava');
  });

  it('não entrega o tamanho do acervo: nada de "X de Y" nem porcentagem', () => {
    const h = maestriaHtml(m);
    expect(h).not.toMatch(/\d+<\/b> de \d/);
    expect(h).not.toContain('sem ver');
    expect(h).not.toMatch(/\d%<\/small>/);
  });

  it('no último nível a barra fica cheia', () => {
    const h = maestriaHtml({ ...m, maps: [mapa('Bind', { mastered: 64, rounds: 300, average: 700 })] });
    expect(h).toContain('Mestre');
    expect(h).toContain('width:100%');
    expect(h).toContain('nível máximo · média 700');
  });
});
