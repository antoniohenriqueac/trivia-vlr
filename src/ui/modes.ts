import { dailyNumber } from '../game/daily';
import { MAX_PALPITES } from '../game/jogador';
import { MAX_TENTATIVAS } from '../game/top5';
import { RODADAS_DIARIA } from '../game/maiormenor';
import { MAX_ERROS } from '../game/conexoes';
import { MAX_PALPITES_TRAJ } from '../game/trajetoria';
import { MAX_PALPITES_AG } from '../game/agente';
import { MAX_PALPITES_HAB } from '../game/habilidade';
import { MAX_PALPITES_ARMA } from '../game/arma';
import { MAX_PALPITES_FRASE } from '../game/frase';
import { MAX_TENTATIVAS_RK } from '../game/rankingdia';
import { CARTAS_FLASH, MAX_OLHADAS } from '../game/flash';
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
  /** Modo do 1x1 deste jogo (botões "Ao vivo" e "Offline" no card). */
  live?: 'trivia' | 'jogador' | 'top5' | 'mapas';
  /**
   * Para onde o card leva, quando não é a tela inicial do jogo (`href`): a Trivia abre direto a diária,
   * sem passar pela tela inicial dela.
   */
  direto?: string;
  /** Situação de hoje, ex.: "Hoje: 4/8" ou "Diária #5 disponível". */
  status: (store: Store, today: string) => string;
}

/** Ordem dos cards na página inicial: Conexões e Flash em destaque, depois a ordem de MODES. O menu do topo segue a mesma. */
const DESTAQUE = ['conexoes', 'flash'];
export const ordemDoHub = (): GameMode[] => [...MODES].sort((a, b) => (DESTAQUE.indexOf(a.id) + 1 || 99) - (DESTAQUE.indexOf(b.id) + 1 || 99));

