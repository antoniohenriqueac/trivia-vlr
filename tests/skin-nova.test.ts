import { describe, expect, it } from 'vitest';
import { itemDaSkin, skinNovaHtml } from '../src/ui/skin-nova';

describe('aviso de skin nova', () => {
  it('acha o item pelo id guardado', () => {
    expect(itemDaSkin('acessorio:coroa')?.nome).toBe('Coroa');
    expect(itemDaSkin('fundo:sem')).toBeNull();
    expect(itemDaSkin('nada:disso')).toBeNull();
  });
  it('uma skin: nome e raridade', () => {
    const h = skinNovaHtml(['fundo:neon']);
    expect(h).toContain('Skin nova liberada!');
    expect(h).toContain('Grade neon');
    expect(h).toContain('Raro');
    expect(h).toContain('#/conta/perfil');
  });
  it('várias: a mais rara primeiro, e o resto resumido', () => {
    const h = skinNovaHtml(['fundo:neon', 'mascote:pintinho', 'acessorio:coroa', 'acessorio:gato', 'moldura:gelo', 'fundo:galaxia']);
    expect(h).toContain('6 skins novas liberadas!');
    expect(h).toContain('sn-cartao sn-lendario');
    expect(h.indexOf('Coroa')).toBeLessThan(h.indexOf('Galáxia'));
    expect(h).toContain('e mais 2');
    expect(h).toContain('Também liberou');
  });
  it('id que não existe não gera aviso', () => {
    expect(skinNovaHtml(['x:y'])).toBe('');
  });
});
