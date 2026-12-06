import { esc } from './html';

/**
 * Menu do topo. O site é um hub de jogos: fora de um jogo o menu mostra só o
 * que é geral (Jogos, Ranking, 1x1, Mapas, Streamer, Stats, ajuda); dentro de um jogo, mostra "Jogos" (volta
 * ao hub) e somente os links daquele jogo.
 */
export type GameId = 'trivia' | 'jogador' | 'top5' | 'maior-menor';

export interface NavItem {
  href: string;
  label: string;
  /** Rótulo acessível quando o texto é só um símbolo. */
  aria?: string;
  current?: boolean;
  /** Classe extra (ex.: o link de voltar ao hub). */
  cls?: string;
}

/** A qual jogo pertence a rota (primeiro segmento do hash)? `null` = área geral do hub. */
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
    default:
      return null;
  }
}

const GAME_NAME: Record<GameId, string> = {
  trivia: 'Trivia',
  jogador: 'Jogador do dia',
  top5: 'Top 5',
  'maior-menor': 'Maior ou menor',
};
const GAME_BASE: Record<Exclude<GameId, 'trivia'>, string> = {
  jogador: '#/jogador',
  top5: '#/top5',
  'maior-menor': '#/maior-ou-menor',
};

export function navItems(a: string | undefined, b?: string): NavItem[] {
  const game = gameOfRoute(a);
  const geral: NavItem[] = [
    { href: '#/ranking', label: 'Ranking', current: a === 'ranking' },
    // 1x1: o ao vivo (#/1x1) e, na Trivia, o desafio por link (#/desafio) que continua como alternativa sem ser ao vivo.
    { href: '#/1x1', label: '1x1', aria: 'Desafio 1x1 ao vivo', current: a === '1x1' || a === 'desafio' },
    { href: '#/mapas', label: 'Mapas', aria: 'Mapas (beta)', current: a === 'mapas' },
    { href: '#/stream', label: 'Streamer', aria: 'Modo streamer', current: a === 'stream' || a === 'subathon' || a === 'streamer-vs-chat' },
    { href: '#/estatisticas', label: 'Stats', current: a === 'estatisticas' },
    { href: '#/como-jogar', label: '?', aria: 'Como jogar', current: a === 'como-jogar' },
  ];
  if (!game) return [{ href: '#/', label: 'Jogos', current: !a, cls: 'nav-hub' }, ...geral];
  const hub: NavItem = { href: '#/', label: '‹ Jogos', aria: 'Todos os jogos', cls: 'nav-hub' };
  if (game === 'trivia') {
    return [
      hub,
      { href: '#/trivia', label: 'Trivia', current: a === 'trivia' || a === 'categoria' },
      { href: '#/diaria', label: 'Diária', current: a === 'diaria' },
      { href: '#/ilimitado', label: 'Ilimitado', current: a === 'ilimitado' },
      { href: '#/arquivo', label: 'Arquivo', current: a === 'arquivo' },
      ...geral,
    ];
  }
  const base = GAME_BASE[game];
  return [
    hub,
    { href: base, label: 'Diário', aria: `${GAME_NAME[game]}: diário`, current: !b },
    { href: `${base}/livre`, label: 'Modo livre', aria: `${GAME_NAME[game]}: modo livre`, current: b === 'livre' },
    ...geral,
  ];
}

export function navHtml(a: string | undefined, b?: string): string {
  return navItems(a, b)
    .map(
      (i) =>
        `<a href="${esc(i.href)}"${i.cls ? ` class="${i.cls}"` : ''}${i.aria ? ` aria-label="${esc(i.aria)}"` : ''}${
          i.current ? ' aria-current="page"' : ''
        }>${esc(i.label)}</a>`,
    )
    .join('');
}

/** Nome do jogo da rota, para o rótulo do menu. */
export const gameName = (a: string | undefined) => {
  const g = gameOfRoute(a);
  return g ? GAME_NAME[g] : 'Principal';
};