export const MODES: GameMode[] = [
  {
    id: 'trivia',
    href: '#/trivia',
    direto: '#/diaria',
    emoji: '🎯',
    name: 'Trivia',
    desc: 'Respostas raras valem mais. Diária, modo livre e categorias.',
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
    hue: 150,
    status: (store, today) => {
      const rec = store.maiorMenor.dailies[today];
      if (rec) return `Hoje: ${rec.score}/${RODADAS_DIARIA} ✓`;
      const n = store.maiorMenor.daily?.key === today ? store.maiorMenor.daily.palpites.length : 0;
      return n ? `Em andamento · ${n}/${RODADAS_DIARIA}` : 'Sequência de hoje disponível';
    },
  },
  {
    id: 'linha-do-tempo',
    href: '#/linha-do-tempo',
    emoji: '⏳',
    name: 'Linha do tempo',
    desc: `O que veio primeiro? Ordene 5 lançamentos e finais do VALORANT em até ${MAX_TENTATIVAS} tentativas.`,
    badge: 'Novo',
    hue: 28,
    status: (store, today) => {
      const rec = store.linha.dailies[today];
      if (rec) return `Hoje: ${rec.won ? rec.guesses.length : 'X'}/${MAX_TENTATIVAS} ${rec.won ? '✓' : ''}`.trim();
      const n = store.linha.daily?.key === today ? store.linha.daily.guesses.length : 0;
      return n ? `Em andamento · ${n}/${MAX_TENTATIVAS} tentativas` : 'Linha do tempo de hoje disponível';
    },
  },
  {
    id: 'conexoes',
    href: '#/conexoes',
    emoji: '🧩',
    name: 'Conexões',
    desc: `16 nomes, 4 grupos de 4. Ache o que eles têm em comum errando no máximo ${MAX_ERROS} vezes.`,
    badge: 'Novo',
    hue: 262,
    status: (store, today) => {
      const rec = store.conexoes.dailies[today];
      if (rec) return rec.won ? `Hoje: fechou o quadro ✓` : 'Hoje: não fechou o quadro';
      const n = store.conexoes.daily?.key === today ? store.conexoes.daily.guesses.length : 0;
      return n ? `Em andamento · ${n} palpite${n === 1 ? '' : 's'}` : 'Quadro de hoje disponível';
    },
  },
  {
    id: 'trajetoria',
    href: '#/trajetoria',
    emoji: '🧳',
    name: 'Trajetória',
    desc: `De quem é essa carreira? Adivinhe o pro player pelos times em que jogou, em até ${MAX_PALPITES_TRAJ} palpites.`,
    badge: 'Novo',
    hue: 320,
    status: (store, today) => {
      const rec = store.trajetoria.dailies[today];
      if (rec) return `Hoje: ${rec.won ? rec.guesses.length : 'X'}/${MAX_PALPITES_TRAJ} ${rec.won ? '✓' : ''}`.trim();
      const n = store.trajetoria.daily?.key === today ? store.trajetoria.daily.guesses.length : 0;
      return n ? `Em andamento · ${n}/${MAX_PALPITES_TRAJ} palpites` : 'Trajetória de hoje disponível';
    },
  },
  {
    id: 'agente',
    href: '#/agente',
    emoji: '🧑‍🚀',
    name: 'Agente do dia',
    desc: `Quem é o agente secreto? Função, gênero, origem e ano de lançamento dão as pistas, em até ${MAX_PALPITES_AG} palpites.`,
    badge: 'Novo',
    hue: 200,
    status: (store, today) => {
      const rec = store.agente.dailies[today];
      if (rec) return `Hoje: ${rec.won ? rec.guesses.length : 'X'}/${MAX_PALPITES_AG} ${rec.won ? '✓' : ''}`.trim();
      const n = store.agente.daily?.key === today ? store.agente.daily.guesses.length : 0;
      return n ? `Em andamento · ${n}/${MAX_PALPITES_AG} palpites` : 'Agente de hoje disponível';
    },
  },
  {
    id: 'habilidade',
    href: '#/habilidade',
    emoji: '✨',
    name: 'Habilidade do dia',
    desc: `A descrição de uma habilidade, com quase tudo escondido: de qual agente ela é? ${MAX_PALPITES_HAB} palpites e um bônus.`,
    badge: 'Novo',
    hue: 290,
    status: (store, today) => {
      const rec = store.habilidade.dailies[today];
      if (rec) return `Hoje: ${rec.won ? rec.guesses.length : 'X'}/${MAX_PALPITES_HAB} ${rec.won ? '✓' : ''}`.trim();
      const n = store.habilidade.daily?.key === today ? store.habilidade.daily.guesses.length : 0;
      return n ? `Em andamento · ${n}/${MAX_PALPITES_HAB} palpites` : 'Habilidade de hoje disponível';
    },
  },
  {
    id: 'arma',
    href: '#/arma',
    emoji: '🔫',
    name: 'Arma do dia',
    desc: `Qual é a arma secreta? Tipo, preço, dano, cadência, pente e disparo dão as pistas, em até ${MAX_PALPITES_ARMA} palpites.`,
    badge: 'Novo',
    hue: 25,
    status: (store, today) => {
      const rec = store.arma.dailies[today];
      if (rec) return `Hoje: ${rec.won ? rec.guesses.length : 'X'}/${MAX_PALPITES_ARMA} ${rec.won ? '✓' : ''}`.trim();
      const n = store.arma.daily?.key === today ? store.arma.daily.guesses.length : 0;
      return n ? `Em andamento · ${n}/${MAX_PALPITES_ARMA} palpites` : 'Arma de hoje disponível';
    },
  },
  {
    id: 'frase',
    href: '#/frase',
    emoji: '💬',
    name: 'Frase do dia',
    desc: `Uma fala de agente, do jogo: quem disse? ${MAX_PALPITES_FRASE} palpites e um bônus pela situação da fala.`,
    badge: 'Novo',
    hue: 160,
    status: (store, today) => {
      const rec = store.frase.dailies[today];
      if (rec) return `Hoje: ${rec.won ? rec.guesses.length : 'X'}/${MAX_PALPITES_FRASE} ${rec.won ? '✓' : ''}`.trim();
      const n = store.frase.daily?.key === today ? store.frase.daily.guesses.length : 0;
      return n ? `Em andamento · ${n}/${MAX_PALPITES_FRASE} palpites` : 'Frase de hoje disponível';
    },
  },
  {
    id: 'ranking-do-dia',
    href: '#/ranking-do-dia',
    emoji: '📊',
    name: 'Ranking do dia',
    desc: `Top 5 de uma estatística do VCT, mas com 12 nomes na mesa: ache os 5 certos e a ordem, em ${MAX_TENTATIVAS_RK} tentativas.`,
    badge: 'Novo',
    hue: 105,
    status: (store, today) => {
      const rec = store.rankingDia.dailies[today];
      if (rec) return `Hoje: ${rec.won ? rec.guesses.length : 'X'}/${MAX_TENTATIVAS_RK} ${rec.won ? '✓' : ''}`.trim();
      const n = store.rankingDia.daily?.key === today ? store.rankingDia.daily.guesses.length : 0;
      return n ? `Em andamento · ${n}/${MAX_TENTATIVAS_RK} tentativas` : 'Ranking de hoje disponível';
    },
  },
  {
    id: 'flash',
    href: '#/flash',
    emoji: '⚡',
    name: 'Flash',
    desc: `A foto pisca por 0,1 s: que mapa é esse? ${CARTAS_FLASH} cartas por dia, ${MAX_OLHADAS} olhadas em cada uma.`,
    badge: 'Novo',
    hue: 52,
    status: (store, today) => {
      const rec = store.flash.dailies[today];
      if (rec) return `Hoje: ${rec.acertos}/${CARTAS_FLASH} mapas ✓`;
      const d = store.flash.daily?.key === today ? store.flash.daily : null;
      // Cartas em que já houve jogada (o mapa certo não fica no navegador, então não dá para saber quantas fecharam).
      const n = d ? d.jogadas.filter((c) => c.length).length : 0;
      return d && (n || d.vistas) ? `Em andamento · ${n}/${CARTAS_FLASH} cartas` : 'Cartas de hoje disponíveis';
    },
  },
];

