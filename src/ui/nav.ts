import { esc } from './html';

/**
 * Menu do topo (`navItems`): SEMPRE os mesmos itens (em tela larga, com o ícone em cima do nome). Quatro deles
 * abrem uma lista (Singleplayer, Competitivo, Multiplayer e Streamer: `secoes`), e três são links diretos
 * (Ranking, Passe de Batalha e ajuda). Só um fica marcado: a seção em que a pessoa está (dentro de qualquer
 * jogo, "Singleplayer"). Quem abre e fecha as listas é `iniciarMenuTopo`.
 */
export type GameId = 'trivia' | 'jogador' | 'top5' | 'maior-menor' | 'linha-do-tempo' | 'conexoes' | 'trajetoria' | 'agente' | 'habilidade' | 'arma' | 'frase' | 'ranking-do-dia' | 'flash' | 'mapas' | 'rally';

export interface NavItem {
  href: string;
  label: string;
  /** Rótulo acessível quando o texto é só um símbolo. */
  aria?: string;
  current?: boolean;
  /** Classe extra. */
  cls?: string;
  /** Ícone (emoji) do menu do topo: em tela larga fica em cima do nome. */
  icon?: string;
  /** Nome por extenso para a tela larga, quando o rótulo é só um símbolo (ex.: "?" → "Ajuda"). */
  largo?: string;
  /** Item que abre uma lista: o identificador dela (o `href` continua valendo para abrir em outra aba). */
  menu?: MenuId;
  secoes?: NavSecao[];
}

export type MenuId = 'single' | 'ranked' | 'multi' | 'stream';

/** Um destino dentro de uma lista do topo. */
export interface NavSub {
  href: string;
  icon: string;
  titulo: string;
  desc?: string;
  /** Jogo com ícone pixel (public/pixel/jogos/<id>.png), usado no tema pixel no lugar do emoji. */
  px?: GameId;
}

export interface NavSecao {
  titulo?: string;
  /** `grade`: duas colunas, só ícone e nome. `mini`: atalhos pequenos no pé da lista. */
  tipo?: 'grade' | 'mini';
  itens: NavSub[];
}

/** A qual jogo pertence a rota (primeiro segmento do hash)? `null` = área geral do site. */
export function gameOfRoute(a: string | undefined): GameId | null {
  switch (a) {
    case 'trivia':
    case 'diaria':
    case 'ilimitado':
    case 'categoria':
    case 'arquivo':
    case 'desafio':
      return 'trivia';
    case 'jogador':
      return 'jogador';
    case 'top5':
      return 'top5';
    case 'maior-ou-menor':
      return 'maior-menor';
    case 'linha-do-tempo':
      return 'linha-do-tempo';
    case 'conexoes':
      return 'conexoes';
    case 'trajetoria':
      return 'trajetoria';
    case 'agente':
      return 'agente';
    case 'habilidade':
      return 'habilidade';
    case 'arma':
      return 'arma';
    case 'frase':
      return 'frase';
    case 'ranking-do-dia':
      return 'ranking-do-dia';
    case 'flash':
      return 'flash';
    case 'mapas':
      return 'mapas';
    default:
      return null;
  }
}

