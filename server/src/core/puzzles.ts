import { playerById } from '../../data/players';
import { MAX_PALPITES } from '../../../src/game/jogador';
import { MAX_TENTATIVAS, TAMANHO, avaliarOrdem, codificar, ordemCerta, type Ordem } from '../../../src/game/top5';
import { NORMALIZED_MAX } from './modes';

/**
 * Jogador do dia e Top 5 no servidor: o cliente manda só a lista de palpites.
 * O servidor descobre a resposta do dia (core/dailies.ts), confere cada
 * palpite e calcula tentativas, vitória e pontos. Nada do que o cliente diz sobre
 * "ganhei"/"tentativas" é usado.
 */

export interface PuzzleResult {
  won: boolean;
  attempts: number;
  /** Pontuação normalizada 0–1000. */
  score: number;
  guesses: string[];
}

export type PuzzleCheck = ({ ok: true } & PuzzleResult) | { ok: false; error: string };

function readGuesses(body: unknown, max: number): string[] | null {
  if (!body || typeof body !== 'object') return null;
  const g = (body as { guesses?: unknown }).guesses;
  if (!Array.isArray(g) || g.length === 0 || g.length > max) return null;
  if (!g.every((x) => typeof x === 'string' && x.length > 0 && x.length <= 40)) return null;
  if (new Set(g).size !== g.length) return null;
  return g as string[];
}

/**
 * Jogador do dia — pontos: vitória com n palpites = 1000 − 100·(n−1)
 * (1 → 1000 … 8 → 300); derrota = 0.
 */
export const jogadorScore = (won: boolean, attempts: number) =>
  won ? Math.max(0, NORMALIZED_MAX - 100 * (attempts - 1)) : 0;

/** `secret` = id do jogador do dia da data (core/dailies.ts). */
export function checkJogador(body: unknown, secret: string): PuzzleCheck {
  const guesses = readGuesses(body, MAX_PALPITES);
  if (!guesses) return { ok: false, error: `envie de 1 a ${MAX_PALPITES} palpites diferentes` };
  if (guesses.some((id) => !playerById.has(id))) return { ok: false, error: 'palpite com jogador desconhecido' };
  const hit = guesses.indexOf(secret);
  if (hit !== -1 && hit !== guesses.length - 1) return { ok: false, error: 'palpites depois do acerto' };
  const won = hit !== -1;
  if (!won && guesses.length < MAX_PALPITES) return { ok: false, error: 'a partida ainda não terminou' };
  return { ok: true, won, attempts: guesses.length, score: jogadorScore(won, guesses.length), guesses };
}

/** Top 5 — pontos: vitória na 1ª/2ª/3ª tentativa = 1000/800/600; derrota = 50 por posição certa na melhor tentativa (máx. 150). */
export const TOP5_WIN_POINTS = [1000, 800, 600];

export function top5Score(won: boolean, attempts: number, bestGreens: number): number {
  return won ? TOP5_WIN_POINTS[attempts - 1] ?? 0 : 50 * bestGreens;
}

/** Trajetória no ranking: acertou no 1º palpite = 1.000, cada palpite a mais tira 150 (6º = 250); errou = 0. */
export const trajetoriaScore = (won: boolean, palpites: number) => (won ? Math.max(0, 1000 - 150 * (palpites - 1)) : 0);

/** Agente do dia no ranking: mesma conta da Trajetória (1º palpite = 1.000, −150 por palpite a mais; errou = 0). */
export const agenteScore = trajetoriaScore;

/** Arma do dia no ranking: a mesma conta do Agente do dia. */
export const armaScore = trajetoriaScore;

/**
 * Habilidade do dia no ranking: acertou o agente no 1º palpite = 850, −150 por palpite a mais (6º = 100), e o bônus
 * (nome da habilidade certo) soma 150 — 1º palpite com bônus = 1.000. Errou o agente = 0.
 */
