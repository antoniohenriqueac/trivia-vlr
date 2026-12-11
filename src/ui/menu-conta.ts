import { esc } from './html';

/**
 * Menu da conta: clicar no botão do apelido (no topo) abre uma lista de atalhos, em vez de ir direto
 * para a página da conta. Cada item leva a uma página que já existe, ou abre a lista de amigos / a caixa de dica.
 */
export interface ItemMenuConta {
  id: string;
  icon: string;
  titulo: string;
  desc: string;
  /** Página para onde o item leva. Sem `href`, o item é uma ação (`id` diz qual). */
  href?: string;
}

export function itensMenuConta(nick: string, o: { owner?: boolean } = {}): ItemMenuConta[] {
  return [
    { id: 'conta', icon: '👤', titulo: 'Minha conta', desc: 'Avatar, apelido e posição no ranking', href: '#/conta/perfil' },
    { id: 'perfil', icon: '🏅', titulo: 'Perfil competitivo', desc: 'Liga, partidas e histórico', href: `#/perfil/${encodeURIComponent(nick)}` },
    { id: 'amigos', icon: '👥', titulo: 'Amigos', desc: 'Quem está online e convites' },
    { id: 'indique', icon: '🎁', titulo: 'Indique um amigo', desc: 'Chame a galera e ganhe skins', href: '#/indique' },
    { id: 'stats', icon: '📊', titulo: 'Estatísticas', desc: 'Sequências e resultados dos jogos', href: '#/estatisticas' },
    { id: 'ranking', icon: '🏆', titulo: 'Ranking', desc: 'Pontos das diárias e do 1x1', href: '#/ranking' },
    { id: 'login', icon: '🔑', titulo: 'Login', desc: 'Senha, e-mail, Google e Discord', href: '#/conta/login' },
    { id: 'dica', icon: '💡', titulo: 'Enviar uma dica', desc: 'Erro ou sugestão' },
    ...(o.owner ? [{ id: 'admin', icon: '🛠️', titulo: 'Admin', desc: 'Painel do dono do site', href: '#/conta/admin' }] : []),
    { id: 'trocar', icon: '🚪', titulo: 'Trocar conta ou sair', desc: 'Entrar em outra conta ou sair deste aparelho', href: '#/conta/trocar' },
  ];
}

export function menuContaHtml(nick: string, o: { owner?: boolean } = {}): string {
  return itensMenuConta(nick, o)
    .map((i) => {
      const dentro = `<span class="mc-ico" aria-hidden="true">${i.icon}</span><span class="mc-txt"><b>${esc(i.titulo)}</b><small>${esc(i.desc)}</small></span>`;
      return i.href
        ? `<a class="mc-item" role="menuitem" href="${esc(i.href)}" data-mc="${i.id}">${dentro}</a>`
        : `<button class="mc-item" role="menuitem" type="button" data-mc="${i.id}">${dentro}</button>`;
    })
    .join('');
}

export interface MenuContaOpts {
  /** Apelido da conta logada (null = sem conta: o clique segue o link normalmente). */
  nick: () => string | null;
  owner: () => boolean;
  /** Ações dos itens que não são link. */
  acoes: Record<string, () => void>;
}

/** Liga o menu ao botão do apelido. Devolve a função que fecha o menu. */
export function iniciarMenuConta(chip: HTMLAnchorElement, o: MenuContaOpts): () => void {
  const menu = document.createElement('div');
  menu.className = 'mc';
  menu.id = 'menu-conta';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'Minha conta');
  menu.hidden = true;
  document.body.append(menu);
  chip.setAttribute('aria-haspopup', 'menu');
  chip.setAttribute('aria-controls', menu.id);
  chip.setAttribute('aria-expanded', 'false');

  const itens = () => [...menu.querySelectorAll<HTMLElement>('.mc-item')];
  const posicionar = () => {
    const r = chip.getBoundingClientRect();
    menu.style.top = `${Math.round(r.bottom + 8)}px`;
    menu.style.right = `${Math.max(8, Math.round(document.documentElement.clientWidth - r.right))}px`;
  };
  const fechar = (devolverFoco = false) => {
    if (menu.hidden) return;
    menu.hidden = true;
    chip.setAttribute('aria-expanded', 'false');
    if (devolverFoco) chip.focus();
  };
  const abrir = () => {
    const nick = o.nick();
    if (!nick) return;
    menu.innerHTML = menuContaHtml(nick, { owner: o.owner() });
    const atual = menu.querySelector<HTMLElement>(`a.mc-item[href="${CSS.escape(location.hash)}"]`);
    atual?.setAttribute('aria-current', 'page');
    posicionar();
    menu.hidden = false;
    chip.setAttribute('aria-expanded', 'true');
    itens()[0]?.focus();
  };

  chip.addEventListener('click', (e) => {
    // Ctrl/⌘/botão do meio: abre a página da conta em outra aba, como qualquer link.
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0 || !o.nick()) return;
    e.preventDefault();
    if (menu.hidden) abrir();
    else fechar();
  });
  menu.addEventListener('click', (e) => {
    const item = (e.target as HTMLElement).closest<HTMLElement>('.mc-item');
    if (!item) return;
    fechar();
    if (!(item instanceof HTMLAnchorElement)) o.acoes[item.dataset.mc ?? '']?.();
  });
  menu.addEventListener('keydown', (e) => {
    const l = itens();
    const i = l.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Escape') fechar(true);
    else if (e.key === 'ArrowDown') l[(i + 1) % l.length]?.focus();
    else if (e.key === 'ArrowUp') l[(i - 1 + l.length) % l.length]?.focus();
    else if (e.key === 'Home') l[0]?.focus();
    else if (e.key === 'End') l[l.length - 1]?.focus();
    else if (e.key === 'Tab') return fechar();
    else return;
    e.preventDefault();
  });
  document.addEventListener('pointerdown', (e) => {
    const t = e.target as Node;
    if (!menu.hidden && !menu.contains(t) && !chip.contains(t)) fechar();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !menu.hidden) fechar(true);
  });
  window.addEventListener('hashchange', () => fechar());
  window.addEventListener('resize', () => {
    if (!menu.hidden) posicionar();
  });
  return () => fechar();
}
