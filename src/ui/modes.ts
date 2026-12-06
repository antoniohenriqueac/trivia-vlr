import { dailyNumber } from '../game/daily';
import { MAX_PALPITES } from '../game/jogador';
import { MAX_TENTATIVAS } from '../game/top5';
import { RODADAS_DIARIA } from '../game/maiormenor';
import { formatPoints } from '../game/scoring';
import type { Store } from '../game/storage';
import { esc } from './html';
import { onlineEnabled } from '../online/api';

/**
 * Cards dos jogos no hub (tela inicial). Para plugar um jogo novo, adicione um
 * item em MODES, uma rota em main.ts e o menu dele em ui/nav.ts.
 */
export interface GameMode {
  id: string;
  href: string;
  emoji: string;
  name: string;
  desc: string;
  /** Selo opcional, ex.: "Novo". */
  badge?: string;
  /** Matiz (0–360) do destaque do card. */
  hue: number;
  /** Modo do 1x1 deste jogo (botões "Ao vivo" e "Por link" no card). */
  live?: 'trivia' | 'jogador' | 'top5';
  /** Situação de hoje, ex.: "Hoje: 4/8" ou "Diária #5 disponível". */
  status: (store: Store, today: string) => string;
}

export const MODES: GameMode[] = [
  {
    id: 'trivia',
    href: '#/trivia',
    emoji: '🎯',
    name: 'Trivia',
    desc: 'Respostas raras valem mais. Diária, modo ilimitado, categorias e desafio 1x1.',
    hue: 352,
    live: 'trivia',
    status: (store, today) => {
      const rec = store.dailies[today];
      return rec ? `Hoje: ${formatPoints(rec.score)} pts ✓` : `Diária #${dailyNumber(today)} disponível`;
    },
  },
  {
    id: 'jogador',
    href: '#/jogador',
    emoji: '🕵️',
    name: 'Jogador do dia',
    desc: `Adivinhe o pro player secreto do VCT em até ${MAX_PALPITES} palpites.`,
    hue: 205,
    live: 'jogador',
    status: (store, today) => {
      const rec = store.jogador.dailies[today];
      if (rec) return `Hoje: ${rec.won ? rec.guesses.length : 'X'}/${MAX_PALPITES} ${rec.won ? '✓' : ''}`.trim();
      const n = store.jogador.daily?.key === today ? store.jogador.daily.guesses.length : 0;
      return n ? `Em andamento · ${n}/${MAX_PALPITES} palpites` : 'Jogador de hoje disponível';
    },
  },
  {
    id: 'top5',
    href: '#/top5',
    emoji: '🏆',
    name: 'Top 5',
    desc: `Coloque em ordem os 5 melhores de uma estatística do VCT em até ${MAX_TENTATIVAS} tentativas.`,
    hue: 42,
    live: 'top5',
    status: (store, today) => {
      const rec = store.top5.dailies[today];
      if (rec) return `Hoje: ${rec.won ? rec.guesses.length : 'X'}/${MAX_TENTATIVAS} ${rec.won ? '✓' : ''}`.trim();
      const n = store.top5.daily?.key === today ? store.top5.daily.guesses.length : 0;
      return n ? `Em andamento · ${n}/${MAX_TENTATIVAS} tentativas` : 'Top 5 de hoje disponível';
    },
  },
  {
    id: 'maior-menor',
    href: '#/maior-ou-menor',
    emoji: '📈',
    name: 'Maior ou menor',
    desc: `Quem teve o número maior? ${RODADAS_DIARIA} comparações de estatísticas do VCT — errou, acabou.`,
    badge: 'Novo',
    hue: 150,
    status: (store, today) => {
      const rec = store.maiorMenor.dailies[today];
      if (rec) return `Hoje: ${rec.score}/${RODADAS_DIARIA} ✓`;
      const n = store.maiorMenor.daily?.key === today ? store.maiorMenor.daily.palpites.length : 0;
      return n ? `Em andamento · ${n}/${RODADAS_DIARIA}` : 'Sequência de hoje disponível';
    },
  },
];

