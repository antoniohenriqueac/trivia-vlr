import { describe, expect, it } from 'vitest';
import { itensMenuConta, menuContaHtml } from '../src/ui/menu-conta';

describe('menu da conta', () => {
  it('atalhos: páginas que existem, mais a ação de enviar dica', () => {
    const itens = itensMenuConta('Zé Ninja');
    expect(itens.map((i) => i.id)).toEqual(['conta', 'perfil', 'indique', 'login', 'sons', 'dica', 'trocar']);
    expect(itens.find((i) => i.id === 'perfil')!.href).toBe('#/perfil/Z%C3%A9%20Ninja');
    expect(itens.filter((i) => !i.href).map((i) => i.id)).toEqual(['dica']);
  });
  it('admin só aparece para o dono', () => {
    expect(itensMenuConta('a').some((i) => i.id === 'admin')).toBe(false);
    expect(itensMenuConta('a', { owner: true }).find((i) => i.id === 'admin')!.href).toBe('#/admin');
  });
  it('html: links para as páginas, botões para as ações, e o apelido escapado', () => {
    const html = menuContaHtml('a"b');
    expect(html).toContain('<a class="mc-item" role="menuitem" href="#/conta/perfil" data-mc="conta">');
    expect(html).toContain('<button class="mc-item" role="menuitem" type="button" data-mc="dica">');
    expect(html).toContain('href="#/perfil/a%22b"');
  });
});
