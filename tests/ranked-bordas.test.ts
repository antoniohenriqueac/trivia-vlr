import { describe, expect, it } from 'vitest';
import { BORDAS_DE_LIGA, degrauDe } from '../src/game/skins';
import { estadoBorda } from '../src/ui/ranked-bordas';

describe('bordas do competitivo', () => {
  it('há uma borda por divisão, em ordem, e a Radiante é única', () => {
    expect(BORDAS_DE_LIGA.map((b) => b.degrau)).toEqual(Array.from({ length: 25 }, (_, i) => i));
    expect(BORDAS_DE_LIGA[0].nome).toBe('Ferro 1');
    expect(BORDAS_DE_LIGA[4].nome).toBe('Bronze 2');
    expect(BORDAS_DE_LIGA[24].nome).toBe('Radiante');
  });
  it('o degrau segue liga e divisão', () => {
    expect(degrauDe(null, null)).toBe(-1);
    expect(degrauDe(0, 1)).toBe(0);
    expect(degrauDe(1, 2)).toBe(4);
    expect(degrauDe(7, 3)).toBe(23);
    expect(degrauDe(8, 1)).toBe(24);
  });
  it('o estado de cada borda para quem está num degrau', () => {
    expect(estadoBorda(3, 4)).toBe('tem');
    expect(estadoBorda(4, 4)).toBe('atual');
    expect(estadoBorda(5, 4)).toBe('proxima');
    expect(estadoBorda(9, 4)).toBe('falta');
    expect(estadoBorda(0, -1)).toBe('proxima');
  });
});
