import { esc } from './html';

/**
 * Menu do topo (`navItems`): SEMPRE os mesmos itens (em tela larga, com o ícone em cima do nome) — Jogos,
 * Competitivo, Passe de Batalha, Ranking, 1x1, Streamer, Stats e ajuda — e só um marcado (a seção em que a pessoa está;
 * dentro de qualquer jogo, "Jogos"). As páginas de cada jogo (diária, modo livre, arquivo…) ficam nos
 * botões da própria tela do jogo: não há barra do jogo abaixo do topo.
 */
export type GameId = 'trivia' | 'jogador' | 'top5' | 'maior-menor' | 'linha-do-tempo' | 'conexoes' | 'trajetoria' | 'flash' | 'mapas';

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
    case 'linha-do-tempo':
      return 'linha-do-tempo';
    case 'conexoes':
      return 'conexoes';
    case 'trajetoria':
      return 'trajetoria';
    case 'flash':
      return 'flash';
    case 'mapas':
      return 'mapas';
    default:
      return null;
  }
}

/** Menu do topo: sempre os mesmos itens; só a seção atual marcada. */
export function navItems(a: string | undefined, _b?: string): NavItem[] {
  const game = gameOfRoute(a);
  const umX1 = a === '1x1' || a === 'desafio';
  return [
    { href: '#/', label: 'Jogos', icon: '🎮', aria: 'Todos os jogos', current: !umX1 && (!a || game !== null) },
    // Ranked (elo, Ferro a Radiante) ≠ Ranking (pontos das diárias): itens separados e com cara diferente.
    { href: '#/ranked', label: 'Competitivo', icon: '🏅', aria: 'Competitivo: partidas valendo elo', current: a === 'ranked', cls: 'nav-ranked' },
    { href: '#/passe', label: 'Passe', icon: '🎟️', largo: 'Passe de Batalha', aria: 'Passe de Batalha: missões e prêmios para o avatar', current: a === 'passe' },
    { href: '#/ranking', label: 'Ranking', icon: '🏆', aria: 'Ranking das diárias', current: a === 'ranking' },
    // 1x1: o ao vivo (#/1x1) e o desafio por link da Trivia (#/desafio).
    { href: '#/1x1', label: '1x1', icon: '⚔️', aria: 'Desafio 1x1', current: umX1 },
    { href: '#/torneio', label: 'Streamer', icon: '🎥', aria: 'Modo streamer', current: a === 'stream' || a === 'subathon' || a === 'streamer-vs-chat' || a === 'torneio' || a === 'royale' },
    { href: '#/estatisticas', label: 'Stats', icon: '📊', current: a === 'estatisticas' },
    { href: '#/como-jogar', label: '?', icon: '❓', largo: 'Ajuda', aria: 'Como jogar', current: a === 'como-jogar' },
  ];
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
