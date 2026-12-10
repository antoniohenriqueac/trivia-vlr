import { esc } from './html';

/**
 * Navegação em dois níveis, para o topo não mudar conforme a página:
 *
 * 1. Menu do topo (`navItems`): SEMPRE os mesmos itens (em tela larga, uma linha própria de ícones abaixo da marca) — Jogos, Ranked, Ranking, 1x1, Streamer, Stats e ajuda —
 *    e só um marcado (a seção em que a pessoa está; dentro de qualquer jogo, "Jogos").
 * 2. Barra do jogo (`subnavItems`): só aparece dentro de um jogo, logo abaixo do topo, com o nome do
 *    jogo e as páginas dele (ex.: Trivia → Início, Diária, Ilimitado, Arquivo). O Ranked também tem a sua
 *    (Jogar, Ligas), para não se misturar com o Ranking das diárias.
 */
export type GameId = 'trivia' | 'jogador' | 'top5' | 'maior-menor' | 'mapas';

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
    case 'mapas':
      return 'mapas';
    default:
      return null;
  }
}

const GAME_NAME: Record<GameId, string> = {
  trivia: 'Trivia',
  jogador: 'Jogador do dia',
  top5: 'Top 5',
  'maior-menor': 'Maior ou menor',
  mapas: 'Mapas',
};
const GAME_EMOJI: Record<GameId, string> = {
  trivia: '🎯',
  jogador: '🕵️',
  top5: '🏆',
  'maior-menor': '📈',
  mapas: '🗺️',
};
const GAME_HOME: Record<GameId, string> = {
  trivia: '#/trivia',
  jogador: '#/jogador',
  top5: '#/top5',
  'maior-menor': '#/maior-ou-menor',
  mapas: '#/mapas',
};

/** Menu do topo: sempre os mesmos itens; só a seção atual marcada. */
export function navItems(a: string | undefined, _b?: string): NavItem[] {
  const game = gameOfRoute(a);
  const umX1 = a === '1x1' || a === 'desafio';
  return [
    { href: '#/', label: 'Jogos', icon: '🎮', aria: 'Todos os jogos', current: !umX1 && (!a || game !== null) },
    // Ranked (elo, Ferro a Radiante) ≠ Ranking (pontos das diárias): itens separados e com cara diferente.
    { href: '#/ranked', label: 'Competitivo', icon: '🏅', aria: 'Competitivo: partidas valendo elo', current: a === 'ranked', cls: 'nav-ranked' },
    { href: '#/ranking', label: 'Ranking', icon: '🏆', aria: 'Ranking das diárias', current: a === 'ranking' },
    // 1x1: o ao vivo (#/1x1) e o desafio por link da Trivia (#/desafio).
    { href: '#/1x1', label: '1x1', icon: '⚔️', aria: 'Desafio 1x1', current: umX1 },
    { href: '#/stream', label: 'Streamer', icon: '🎥', aria: 'Modo streamer', current: a === 'stream' || a === 'subathon' || a === 'streamer-vs-chat' },
    { href: '#/estatisticas', label: 'Stats', icon: '📊', current: a === 'estatisticas' },
    { href: '#/como-jogar', label: '?', icon: '❓', largo: 'Ajuda', aria: 'Como jogar', current: a === 'como-jogar' },
  ];
}

export interface Subnav {
  game: GameId | 'ranked';
  nome: string;
  emoji: string;
  home: string;
  items: NavItem[];
}

/** Barra do jogo (abaixo do topo): o nome do jogo e as páginas dele. `null` fora de um jogo e no desafio por link. */
export function subnavItems(a: string | undefined, b?: string): Subnav | null {
  if (a === 'ranked') {
    return {
      game: 'ranked',
      nome: 'Competitivo',
      emoji: '🏅',
      home: '#/ranked',
      items: [
        { href: '#/ranked', label: 'Jogar', aria: 'Competitivo: jogar', current: b !== 'ligas' },
        { href: '#/ranked/ligas', label: 'Ligas', aria: 'Competitivo: ranking de cada liga', current: b === 'ligas' },
      ],
    };
  }
  const game = gameOfRoute(a);
  if (!game || a === 'desafio') return null;
  let items: NavItem[];
  if (game === 'trivia') {
    items = [
      { href: '#/trivia', label: 'Início', aria: 'Trivia: início', current: a === 'trivia' || a === 'categoria' },
      { href: '#/diaria', label: 'Diária', aria: 'Trivia: diária', current: a === 'diaria' },
      { href: '#/ilimitado', label: 'Ilimitado', aria: 'Trivia: ilimitado', current: a === 'ilimitado' },
      { href: '#/arquivo', label: 'Arquivo', aria: 'Trivia: arquivo', current: a === 'arquivo' },
    ];
  } else if (game === 'mapas') {
    items = [
      { href: '#/mapas', label: 'Jogar', aria: 'Mapas: escolher o jogo', current: !b || b === 'fotos' || b === 'callouts' },
      { href: '#/mapas/diario', label: 'Diário', aria: 'Mapas: diário', current: b === 'diario' },
      { href: '#/mapas/chat', label: 'No chat', aria: 'Mapas no chat da live', current: b === 'chat' },
    ];
  } else {
    const base = GAME_HOME[game];
    items = [
      { href: base, label: 'Diário', aria: `${GAME_NAME[game]}: diário`, current: !b },
      { href: `${base}/livre`, label: 'Modo livre', aria: `${GAME_NAME[game]}: modo livre`, current: b === 'livre' },
    ];
  }
  return { game, nome: GAME_NAME[game], emoji: GAME_EMOJI[game], home: GAME_HOME[game], items };
}

const linkHtml = (i: NavItem) => {
  const txt = i.icon
    ? `<span class="nav-ico" aria-hidden="true">${i.icon}</span><span class="nav-txt"${i.largo ? ` data-largo="${esc(i.largo)}"` : ''}>${esc(i.label)}</span>`
    : esc(i.label);
  return `<a href="${esc(i.href)}"${i.cls ? ` class="${i.cls}"` : ''}${i.aria ? ` aria-label="${esc(i.aria)}"` : ''}${
    i.current ? ' aria-current="page"' : ''
  }>${txt}</a>`;
};

export function navHtml(a: string | undefined, b?: string): string {
  return navItems(a, b).map(linkHtml).join('');
}

/** HTML da barra do jogo ('' fora de um jogo). */
export function subnavHtml(a: string | undefined, b?: string): string {
  const s = subnavItems(a, b);
  if (!s) return '';
  return `<div class="subnav-in">
      <a class="subnav-jogo" href="${esc(s.home)}"><span aria-hidden="true">${s.emoji}</span> ${esc(s.nome)}</a>
      <span class="subnav-links">${s.items.map(linkHtml).join('')}</span>
    </div>`;
}

/** Nome do jogo da rota, para o rótulo do menu. */
export const gameName = (a: string | undefined) => {
  const g = gameOfRoute(a);
  return g ? GAME_NAME[g] : 'Principal';
};