const SINGLE: NavSecao[] = [
  {
    titulo: 'Diárias · um de cada por dia',
    tipo: 'grade',
    // Mesma ordem dos cards da página inicial (ordemDoHub em modes.ts).
    itens: [
      { href: '#/conexoes', icon: '🧩', titulo: 'Conexões', px: 'conexoes' },
      { href: '#/flash', icon: '⚡', titulo: 'Flash', px: 'flash' },
      { href: '#/diaria', icon: '🎯', titulo: 'Trivia', px: 'trivia' },
      { href: '#/jogador', icon: '🕵️', titulo: 'Jogador do dia', px: 'jogador' },
      { href: '#/top5', icon: '🏆', titulo: 'Top 5', px: 'top5' },
      { href: '#/maior-ou-menor', icon: '⚖️', titulo: 'Maior ou menor', px: 'maior-menor' },
      { href: '#/linha-do-tempo', icon: '📅', titulo: 'Linha do tempo', px: 'linha-do-tempo' },
      { href: '#/trajetoria', icon: '🧭', titulo: 'Trajetória', px: 'trajetoria' },
      { href: '#/agente', icon: '🧑‍🚀', titulo: 'Agente do dia', px: 'agente' },
      { href: '#/habilidade', icon: '✨', titulo: 'Habilidade do dia', px: 'habilidade' },
      { href: '#/arma', icon: '🔫', titulo: 'Arma do dia', px: 'arma' },
      { href: '#/frase', icon: '💬', titulo: 'Frase do dia', px: 'frase' },
      { href: '#/ranking-do-dia', icon: '📊', titulo: 'Ranking do dia', px: 'ranking-do-dia' },
    ],
  },
  {
    titulo: 'Sem limite',
    itens: [
      { href: '#/mapas', icon: '🗺️', titulo: 'Mapas', desc: 'Ache no minimapa onde a foto foi tirada', px: 'mapas' },
      { href: '#/trivia', icon: '♾️', titulo: 'Trivia livre', desc: 'Categorias e modo ilimitado' },
      { href: `${import.meta.env.BASE_URL}rally/`, icon: '🏁', titulo: 'Dustline Rally', desc: 'Jogo de rally: 7 países e 21 especiais', px: 'rally' },
    ],
  },
  {
    tipo: 'mini',
    itens: [
      { href: '#/', icon: '🎮', titulo: 'Todos os jogos' },
      { href: '#/arquivo', icon: '📚', titulo: 'Arquivo das diárias' },
      { href: '#/estatisticas', icon: '📊', titulo: 'Minhas estatísticas' },
    ],
  },
];

const rankedSecoes = (nick?: string | null): NavSecao[] => [
  {
    titulo: 'Vale elo',
    itens: [
      { href: '#/ranked', icon: '🏅', titulo: 'Duelo 1x1', desc: 'Entre na fila e suba de elo, de Ferro a Radiante' },
      { href: '#/duplas', icon: '👥', titulo: 'Duo 2v2', desc: 'Fila em dupla, com rating próprio' },
    ],
  },
  {
    titulo: 'Acompanhar',
    itens: [{ href: '#/ranked/ligas', icon: '🏆', titulo: 'Ranking por elo', desc: 'Quem está em cada liga, por rating' }],
  },
  ...(nick ? [{ tipo: 'mini' as const, itens: [{ href: `#/perfil/${encodeURIComponent(nick)}`, icon: '👤', titulo: 'Meu perfil' }] }] : []),
];

const MULTI: NavSecao[] = [
  {
    titulo: 'Com os amigos · não vale rating',
    itens: [
      { href: '#/1x1', icon: '⚔️', titulo: 'Sala 1x1', desc: 'Crie uma sala ou entre com o código de um amigo' },
      { href: '#/1x1/novo/duelo', icon: '💥', titulo: 'Duelo de mapas', desc: 'Igual ao competitivo, só entre vocês' },
      { href: '#/royale', icon: '👑', titulo: 'Battle royale', desc: 'Sala cheia, os piores caem a cada rodada' },
      { href: '#/desafio', icon: '🔗', titulo: 'Desafio por link', desc: 'Mande a sua Trivia e veja quem faz mais' },
      { href: `${import.meta.env.BASE_URL}rally/#1x1`, icon: '🏁', titulo: 'Rally 1x1', desc: 'Corra contra o fantasma de um amigo no Dustline Rally' },
    ],
  },
  { tipo: 'mini', itens: [{ href: '#/indique', icon: '🎁', titulo: 'Convidar amigo e ganhar bordas' }] },
];

const STREAM: NavSecao[] = [
  {
    titulo: 'Com o seu chat',
    itens: [
      { href: '#/torneio', icon: '🏆', titulo: 'Campeonato', desc: 'Mata-mata da galera, ao vivo' },
      { href: '#/stream', icon: '🤝', titulo: 'Coop com o chat', desc: 'Você joga e o chat ajuda votando' },
      { href: '#/streamer-vs-chat', icon: '⚔️', titulo: 'x1 contra o chat', desc: 'Você x o chat, placar por partida' },
      { href: '#/mapas/chat', icon: '🗺️', titulo: 'Mapas no chat', desc: 'O chat acha o lugar da foto' },
      { href: '#/subathon', icon: '⏱️', titulo: 'Subathon', desc: 'Perguntas em loop, só o chat' },
    ],
  },
];