/**
 * Modo streamer: card à parte (não é um jogo diário, então fica fora de MODES e
 * do menu por jogo). Leva ao Campeonato (#/torneio), a página padrão do modo streamer; as abas do
 * topo levam ao coop (#/stream), x1, subathon e Mapas no chat. Os links #/palpite e #/overlay são do streamer
 * para o chat/OBS e não aparecem aqui.
 */
export const STREAM_MODE = {
  id: 'stream',
  href: '#/torneio',
  emoji: '🎥',
  name: 'Modo streamer',
  desc: 'Campeonato mata-mata da galera, ao vivo, e jogos com o seu chat: coop, x1, subathon e Mapas.',
  badge: 'Beta',
  status: 'Para a sua live · overlay para o OBS',
  cta: 'Abrir',
  hue: 275,
} as const;

/**
 * Modo Mapas (estilo GeoGuessr). As posições (gabarito) ficam no servidor, então o card só
 * aparece com a API ativa. Tem 1x1 (ao vivo e por link) como os outros jogos.
 */
export const MAPAS_MODE = {
  id: 'mapas',
  href: '#/mapas',
  emoji: '🗺️',
  name: 'Mapas',
  desc: 'Ache no minimapa onde a foto foi tirada (Fotos) ou onde fica o lugar pelo nome (Lugares).',
  badge: 'Novo',
  status: 'Diário com ranking · 3 dificuldades',
  hue: 182,
  live: 'mapas',
} as const;

/**
 * Dustline Rally: jogo de rally à parte (não é diário nem de Valorant). É uma página estática em public/rally/,
 * fora do app: roda sem a API e guarda o progresso no navegador. O card fica sempre no fim da lista.
 */
