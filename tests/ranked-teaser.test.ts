import { describe, expect, it } from 'vitest';
import { LIGAS, rankedTeaserHtml } from '../src/ui/ranked-teaser';

describe('cartaz "Competitivo em breve"', () => {
  const html = rankedTeaserHtml();

  it('tem o título e a frase', () => {
    expect(html).toContain('Competitivo em breve!');
    expect(html).toContain('Duelo de Mapas valendo liga');
  });

  it('mostra as nove ligas na ordem, de Ferro a Radiante', () => {
    expect(LIGAS).toEqual(['Ferro', 'Bronze', 'Prata', 'Ouro', 'Platina', 'Diamante', 'Ascendente', 'Imortal', 'Radiante']);
    const pos = LIGAS.map((l) => html.indexOf(`>${l}<`));
    expect(pos.every((p) => p > 0)).toBe(true);
    expect([...pos].sort((a, b) => a - b)).toEqual(pos);
  });

  it('é só anúncio: não tem link', () => {
    expect(html).not.toContain('<a ');
  });
});
