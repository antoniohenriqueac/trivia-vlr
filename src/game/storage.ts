import { addDays } from './daily';
import { emptyMM, type MMState } from './maiormenor';
import { emptyMapas, type MapasState } from './mapas';
import { emptyFlash, type FlashState } from './flash';
import { tierFor } from './scoring';
import type { PublicPrompt } from '../online/play';

/**
 * Progresso, sequências e estatísticas ficam no navegador (localStorage). O conteúdo
 * dos jogos (perguntas, respostas, jogador secreto…) vem do servidor (src/online/play.ts).
 */

export type Mode = 'diaria' | 'arquivo' | 'ilimitado' | 'categoria' | 'desafio';

export interface PromptResult {
  promptId: string;
  /** null = errou/pulou/tempo esgotado. */
  answerId: string | null;
  /** Nome da resposta aceita (o gabarito não fica no site; o nome vem do servidor no acerto). */
  answerName?: string | null;
  rarity: number | null;
  points: number;
  usedHint: boolean;
  wrongGuesses: number;
  /** Tentativas que não valeram (para o botão "Avise"). */
  guesses?: string[];
  /** Texto digitado que foi aceito (enviado cru ao ranking, que confere de novo no servidor). */
  input?: string | null;
  /** Quando o round abriu e quando terminou (ms, relógio do aparelho) — checagem básica no servidor. */
  startedAt?: number;
  answeredAt?: number;
}

export interface GameRecord {
  mode: Mode;
  /** Data da daily (diaria/arquivo), id da categoria ou código do desafio. */
  key: string;
  promptIds: string[];
  results: PromptResult[];
  score: number;
  finishedAt: number;
}

export interface InProgress {
  gameId: string;
  mode: Mode;
  key: string;
  /** Na diária, vai sendo preenchido a cada rodada que o servidor entrega. */
  promptIds: string[];
  /** Número de rodadas da partida (antigo: = promptIds.length). */
  total?: number;
  /** Enunciados já recebidos (sem gabarito), por id — para retomar sem pedir de novo. */
  prompts?: Record<string, PublicPrompt>;
  results: PromptResult[];
  /** Momento (ms) em que o prompt atual acaba. null = ainda não começou. */
  deadline: number | null;
  usedHint: boolean;
  wrongGuesses: number;
  guesses: string[];
}

export interface Store {
  version: 1;
  /** Dailies jogadas no próprio dia (contam para a sequência). */
  dailies: Record<string, GameRecord>;
  /** Dailies antigas jogadas pelo arquivo. */
  archive: Record<string, GameRecord>;
  /** Partidas ilimitadas/por categoria (últimas 100). */
  extras: GameRecord[];
  /** Prompts vistos recentemente no modo ilimitado (evita repetição). */
  recent: string[];
  /** Datas do arquivo cujas respostas o jogador escolheu revelar. */
  revealed: string[];
  inProgress: InProgress | null;
  /** Modo "Jogador do dia" (estado separado da trivia). */
  jogador: JogadorState;
  /**
   * Modo "Top 5". Mesmo formato do Jogador do dia: `secretId` é o id da rodada e
   * cada item de `guesses` é uma ordem tentada (ex.: "30142").
   */
  top5: JogadorState;
  /** Modo "Maior ou menor". */
  maiorMenor: MMState;
  /** Modo "Linha do tempo": mesmo formato do Top 5 (cada palpite é uma ordem em letras, ex.: "cabde"). */
  linha: JogadorState;
  /** Modo "Conexões": cada palpite são as 4 letras das peças marcadas (ex.: "adgk"). */
  conexoes: JogadorState;
  /** Modo "Trajetória": cada palpite é o id de um jogador. */
  trajetoria: JogadorState;
  /** Modo "Agente do dia": cada palpite é o id de um agente. */
  agente: JogadorState;
  /** Modo "Habilidade do dia": cada palpite é o id de um agente; `extra` = nome escolhido no bônus. */
  habilidade: JogadorState;
  /** Modo "Arma do dia": cada palpite é o id de uma arma. */
  arma: JogadorState;
  /** Modo "Frase do dia": cada palpite é o id de um agente; `extra` = situação escolhida no bônus. */
  frase: JogadorState;
  /** Modo "Ranking do dia": cada palpite é uma tentativa ("3,7,0,11,5", índices das opções do 1º ao 5º). */
  rankingDia: JogadorState;
  /** Jogo "Flash": as jogadas de cada carta do dia. */
  flash: FlashState;
  /** Modo "Mapas" (diária de mapas e contadores do solo; só local, não vai para o ranking). */
  mapas: MapasState;
  /** Desafios 1x1 que o jogador aceitou, pelo código do link (últimos 50). */
  challenges: Record<string, GameRecord>;
  /** Códigos dos desafios que o próprio jogador criou. */
  sent: string[];
  /** Apelido usado nos desafios. */
  nick: string;
}

