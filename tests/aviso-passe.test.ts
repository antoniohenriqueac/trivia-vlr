import { describe, expect, it } from 'vitest';
import { avisoPasseHtml, deveAvisarPasse } from '../src/ui/aviso-passe';

describe('aviso do Passe de Batalha', () => {
  it('só com conta, uma vez, fora da página do passe', () => {
    expect(deveAvisarPasse(true, '#/', false)).toBe(true);
    expect(deveAvisarPasse(false, '#/', false)).toBe(false);
    expect(deveAvisarPasse(true, '#/', true)).toBe(false);
    expect(deveAvisarPasse(true, '#/passe', false)).toBe(false);
  });
  it('leva para o passe', () => {
    expect(avisoPasseHtml()).toContain('href="#/passe"');
    expect(avisoPasseHtml()).toContain('Passe de Batalha');
  });
});
