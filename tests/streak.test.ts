import { describe, expect, it } from 'vitest';
import { fogoDe, sequenciaDe } from '../src/game/streak';
import { fogoPopHtml } from '../src/ui/fogo';

describe('sequência de dias', () => {
  const hoje = '2026-12-11';
  it('conta os dias seguidos até hoje ou ontem', () => {
    expect(sequenciaDe([], hoje)).toEqual({ current: 0, best: 0, last: null });
    expect(sequenciaDe(['2026-12-11'], hoje)).toEqual({ current: 1, best: 1, last: '2026-12-11' });
    expect(sequenciaDe(['2026-12-09', '2026-12-11', '2026-12-10', '2026-12-10'], hoje).current).toBe(3);
    // Ainda não jogou hoje: a sequência de ontem continua viva.
    expect(sequenciaDe(['2026-12-09', '2026-12-10'], hoje)).toEqual({ current: 2, best: 2, last: '2026-12-10' });
    // Pulou um dia: zera, mas o recorde fica.
    expect(sequenciaDe(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-09'], hoje)).toEqual({ current: 0, best: 3, last: '2026-12-09' });
    // Virada de mês e de ano.
    expect(sequenciaDe(['2026-11-30', '2026-12-01'], '2026-12-01').current).toBe(2);
    expect(sequenciaDe(['2026-12-31', '2027-01-01'], '2027-01-01').current).toBe(2);
  });
  it('o foguinho guardado apaga e zera sozinho com o passar dos dias', () => {
    const s = { current: 5, best: 9, last: '2026-12-10' };
    expect(fogoDe(s, '2026-12-10')).toEqual({ n: 5, aceso: true });
    expect(fogoDe(s, '2026-12-11')).toEqual({ n: 5, aceso: false });
    expect(fogoDe(s, '2026-12-12')).toEqual({ n: 0, aceso: false });
    expect(fogoDe(null, hoje)).toEqual({ n: 0, aceso: false });
  });
  it('a caixinha explica o estado', () => {
    expect(fogoPopHtml({ current: 5, best: 9, last: hoje }, hoje)).toContain('5 dias seguidos');
    expect(fogoPopHtml({ current: 5, best: 9, last: hoje }, hoje)).toContain('já está garantido');
    expect(fogoPopHtml({ current: 5, best: 9, last: '2026-12-10' }, hoje)).toContain('para não perder');
    expect(fogoPopHtml({ current: 1, best: 9, last: hoje }, hoje)).toContain('1 dia seguido<');
    expect(fogoPopHtml(null, hoje)).toContain('Comece a sua sequência');
  });
});