/** Partida terminada do modo "Jogador do dia". */
export interface JogadorRecord {
  /** Data da diária (AAAA-MM-DD). */
  key: string;
  secretId: string;
  /** IDs dos jogadores chutados, em ordem. */
  guesses: string[];
  won: boolean;
  finishedAt: number;
  /** Jogada extra do jogo (ex.: o nome escolhido no bônus da Habilidade do dia). */
  extra?: string;
}

/** Partida em andamento: guardamos o secreto para ela não mudar se a lista for atualizada. */
export interface JogadorAndamento {
  key: string;
  secretId: string;
  guesses: string[];
  /** Preenchido quando a partida termina (só usado no modo livre). */
  won?: boolean;
  /** Jogada extra do jogo (ex.: o nome escolhido no bônus da Habilidade do dia). */
  extra?: string;
}

export interface JogadorState {
  /** Diárias terminadas, por data. */
  dailies: Record<string, JogadorRecord>;
  daily: JogadorAndamento | null;
  livre: JogadorAndamento | null;
  livrePlayed: number;
  livreWon: number;
}

export function emptyJogador(): JogadorState {
  return { dailies: {}, daily: null, livre: null, livrePlayed: 0, livreWon: 0 };
}

const KEY = 'krillion-br:v1';

export function emptyStore(): Store {
  return { version: 1, dailies: {}, archive: {}, extras: [], recent: [], revealed: [], inProgress: null, challenges: {}, sent: [], nick: '', jogador: emptyJogador(), top5: emptyJogador(), maiorMenor: emptyMM(), linha: emptyJogador(), conexoes: emptyJogador(), trajetoria: emptyJogador(), agente: emptyJogador(), habilidade: emptyJogador(), arma: emptyJogador(), frase: emptyJogador(), rankingDia: emptyJogador(), flash: emptyFlash(), mapas: emptyMapas() };
}

export function loadStore(storage: Pick<Storage, 'getItem'> | null = safeStorage()): Store {
  try {
    const raw = storage?.getItem(KEY);
    if (!raw) return emptyStore();
    const parsed = JSON.parse(raw) as Partial<Store>;
    if (parsed.version !== 1) return emptyStore();
    return { ...emptyStore(), ...parsed, jogador: { ...emptyJogador(), ...(parsed.jogador ?? {}) }, top5: { ...emptyJogador(), ...(parsed.top5 ?? {}) }, maiorMenor: { ...emptyMM(), ...(parsed.maiorMenor ?? {}) }, linha: { ...emptyJogador(), ...(parsed.linha ?? {}) }, conexoes: { ...emptyJogador(), ...(parsed.conexoes ?? {}) }, trajetoria: { ...emptyJogador(), ...(parsed.trajetoria ?? {}) }, agente: { ...emptyJogador(), ...(parsed.agente ?? {}) }, habilidade: { ...emptyJogador(), ...(parsed.habilidade ?? {}) }, arma: { ...emptyJogador(), ...(parsed.arma ?? {}) }, frase: { ...emptyJogador(), ...(parsed.frase ?? {}) }, rankingDia: { ...emptyJogador(), ...(parsed.rankingDia ?? {}) }, flash: { ...emptyFlash(), ...(parsed.flash ?? {}) }, mapas: migrarMapas(parsed.mapas) } as Store;
  } catch {
    return emptyStore();
  }
}

/**
 * Estado do modo Mapas. A 1ª versão (só local) guardava `rodadas: [{ palpite: { x, y } }]`;
 * agora o servidor confere tudo e guardamos só os palpites `[x, y]`.
 */
function migrarMapas(raw: unknown): MapasState {
  const st = { ...emptyMapas(), ...((raw ?? {}) as Partial<MapasState>) };
  if (!st.arquivo || typeof st.arquivo !== 'object') st.arquivo = {};
  if (!Array.isArray(st.vistas)) st.vistas = [];
  if (!st.semanal || typeof st.semanal !== 'object' || Array.isArray(st.semanal)) st.semanal = {};
  type Antigo = { key?: string; rodadas?: { palpite?: { x: number; y: number } | null }[] };
  const d = st.daily as unknown as (Antigo & { palpites?: unknown }) | null;
  if (d && !Array.isArray(d.palpites)) {
    st.daily = Array.isArray(d.rodadas) && typeof d.key === 'string'
      ? { key: d.key, palpites: d.rodadas.map((r) => (r?.palpite ? [r.palpite.x, r.palpite.y] : null)) }
      : null;
  }
  const dailies: MapasState['dailies'] = {};
  for (const [k, rec] of Object.entries(st.dailies ?? {})) {
    const r = rec as unknown as Antigo & { score?: number; finishedAt?: number; palpites?: unknown };
    if (Array.isArray(r.palpites)) dailies[k] = rec;
    else
      dailies[k] = {
        key: k,
        palpites: (r.rodadas ?? []).map((x) => (x?.palpite ? [x.palpite.x, x.palpite.y] : null)),
        rodadas: [],
        score: r.score ?? 0,
        finishedAt: r.finishedAt ?? 0,
      };
  }
  st.dailies = dailies;
  delete (st as { recentes?: unknown }).recentes;
  return st;
}