/**
 * Modo streamer: card à parte (não é um jogo diário, então fica fora de MODES e
 * do menu por jogo). Leva ao lobby #/stream; o apelido é pedido lá, na hora de
 * criar a sala, igual ao 1x1. Os links #/palpite e #/overlay são do streamer
 * para o chat/OBS e não aparecem aqui.
 */
export const STREAM_MODE = {
  id: 'stream',
  href: '#/stream',
  emoji: '🎥',
  name: 'Modo streamer',
  desc: 'Jogue a Trivia com o seu chat ao vivo: a galera palpita pelo celular e você trava a resposta.',
  badge: 'Beta',
  status: 'Para a sua live · overlay para o OBS',
  hue: 275,
} as const;

/**
 * Modo Mapas (beta, estilo GeoGuessr): card à parte como o do streamer. As posições
 * (gabarito) ficam no servidor, então o card só aparece com a API ativa.
 */
export const MAPAS_MODE = {
  id: 'mapas',
  href: '#/mapas',
  emoji: '🗺️',
  name: 'Mapas',
  desc: 'Dois jogos: ache no minimapa onde a foto foi tirada (Fotos) ou onde fica o spot pelo nome (Callouts).',
  badge: 'Beta',
  status: 'Fotos ou Callouts em 3 dificuldades · diário com ranking, 1x1 e chat',
  hue: 182,
} as const;

/** Situação do diário de mapas no card do hub. */
function mapasStatus(store: Store, today: string): string {
  const rec = store.mapas.dailies[today];
  return rec ? `Diário de hoje: ${formatPoints(rec.score)} pts ✓ · solo à vontade` : MAPAS_MODE.status;
}

function wideCard(m: typeof STREAM_MODE | typeof MAPAS_MODE, status: string = m.status): string {
  return `<div class="mode-wrap mode-wide" style="--hue:${m.hue}"><a class="mode" href="${esc(m.href)}" data-mode="${m.id}">
      <span class="mode-emoji" aria-hidden="true">${m.emoji}</span>
      <span class="mode-body">
        <span class="mode-name">${esc(m.name)} <span class="mode-badge">${esc(m.badge)}</span></span>
        <span class="mode-desc">${esc(m.desc)}</span>
        <span class="mode-status">${esc(status)}</span>
      </span>
      <span class="mode-go" aria-hidden="true">→</span>
    </a></div>`;
}

export function modesMenu(store: Store, today: string): string {
  const live = onlineEnabled();
  const cards = MODES.map(
    (m) => `<div class="mode-wrap" style="--hue:${m.hue}"><a class="mode" href="${esc(m.href)}">
      <span class="mode-emoji" aria-hidden="true">${m.emoji}</span>
      <span class="mode-body">
        <span class="mode-name">${esc(m.name)}${m.badge ? ` <span class="mode-badge">${esc(m.badge)}</span>` : ''}</span>
        <span class="mode-desc">${esc(m.desc)}</span>
        <span class="mode-status">${esc(m.status(store, today))}</span>
      </span>
      <span class="mode-go" aria-hidden="true">→</span>
    </a>${
      live && m.live
        ? `<div class="mode-duels"><span class="mode-duels-label">Desafiar 1x1</span>
            <a class="mode-duel" href="#/1x1/novo/${m.live}" aria-label="Desafiar alguém no 1x1 ao vivo de ${esc(m.name)}">⚔️ Ao vivo</a>
            <a class="mode-duel" href="#/1x1/novo/${m.live}/link" aria-label="Desafiar alguém por link no ${esc(m.name)} (cada um joga quando puder)">⏳ Por link</a></div>`
        : ''
    }</div>`,
  ).join('');
  return `<nav class="modes" aria-label="Jogos">${cards}${live ? wideCard(MAPAS_MODE, mapasStatus(store, today)) + wideCard(STREAM_MODE) : ''}</nav>`;
}
