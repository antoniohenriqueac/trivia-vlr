import { dailyNumber, formatDateBR } from './daily';
import { MAX_POINTS_PER_GAME, MISS_EMOJI, formatPoints, tierFor } from './scoring';
import type { GameRecord } from './storage';

export const SITE_URL = 'https://triviavlr.com.br/';

/**
 * Texto de compartilhamento SEM spoiler: pontuação, acertos, faixas
 * (quadradinhos coloridos) e data/modo. Nunca inclui respostas nem perguntas.
 */
export function shareText(rec: GameRecord, categoryName?: string): string {
  const squares = rec.results
    .map((r) => (r.answerId && r.rarity !== null ? tierFor(r.rarity).emoji : MISS_EMOJI))
    .join('');
  const hits = rec.results.filter((r) => r.answerId).length;
  const hints = rec.results.filter((r) => r.usedHint).length;
  const legend = rec.results.filter((r) => r.answerId && r.rarity !== null && tierFor(r.rarity).id === 'lendaria').length;

  let title: string;
  if (rec.mode === 'diaria') title = `Trivia VLR #${dailyNumber(rec.key)} · ${formatDateBR(rec.key)}`;
  else if (rec.mode === 'arquivo') title = `Trivia VLR #${dailyNumber(rec.key)} (arquivo) · ${formatDateBR(rec.key)}`;
  else if (rec.mode === 'categoria') title = `Trivia VLR · ${categoryName ?? rec.key}`;
  else if (rec.mode === 'desafio') title = 'Trivia VLR · Desafio 1x1';
  else title = 'Trivia VLR · Ilimitado';

  const extras = [`${hits}/${rec.results.length} acertos`];
  if (legend) extras.push(`${legend} lendária${legend > 1 ? 's' : ''}`);
  if (hints) extras.push(`💡${hints}`);

  return [
    title,
    `🎯 ${formatPoints(rec.score)} / ${formatPoints(MAX_POINTS_PER_GAME)}`,
    squares,
    extras.join(' · '),
    SITE_URL,
  ].join('\n');
}

/** Card do modo "Jogador do dia": tentativas e grade de quadradinhos — nunca o nome do jogador. */
export function shareJogadorText(opts: {
  mode: 'diaria' | 'livre';
  key: string;
  won: boolean;
  guesses: number;
  max: number;
  grid: string;
}): string {
  const title =
    opts.mode === 'diaria'
      ? `Trivia VLR · Jogador do dia #${dailyNumber(opts.key)} · ${formatDateBR(opts.key)}`
      : 'Trivia VLR · Jogador do dia (modo livre)';
  return [title, `🎯 ${opts.won ? opts.guesses : 'X'}/${opts.max}`, opts.grid, `${SITE_URL}#/jogador`].join('\n');
}

/** Card do modo "Top 5": tentativas e quadradinhos — nunca os nomes nem a pergunta. */
export function shareTop5Text(opts: {
  mode: 'diaria' | 'livre';
  key: string;
  won: boolean;
  guesses: number;
  max: number;
  grid: string;
}): string {
  const title =
    opts.mode === 'diaria'
      ? `Trivia VLR · Top 5 #${dailyNumber(opts.key)} · ${formatDateBR(opts.key)}`
      : 'Trivia VLR · Top 5 (modo livre)';
  return [title, `🏆 ${opts.won ? opts.guesses : 'X'}/${opts.max}`, opts.grid, `${SITE_URL}#/top5`].join('\n');
}

/** Card do modo "Maior ou menor": acertos e quadradinhos — nunca os nomes nem o tema. */
export function shareMMText(opts: { mode: 'diaria' | 'livre'; key: string; score: number; max: number; grid: string }): string {
  const diaria = opts.mode === 'diaria';
  const title = diaria
    ? `Trivia VLR · Maior ou menor #${dailyNumber(opts.key)} · ${formatDateBR(opts.key)}`
    : 'Trivia VLR · Maior ou menor (modo livre)';
  const placar = diaria ? `📈 ${opts.score}/${opts.max}` : `📈 ${opts.score} seguido${opts.score === 1 ? '' : 's'}`;
  return [title, placar, opts.grid, `${SITE_URL}#/maior-ou-menor`].filter(Boolean).join('\n');
}

/** Card do diário de mapas: pontos e um quadradinho por rodada (🟩 ≥ 900, 🟨 ≥ 500, 🟧 > 0, 🟥 0), sem os lugares. */
export function shareMapasText(opts: { key: string; score: number; max: number; grid: string }): string {
  return [
    `Trivia VLR · Mapas #${dailyNumber(opts.key)} · ${formatDateBR(opts.key)}`,
    `🗺️ ${formatPoints(opts.score)}/${formatPoints(opts.max)}`,
    opts.grid,
    `${SITE_URL}#/mapas/diario`,
  ].join('\n');
}