export const RALLY_MODE = {
  id: 'rally',
  href: `${import.meta.env.BASE_URL}rally/`,
  emoji: '🏁',
  name: 'Dustline Rally',
  desc: 'Jogo de rally para relaxar: 7 países, 21 especiais e 6 carros para comprar na garagem.',
  badge: 'Novo',
  status: 'Sem limite · progresso salvo no navegador',
  cta: 'Pilotar',
  hue: 18,
} as const;

/** Situação do diário de mapas no card do hub. */
function mapasStatus(store: Store, today: string): string {
  const rec = store.mapas.dailies[today];
  return rec ? `Diário de hoje: ${formatPoints(rec.score)} pts ✓` : MAPAS_MODE.status;
}

interface Card {
  id: string;
  href: string;
  emoji: string;
  name: string;
  desc: string;
  badge?: string;
  hue: number;
  live?: GameMode['live'];
  direto?: string;
  status: string;
  /** Texto do botão do card; sem ele, sai da situação de hoje (Jogar / Continuar / Ver resultado). */
  cta?: string;
}

/** Botão principal do card: deixa claro que clicar no card abre o jogo (o diário). */
export function ctaLabel(m: Pick<Card, 'status' | 'cta'>): string {
  if (m.cta) return m.cta;
  // Diária de hoje terminada, vencida (✓) ou não ("Hoje: X/8"): clicar mostra o resultado.
  if (m.status.includes('✓') || m.status.startsWith('Hoje:')) return 'Ver resultado';
  if (m.status.startsWith('Em andamento')) return 'Continuar';
  return 'Jogar';
}

/** Card de um jogo no hub; com a API ativa e 1x1 no jogo, ganha a barra "Desafiar 1x1". */
function cardHtml(m: Card, live: boolean): string {
  return `<div class="mode-wrap" style="--hue:${m.hue}"><a class="mode" href="${esc(m.direto ?? m.href)}" data-mode="${m.id}">
      <span class="mode-emoji" aria-hidden="true">${m.emoji}<img class="mode-px" src="${import.meta.env.BASE_URL}pixel/jogos/${m.id}.png" alt="" width="64" height="64" loading="lazy" decoding="async" /></span>
      <span class="mode-body">
        <span class="mode-name">${esc(m.name)}${m.badge ? ` <span class="mode-badge">${esc(m.badge)}</span>` : ''}</span>
        <span class="mode-desc">${esc(m.desc)}</span>
        <span class="mode-status">${esc(m.status)}</span>
      </span>
      <span class="mode-cta" aria-hidden="true">${esc(ctaLabel(m))} <span class="mode-cta-seta">▶</span></span>
    </a>${
      live && m.live
        ? `<div class="mode-duels"><span class="mode-duels-label">Desafiar 1x1</span>
            <a class="mode-duel" href="#/1x1/novo/${m.live}" aria-label="Desafiar alguém no 1x1 ao vivo de ${esc(m.name)}">⚔️ Ao vivo</a>
            <a class="mode-duel" href="#/1x1/novo/${m.live}/link" aria-label="Desafiar alguém offline no ${esc(m.name)} (cada um joga quando puder)">⏳ Offline</a></div>`
        : ''
    }</div>`;
}

/** Os jogos do hub, todos do mesmo tamanho: com a API ativa, o Mapas primeiro, os diários, o Modo streamer e, no fim, o Dustline Rally. */
export function modesMenu(store: Store, today: string): string {
  const live = onlineEnabled();
  // Conexões e Flash vêm logo depois do Mapas, na frente dos outros.
  const ordem = ordemDoHub();
  const cards: Card[] = ordem.map((m) => ({ ...m, status: m.status(store, today) }));
  // Com a API: o Mapas abre a lista e o Modo streamer fecha.
  if (live) {
    cards.unshift({ ...MAPAS_MODE, status: mapasStatus(store, today) });
    cards.push({ ...STREAM_MODE });
  }
  cards.push({ ...RALLY_MODE });
  return `<nav class="modes modes-hub" aria-label="Jogos">${cards.map((c) => cardHtml(c, live)).join('')}</nav>`;
}