/** Menu do topo: sempre os mesmos itens; só a seção atual marcada. `nick` (conta logada) põe "Meu perfil" no Competitivo. */
export function navItems(a: string | undefined, b?: string, o: { nick?: string | null } = {}): NavItem[] {
  const game = gameOfRoute(a);
  const multi = a === '1x1' || a === 'desafio' || a === 'royale' || a === 'indique';
  const stream = a === 'stream' || a === 'subathon' || a === 'streamer-vs-chat' || a === 'torneio' || (a === 'mapas' && b === 'chat');
  const ranked = a === 'ranked' || a === 'duplas' || a === 'perfil';
  const single = !multi && !stream && (!a || game !== null || a === 'estatisticas');
  return [
    { href: '#/', label: 'Singleplayer', icon: '🎮', aria: 'Singleplayer: jogos para jogar sozinho', current: single, menu: 'single', secoes: SINGLE },
    // Competitivo (elo, Ferro a Radiante) ≠ Ranking (pontos das diárias): itens separados e com cara diferente.
    { href: '#/ranked', label: 'Competitivo', icon: '🏅', aria: 'Competitivo: partidas valendo elo', current: ranked, cls: 'nav-ranked', menu: 'ranked', secoes: rankedSecoes(o.nick) },
    { href: '#/1x1', label: 'Multiplayer', icon: '⚔️', aria: 'Multiplayer: jogue com os amigos', current: multi, menu: 'multi', secoes: MULTI },
    { href: '#/torneio', label: 'Streamer', icon: '🎥', aria: 'Modo streamer', current: stream, menu: 'stream', secoes: STREAM },
    { href: '#/ranking', label: 'Ranking', icon: '🏆', aria: 'Ranking das diárias', current: a === 'ranking' },
    { href: '#/passe', label: 'Passe', icon: '🎟️', largo: 'Passe de Batalha', aria: 'Passe de Batalha: missões e prêmios para o avatar', current: a === 'passe' },
    { href: '#/como-jogar', label: '?', icon: '❓', largo: 'Ajuda', aria: 'Como jogar', current: a === 'como-jogar' },
  ];
}

const linkHtml = (i: NavItem) => {
  const txt = i.icon
    ? `<span class="nav-ico" aria-hidden="true">${i.icon}</span><span class="nav-txt"${i.largo ? ` data-largo="${esc(i.largo)}"` : ''}>${esc(i.label)}</span>`
    : esc(i.label);
  const cls = [i.cls, i.menu ? 'nav-grupo' : ''].filter(Boolean).join(' ');
  const menu = i.menu ? ` data-menu="${i.menu}" aria-haspopup="menu" aria-expanded="false" aria-controls="menu-topo"` : '';
  return `<a href="${esc(i.href)}"${cls ? ` class="${cls}"` : ''}${i.aria ? ` aria-label="${esc(i.aria)}"` : ''}${menu}${
    i.current ? ' aria-current="page"' : ''
  }>${txt}</a>`;
};

export function navHtml(a: string | undefined, b?: string, o: { nick?: string | null } = {}): string {
  return navItems(a, b, o).map(linkHtml).join('');
}

const subHtml = (s: NavSub, hash: string) => {
  const px = s.px ? `<img class="nv-px" src="${import.meta.env.BASE_URL}pixel/jogos/${s.px}.png" alt="" width="32" height="32" decoding="async" />` : '';
  return `<a class="mc-item nv-item" role="menuitem" href="${esc(s.href)}"${s.href === hash ? ' aria-current="page"' : ''}>
    <span class="mc-ico${px ? ' nv-tem-px' : ''}" aria-hidden="true">${s.icon}${px}</span>
    <span class="mc-txt"><b>${esc(s.titulo)}</b>${s.desc ? `<small>${esc(s.desc)}</small>` : ''}</span></a>`;
};

/** A lista de um item do topo. `hash` (a página atual, ex.: "#/top5") marca o destino em que a pessoa já está. */
export function menuTopoHtml(secoes: NavSecao[], hash = ''): string {
  return secoes
    .map(
      (s) =>
        `${s.titulo ? `<p class="nv-titulo">${esc(s.titulo)}</p>` : ''}<div class="nv-sec${s.tipo ? ` nv-${s.tipo}` : ''}">${s.itens.map((i) => subHtml(i, hash)).join('')}</div>`,
    )
    .join('');
}