export const habilidadeScore = (won: boolean, palpites: number, bonus: boolean) => (won ? Math.max(0, 850 - 150 * (palpites - 1)) + (bonus ? 150 : 0) : 0);

/**
 * Ranking do dia no ranking global: montou o top 5 certo na 1ª tentativa = 1.000, −150 por tentativa a mais (5ª = 400);
 * não montou = 50 por posição verde na melhor tentativa (no máximo 200).
 */
export const rankingDiaScore = (won: boolean, tentativas: number, melhoresVerdes: number) =>
  won ? Math.max(0, 1000 - 150 * (tentativas - 1)) : 50 * Math.min(4, melhoresVerdes);

/** Frase do dia no ranking: a mesma conta da Habilidade do dia (o bônus é a situação da fala). */
export const fraseScore = habilidadeScore;

/** Conexões no ranking: ganhou = 1.000 − 200 por erro; perdeu = 100 por grupo achado. */
export const conexoesScore = (won: boolean, erros: number, grupos: number) => (won ? Math.max(0, 1000 - 200 * erros) : 100 * grupos);

/** Maior ou menor no ranking: 100 por acerto (10 seguidos = 1.000). */
export const maiorMenorScore = (certos: number) => Math.min(1000, 100 * certos);

/** Flash no ranking: cada carta acertada vale 200 − 40 por erro antes do acerto; errada vale 0 (5 cartas = até 1.000). */
export const flashScore = (cartas: readonly { won: boolean; erros: number }[]) =>
  cartas.reduce((t, c) => t + (c.won ? Math.max(0, 200 - 40 * c.erros) : 0), 0);

export const LETRAS = 'abcde';

/** "cabde" (letras dos itens na ordem escolhida) → ordem pela colocação real; null se não for permutação de a–e. */
export function lettersToOrder(letters: unknown, initial: number[]): Ordem | null {
  if (typeof letters !== 'string' || letters.length !== TAMANHO) return null;
  const idx = [...letters].map((c) => LETRAS.indexOf(c));
  if (idx.some((i) => i < 0) || new Set(idx).size !== TAMANHO) return null;
  return idx.map((i) => initial[i]);
}

/** Ordem (colocação real) → letras dos itens, para devolver ao cliente sem revelar a colocação. */
export const orderToLetters = (ordem: Ordem, initial: number[]) => ordem.map((real) => LETRAS[initial.indexOf(real)]).join('');

/**
 * O cliente NÃO conhece a colocação real: recebe os 5 itens na ordem inicial, cada um com
 * uma letra (a–e), e manda cada tentativa como letras ("cabde"). Aqui a tentativa vira a
 * ordem pela colocação real (`initial` = ordemInicial da rodada do dia) e é avaliada.
 * (O formato antigo, com dígitos da colocação real, deixava "01234" ganhar sempre: recusado.)
 */
export function checkTop5(body: unknown, initial: number[]): PuzzleCheck {
  const raw = readGuesses(body, MAX_TENTATIVAS);
  if (!raw) return { ok: false, error: `envie de 1 a ${MAX_TENTATIVAS} ordens diferentes` };
  const orders = raw.map((g) => lettersToOrder(g, initial));
  if (orders.some((o) => !o)) return { ok: false, error: 'ordem inválida' };
  const hit = orders.findIndex((o) => ordemCerta(o!));
  if (hit !== -1 && hit !== orders.length - 1) return { ok: false, error: 'tentativas depois do acerto' };
  const won = hit !== -1;
  if (!won && orders.length < MAX_TENTATIVAS) return { ok: false, error: 'a partida ainda não terminou' };
  const bestGreens = Math.max(...orders.map((o) => avaliarOrdem(o!).filter((c) => c === 'certo').length));
  return {
    ok: true,
    won,
    attempts: orders.length,
    score: top5Score(won, orders.length, won ? 5 : bestGreens),
    guesses: orders.map((o) => codificar(o!)),
  };
}
