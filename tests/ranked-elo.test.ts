import { describe, expect, it } from 'vitest';
import { PISOS, degrauDepois, degrauDoRating } from '../src/game/elo';
import { contaRatingHtml, faixaDaLiga, faixaDoDegrau, faixasHtml, ratingProgressoHtml } from '../src/ui/ranked-elo';
import { ratingDaPartidaHtml } from '../src/ui/ranked-fx';
import { selosHtml } from '../src/ui/ranked-perfil';
import type { RankedMe } from '../src/online/ranked';

describe('faixas de rating', () => {
  it('cada divisão mostra a sua faixa; Ferro I e Radiante são abertas', () => {
    expect(faixaDoDegrau(0)).toBe('até 849');
    expect(faixaDoDegrau(9)).toBe('1.090 a 1.119');
    expect(faixaDoDegrau(24)).toBe('1.630 ou mais');
    expect(faixaDaLiga(0)).toBe('até 909');
    expect(faixaDaLiga(3)).toBe('1.090 a 1.179');
    expect(faixaDaLiga(8)).toBe('1.630 ou mais');
  });
  it('a tabela tem uma linha por liga e marca a do jogador', () => {
    const html = faixasHtml(3);
    expect(html.match(/<tr class="liga-/g)).toHaveLength(9);
    expect(html).toMatch(/liga-ouro rk-eu/);
    expect(html).toContain('1.000 a 1.029');
  });
  it('quem começa (1000) está no piso do Prata I', () => {
    expect(degrauDoRating(1000)).toBe(6);
    expect(PISOS[6]).toBe(1000);
    expect(degrauDepois(6, 990)).toBe(6);
    expect(degrauDepois(6, 984)).toBe(5);
  });
});

describe('rating no painel', () => {
  it('mostra o rating e quanto falta para o elo de cima', () => {
    const html = ratingProgressoHtml(3, 1, 1105);
    expect(html).toContain('<b>1.105</b>');
    expect(html).toMatch(/Faltam <b>15<\/b> para o Ouro II/);
    expect(html).toContain('aria-valuenow="50"');
    expect(html).not.toContain('rk-rt-risco');
  });
  it('abaixo do piso (segurando o elo na margem), avisa de onde cai', () => {
    expect(ratingProgressoHtml(3, 1, 1080)).toMatch(/Abaixo de 1\.075 você cai/);
  });
  it('sem liga não mostra nada; no Radiante não há próximo', () => {
    expect(ratingProgressoHtml(null, null, 1000)).toBe('');
    expect(ratingProgressoHtml(8, 1, 1700)).toContain('topo da escada');
  });
  it('a explicação usa o rating do jogador nos exemplos', () => {
    const html = contaRatingHtml(1091, 3);
    expect(html).toContain('com o seu rating de 1.091');
    expect(html).toMatch(/mesmo rating, <b class="rk-dano-bom">\+12<\/b> se vencer, <b class="rk-dano-ruim">−12<\/b> se perder/);
    expect(html).toMatch(/100 acima, <b class="rk-dano-bom">\+15<\/b> se vencer, <b class="rk-dano-ruim">−9<\/b>/);
    expect(html).toContain('vale metade');
  });
});

describe('fim de partida e selos', () => {
  const me = (delta: number | null) =>
    ({ league: 3, division: 1, rating: { value: 1103, peak: 1103, series: [] }, lastMatch: { at: 1, opponent: 'x', outcome: 'win', points: 25, delta } }) as unknown as RankedMe;
  it('mostra quanto a partida valeu de rating e o que falta', () => {
    const html = ratingDaPartidaHtml(me(12));
    expect(html).toContain('+12');
    expect(html).toContain('1.103');
    expect(html).toContain('faltam 17 para o Ouro II');
    expect(ratingDaPartidaHtml(me(null))).toBe('');
  });
  it('as medalhas da semana viram selos, com a conta', () => {
    const html = selosHtml({ badges: { fundador: false, primeiros: [], temporadas: [], medalhas: { ouro: 2, prata: 0, bronze: 1 } } });
    expect(html).toContain('2× medalha de ouro');
    expect(html).toContain('Medalha de bronze');
    expect(html).not.toContain('prata');
    expect(selosHtml({ badges: { fundador: false, primeiros: [], temporadas: [] } })).toBe('');
  });
});