/**
 * Liga as listas ao menu do topo (`nav`, redesenhado a cada rota): clicar num item com `data-menu` abre a lista
 * dele embaixo do item (em tela estreita, na largura da tela). Devolve a função que fecha.
 */
export function iniciarMenuTopo(nav: HTMLElement, o: { nick: () => string | null }): () => void {
  const menu = document.createElement('div');
  menu.className = 'mc nv';
  menu.id = 'menu-topo';
  menu.setAttribute('role', 'menu');
  menu.hidden = true;
  document.body.append(menu);
  let aberto: MenuId | null = null;
  /** A lista aberta veio de passar o mouse (e não de um clique): o clique seguinte no item não a fecha. */
  let porHover = false;

  const botao = () => (aberto ? nav.querySelector<HTMLElement>(`[data-menu="${aberto}"]`) : null);
  const itens = () => [...menu.querySelectorAll<HTMLElement>('.mc-item')];
  const posicionar = () => {
    const b = botao();
    if (!b) return;
    const r = b.getBoundingClientRect();
    const larg = document.documentElement.clientWidth;
    menu.style.top = `${Math.round(nav.getBoundingClientRect().bottom + 8)}px`;
    menu.style.left = `${Math.round(Math.max(8, Math.min(r.left, larg - menu.offsetWidth - 8)))}px`;
  };
  const fechar = (devolverFoco = false) => {
    if (!aberto) return;
    const b = botao();
    aberto = null;
    menu.hidden = true;
    nav.querySelectorAll('[data-menu]').forEach((el) => el.setAttribute('aria-expanded', 'false'));
    if (devolverFoco) b?.focus();
  };
  const abrir = (id: MenuId, focar: boolean) => {
    const [a, b] = location.hash.replace(/^#\/?/, '').split('?')[0].split('/');
    const item = navItems(a || undefined, b, { nick: o.nick() }).find((i) => i.menu === id);
    if (!item?.secoes) return;
    fechar();
    aberto = id;
    menu.dataset.menu = id;
    menu.setAttribute('aria-label', item.label);
    menu.innerHTML = menuTopoHtml(item.secoes, location.hash || '#/');
    menu.hidden = false;
    botao()?.setAttribute('aria-expanded', 'true');
    posicionar();
    if (focar) itens()[0]?.focus();
  };

  nav.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-menu]');
    // Ctrl/⌘/botão do meio: abre a página do item em outra aba, como qualquer link.
    if (!b || e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    const id = b.dataset.menu as MenuId;
    // `detail` 0 = "clique" do teclado (Enter): o foco vai para a lista.
    if (aberto === id && !porHover) fechar();
    else if (aberto !== id) abrir(id, e.detail === 0);
    porHover = false;
  });
  // Com mouse, passar por outro item troca a lista aberta (sem precisar clicar de novo).
  nav.addEventListener('pointerover', (e) => {
    if (!aberto || e.pointerType !== 'mouse') return;
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-menu]');
    if (b && b.dataset.menu !== aberto) {
      abrir(b.dataset.menu as MenuId, false);
      porHover = true;
    }
  });
  nav.addEventListener('scroll', () => posicionar(), { passive: true });
  menu.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('.mc-item')) fechar();
  });
  menu.addEventListener('keydown', (e) => {
    const l = itens();
    const i = l.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown') l[(i + 1) % l.length]?.focus();
    else if (e.key === 'ArrowUp') l[(i - 1 + l.length) % l.length]?.focus();
    else if (e.key === 'Home') l[0]?.focus();
    else if (e.key === 'End') l[l.length - 1]?.focus();
    else if (e.key === 'Tab') return fechar();
    else return;
    e.preventDefault();
  });
  document.addEventListener('pointerdown', (e) => {
    const t = e.target as Node;
    if (aberto && !menu.contains(t) && !(t instanceof Element && t.closest('[data-menu]'))) fechar();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && aberto) fechar(true);
  });
  window.addEventListener('hashchange', () => fechar());
  window.addEventListener('resize', () => posicionar());
  return () => fechar();
}