/** Card dos jogos diários novos (Linha do tempo, Conexões, Trajetória): placar e quadradinhos — nunca nomes. */
function shareSimples(nome: string, rota: string, emoji: string, opts: { mode: 'diaria' | 'livre'; key: string; placar: string; grid: string }): string {
  const title = opts.mode === 'diaria' ? `Trivia VLR · ${nome} #${dailyNumber(opts.key)} · ${formatDateBR(opts.key)}` : `Trivia VLR · ${nome} (modo livre)`;
  return [title, `${emoji} ${opts.placar}`, opts.grid, `${SITE_URL}#/${rota}`].filter(Boolean).join('\n');
}

export function shareLinhaText(o: { mode: 'diaria' | 'livre'; key: string; won: boolean; guesses: number; max: number; grid: string }): string {
  return shareSimples('Linha do tempo', 'linha-do-tempo', '⏳', { mode: o.mode, key: o.key, placar: `${o.won ? o.guesses : 'X'}/${o.max}`, grid: o.grid });
}

export function shareCXText(o: { mode: 'diaria' | 'livre'; key: string; won: boolean; erros: number; max: number; grid: string }): string {
  const placar = o.won ? (o.erros === 0 ? 'sem errar' : `${o.erros} erro${o.erros === 1 ? '' : 's'}`) : 'não fechou';
  return shareSimples('Conexões', 'conexoes', '🧩', { mode: o.mode, key: o.key, placar, grid: o.grid });
}

/** Card do Flash: cartas acertadas, olhadas gastas e uma linha de quadradinhos por carta (sem os mapas). */
export function shareFlashText(o: { key: string; acertos: number; cartas: number; erros: number; estrelas?: number; grid: string }): string {
  const olhadas = o.erros === 0 ? 'tudo de primeira' : `${o.erros} olhada${o.erros === 1 ? '' : 's'} a mais`;
  const estrelas = o.estrelas ? ` · ⭐ ${o.estrelas}` : '';
  return shareSimples('Flash', 'flash', '⚡', { mode: 'diaria', key: o.key, placar: `${o.acertos}/${o.cartas} · ${olhadas}${estrelas}`, grid: o.grid });
}

export function shareTrajText(o: { mode: 'diaria' | 'livre'; key: string; won: boolean; guesses: number; max: number; grid: string }): string {
  return shareSimples('Trajetória', 'trajetoria', '🧳', { mode: o.mode, key: o.key, placar: `${o.won ? o.guesses : 'X'}/${o.max}`, grid: o.grid });
}

export function shareAgenteText(o: { mode: 'diaria' | 'livre'; key: string; won: boolean; guesses: number; max: number; grid: string }): string {
  return shareSimples('Agente do dia', 'agente', '🧑‍🚀', { mode: o.mode, key: o.key, placar: `${o.won ? o.guesses : 'X'}/${o.max}`, grid: o.grid });
}

export function shareHabText(o: { mode: 'diaria' | 'livre'; key: string; won: boolean; guesses: number; max: number; bonus: boolean; grid: string }): string {
  const placar = `${o.won ? o.guesses : 'X'}/${o.max}${o.won ? (o.bonus ? ' · acertou o nome' : ' · errou o nome') : ''}`;
  return shareSimples('Habilidade do dia', 'habilidade', '✨', { mode: o.mode, key: o.key, placar, grid: o.grid });
}

export function shareArmaText(o: { mode: 'diaria' | 'livre'; key: string; won: boolean; guesses: number; max: number; grid: string }): string {
  return shareSimples('Arma do dia', 'arma', '🔫', { mode: o.mode, key: o.key, placar: `${o.won ? o.guesses : 'X'}/${o.max}`, grid: o.grid });
}

export function shareRankingDiaText(o: { mode: 'diaria' | 'livre'; key: string; won: boolean; tentativas: number; max: number; grid: string }): string {
  return shareSimples('Ranking do dia', 'ranking-do-dia', '📊', { mode: o.mode, key: o.key, placar: `${o.won ? o.tentativas : 'X'}/${o.max}`, grid: o.grid });
}

export function shareFraseText(o: { mode: 'diaria' | 'livre'; key: string; won: boolean; guesses: number; max: number; bonus: boolean; grid: string }): string {
  const placar = `${o.won ? o.guesses : 'X'}/${o.max}${o.won ? (o.bonus ? ' · acertou a situação' : ' · errou a situação') : ''}`;
  return shareSimples('Frase do dia', 'frase', '💬', { mode: o.mode, key: o.key, placar, grid: o.grid });
}
