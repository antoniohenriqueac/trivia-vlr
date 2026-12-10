import { describe, expect, it } from 'vitest';
import { guardarVolta, pegarVolta } from '../src/online/auth';
import { nickForm } from '../src/ui/ranking';

describe('caixa de Entrar', () => {
  it('tem o apelido em destaque e, embaixo, as formas de entrar numa conta que já existe', () => {
    const h = nickForm('x-nick', 'Criar apelido');
    expect(h).toContain('data-rk-nick');
    expect(h).toContain('id="x-nick"');
    expect(h).toContain('data-entrar-provs');
    expect(h).toContain('data-entrar-senha');
    expect(h).toContain('autocomplete="current-password"');
    expect(h.indexOf('data-rk-nick')).toBeLessThan(h.indexOf('data-entrar-provs'));
  });

  it('sem sessionStorage (fora do navegador), a volta do login não quebra', () => {
    expect(() => guardarVolta('#/ranking')).not.toThrow();
    expect(pegarVolta()).toBeNull();
  });
});
