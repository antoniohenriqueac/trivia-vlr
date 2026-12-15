import { describe, expect, it } from 'vitest';
import { itemDaSkin, skinNovaHtml } from '../src/ui/skin-nova';

describe('aviso de skin nova', () => {
  it('acha o item pelo id guardado', () => {
    expect(itemDaSkin('acessorio:coroa')?.nome).toBe('Coroa');
    expect(itemDaSkin('fundo:sem')).toBeNull();
    expect(itemDaSkin('nada:disso')).toBeNull();
  });
  it('uma skin: nome e raridade', () => {
    const h = skinNovaHtml(['borda:anfitriao1']);
    expect(h).toContain('Skin nova liberada!');
    expect(h).toContain('Anfitrião I');
    expect(h).toContain('Raro');
    expect(h).toContain('#/conta/perfil');
  });
  it('várias: a mais rara primeiro, e o resto resumido', () => {
    const h = skinNovaHtml(['borda:ferro1', 'borda:ferro2', 'borda:anfitriao3', 'borda:ferro3', 'borda:bronze1', 'borda:anfitriao2']);
    expect(h).toContain('6 skins novas liberadas!');
    expect(h).toContain('sn-cartao sn-lendario');
    expect(h.indexOf('Anfitrião III')).toBeLessThan(h.indexOf('Anfitrião II<'));
    expect(h).toContain('e mais 2');
    expect(h).toContain('Também liberou');
  });
  it('peças do avatar antigo (fundo, acessório, moldura, mascote) não geram aviso: não aparecem no avatar pixel', () => {
    expect(skinNovaHtml(['acessorio:antenas', 'fundo:neon', 'mascote:pintinho', 'moldura:gelo'])).toBe('');
    expect(skinNovaHtml(['acessorio:coroa', 'borda:anfitriao1'])).toContain('Skin nova liberada!');
  });
  it('id que não existe não gera aviso', () => {
    expect(skinNovaHtml(['x:y'])).toBe('');
  });
});