export function saveStore(store: Store, storage: Pick<Storage, 'setItem'> | null = safeStorage()): void {
  try {
    storage?.setItem(KEY, JSON.stringify(store));
  } catch {
    /* modo privado / cota cheia: o jogo continua funcionando sem salvar */
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function recordGame(store: Store, rec: GameRecord): void {
  if (rec.mode === 'diaria') store.dailies[rec.key] = rec;
  else if (rec.mode === 'arquivo') store.archive[rec.key] = rec;
  else if (rec.mode === 'desafio') {
    store.challenges[rec.key] = rec;
    const keys = Object.keys(store.challenges).sort((a, b) => store.challenges[b].finishedAt - store.challenges[a].finishedAt);
    for (const k of keys.slice(50)) delete store.challenges[k];
  } else {
    store.extras.unshift(rec);
    store.extras = store.extras.slice(0, 100);
  }
}

export interface Stats {
  dailyPlayed: number;
  currentStreak: number;
  bestStreak: number;
  bestDaily: number;
  avgDaily: number;
  totalGames: number;
  totalCorrect: number;
  totalPrompts: number;
  legendaries: number;
  /** Histograma de pontuação das dailies em faixas de 1000. */
  histogram: number[];
}

export function computeStats(store: Store, todayKey: string): Stats {
  const dailyKeys = Object.keys(store.dailies).sort();
  const all = [...Object.values(store.dailies), ...Object.values(store.archive), ...Object.values(store.challenges), ...store.extras];
  const dailyScores = dailyKeys.map((k) => store.dailies[k].score);

  // Sequência atual: termina hoje, ou ontem se hoje ainda não foi jogado.
  let currentStreak = 0;
  let cursor = store.dailies[todayKey] ? todayKey : addDays(todayKey, -1);
  while (store.dailies[cursor]) {
    currentStreak++;
    cursor = addDays(cursor, -1);
  }

  let bestStreak = 0;
  let run = 0;
  let prev: string | null = null;
  for (const k of dailyKeys) {
    run = prev && addDays(prev, 1) === k ? run + 1 : 1;
    bestStreak = Math.max(bestStreak, run);
    prev = k;
  }

  const results = all.flatMap((g) => g.results);
  const histogram = new Array(7).fill(0);
  for (const s of dailyScores) histogram[Math.min(6, Math.floor(s / 1000))]++;

  return {
    dailyPlayed: dailyKeys.length,
    currentStreak,
    bestStreak,
    bestDaily: dailyScores.length ? Math.max(...dailyScores) : 0,
    avgDaily: dailyScores.length ? Math.round(dailyScores.reduce((a, b) => a + b, 0) / dailyScores.length) : 0,
    totalGames: all.length,
    totalCorrect: results.filter((r) => r.answerId).length,
    totalPrompts: results.length,
    legendaries: results.filter((r) => r.answerId && r.rarity !== null && tierFor(r.rarity).id === 'lendaria').length,
    histogram,
  };
}

export interface JogadorStats {
  played: number;
  won: number;
  /** Vitórias em dias seguidos (derrota ou dia pulado zera). */
  currentStreak: number;
  bestStreak: number;
  /** distribution[i] = vitórias com i+1 palpites. */
  distribution: number[];
}

export function computeJogadorStats(state: JogadorState, todayKey: string, maxGuesses: number): JogadorStats {
  const keys = Object.keys(state.dailies).sort();
  const wonOn = (k: string) => state.dailies[k]?.won === true;

  let currentStreak = 0;
  let cursor = state.dailies[todayKey] ? todayKey : addDays(todayKey, -1);
  while (wonOn(cursor)) {
    currentStreak++;
    cursor = addDays(cursor, -1);
  }

  let bestStreak = 0;
  let run = 0;
  let prev: string | null = null;
  const distribution = new Array(maxGuesses).fill(0);
  for (const k of keys) {
    const rec = state.dailies[k];
    if (rec.won) {
      run = prev && addDays(prev, 1) === k ? run + 1 : 1;
      bestStreak = Math.max(bestStreak, run);
      prev = k;
      distribution[Math.min(maxGuesses, rec.guesses.length) - 1]++;
    } else {
      run = 0;
      prev = null;
    }
  }
  return { played: keys.length, won: keys.filter(wonOn).length, currentStreak, bestStreak, distribution };
}
