import { describe, expect, it } from 'vitest';
import { botaoJogoRolandoHtml, naPaginaDoJogo, partidaAcabou } from '../src/ui/jogo-rolando';

describe('botão flutuante de partida rolando', () => {
  it('não aparece na página da própria partida', () => {
    expect(naPaginaDoJogo({ href: '#/1x1/ABC123' }, '#/1x1/ABC123')).toBe(true);
    expect(naPaginaDoJogo({ href: '#/1x1/ABC123' }, '#/1x1/abc123')).toBe(true);
    expect(naPaginaDoJogo({ href: '#/1x1/ABC123' }, '#/ranked')).toBe(false);
    expect(naPaginaDoJogo({ href: '#/duplas/XYZ' }, '#/duplas/XYZ9')).toBe(false);
  });
  it('some quando a sala acabou ou não existe', () => {
    expect(partidaAcabou('finished')).toBe(true);
    expect(partidaAcabou(undefined)).toBe(true);
    expect(partidaAcabou('playing')).toBe(false);
    expect(partidaAcabou('ready')).toBe(false);
  });
  it('leva de volta para a partida', () => {
    const html = botaoJogoRolandoHtml({ code: 'ABC123', href: '#/1x1/ABC123', rotulo: 'Competitivo', desde: 0 });
    expect(html).toContain('href="#/1x1/ABC123"');
    expect(html).toContain('Competitivo');
    expect(html).toContain('Voltar');
  });
});
