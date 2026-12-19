import type { Dificuldade, MapasView, PalpiteRede, RodadaPublica, RodadaRevelada, Variante } from '../game/mapas';
import type { Cor } from '../game/jogador';
import type { Celula } from '../game/jogador';
import type { MetricaId } from '../data/top5';
import type { PlayerCard, PlayerOption } from '../data/players';
import type { Passagem } from '../game/trajetoria';
import type { AgenteFicha } from '../data/agentes-dia';
import type { CelulaAg } from '../game/agente';
import type { ArmaFicha } from '../data/armas-dia';
import type { CelulaArma } from '../game/arma';
import type { Situacao } from '../game/frase';
import type { OpcaoRk } from '../game/rankingdia';
import type { Palavra, Tecla } from '../game/habilidade';
import type { FlashView, JogadasFlash } from '../game/flash';
import { RESULT_EVENT, api, getAccount, onlineEnabled } from './api';
import { addDays as addDaysKey } from '../game/daily';

/**
 * Cliente dos jogos. Perguntas, respostas, jogador secreto, Top 5 e Maior ou menor
 * vivem SÓ no servidor (Cloudflare Worker): o site pede uma rodada por vez e manda
 * cada jogada para o servidor conferir. Por isso os jogos precisam de internet.
 *
 * Ficam guardados no navegador só os enunciados e os gabaritos das perguntas que o
 * próprio jogador já terminou (para a tela de resultado e o desafio por link).
 */

// ------------------------------------------------------------------ tipos (iguais aos do servidor)

export interface PublicPrompt {
  id: string;
  question: string;
  hint: string;
  categoryId: string;
  categoryName: string;
  categoryEmoji: string;
  answerCount: number;
}

export interface PublicAnswer {
  id: string;
  name: string;
  rarity: number;
}

export interface CategoryInfo {
  id: string;
  name: string;
  description: string;
  emoji: string;
  count: number;
}

export interface JogadorState {
  today: string;
  max: number;
  rows: { player: PlayerCard; cells: Celula[] }[];
  done: boolean;
  won: boolean;
  secret?: PlayerCard;
}

export interface AgenteState {
  max: number;
  rows: { agente: AgenteFicha; cells: CelulaAg[] }[];
  done: boolean;
  won: boolean;
  secret?: AgenteFicha;
}

export interface ArmaState {
  max: number;
  rows: { arma: ArmaFicha; cells: CelulaArma[] }[];
  done: boolean;
  won: boolean;
  secret?: ArmaFicha;
}

export interface FraseState {
  max: number;
  en: string;
  pt: string;
  funcao?: string;
  genero?: string;
  guesses: { id: string; nome: string }[];
  done: boolean;
  won: boolean;
  bonus?: { opcoes: Situacao[]; escolha?: Situacao; certo?: boolean };
  fim: boolean;
  secret?: { agente: string; agenteNome: string; situacao: Situacao };
}

export interface RankingDiaState {
  evento: string;
  metrica: MetricaId;
  titulo: string;
  explica: string;
  media: boolean;
  max: number;
  opcoes: OpcaoRk[];
  tentativas: { palpite: number[]; cores: Cor[] }[];
  done: boolean;
  won: boolean;
  secret?: { opcao: number; nome: string; time: string; valor: string }[];
}

export interface HabState {
  max: number;
  palavras: Palavra[];
  tecla?: Tecla;
  funcao?: string;
  guesses: { id: string; nome: string }[];
  done: boolean;
  won: boolean;
  bonus?: { opcoes: string[]; escolha?: string; certo?: boolean };
  fim: boolean;
  secret?: { agente: string; agenteNome: string; nome: string; tecla: Tecla; descricao: string };
}

/** A parte comum dos jogos de ordenar 5 itens (Top 5 e Linha do tempo). */
export interface OrdenarState {
  max: number;
  items: { k: string; nome: string; time: string }[];
  attempts: { order: string; colors: Cor[] }[];
  done: boolean;
  won: boolean;
  answer?: { k: string; nome: string; time: string; valor: string }[];
}

export interface Top5State extends OrdenarState {
  evento: string;
  metrica: MetricaId;
  titulo: string;
  explica: string;
  media: boolean;
}

export interface MMShown {
  nome: string;
  time: string;
  valor: number;
  texto: string;
}
export interface MMState {
  temaId: string;
  evento: string;
  metrica: MetricaId;
  rotulo: string;
  explica: string;
  total: number;
  shown: MMShown[];
  next: { nome: string; time: string } | null;
  certos: number;
  done: boolean;
  errou: boolean;
}

export interface CXGrupoView {
  cor: number;
  titulo: string;
  itens: string[];
}
export interface CXState {
  max: number;
  pecas: { k: string; nome: string }[];
  resolvidos: CXGrupoView[];
  jogadas: { letras: string; ok: boolean; quase: boolean }[];
  erros: number;
  done: boolean;
  won: boolean;
  resto?: CXGrupoView[];
  cores?: number[][];
}

export interface TrajState {
  max: number;
  total: number;
  passagens: Passagem[];
  pais?: string;
  funcao?: string;
  guesses: { id: string; nome: string }[];
  done: boolean;
  won: boolean;
  secret?: { id: string; nome: string; passagens: Passagem[]; pais: string; funcao: string };
}

/** De qual partida é a jogada: diária (data de hoje) ou modo livre (semente emitida pelo servidor). */
export type GameRef = { date: string } | { seed: string };

export type PlayResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      /** true = sem conexão / servidor fora (mostrar a tela de "precisa de internet"). */
      offline: boolean;
      status: number;
      error: string;
    };

async function call<T>(path: string, body?: unknown): Promise<PlayResult<T>> {
  if (!onlineEnabled()) return { ok: false, offline: true, status: 0, error: 'servidor do jogo não configurado' };
  const r = await api<T>(path, body === undefined ? { auth: false } : { method: 'POST', body, auth: false });
  if (r.ok) return { ok: true, data: r.data };
  return { ok: false, offline: r.status === 0 || r.status >= 500, status: r.status, error: r.error };
}

// ------------------------------------------------------------------ cache local (só do que já foi revelado)

const PROMPTS_KEY = 'triviavlr:perguntas';
const ANSWERS_KEY = 'triviavlr:gabaritos';
const CACHE_MAX = 200;

type Cache<T> = Record<string, { at: number; v: T }>;

function readCache<T>(key: string): Cache<T> {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '{}') as Cache<T>;
  } catch {
    return {};
  }
}
function writeCache<T>(key: string, add: Record<string, T>) {
  try {
    const all = readCache<T>(key);
    const at = Date.now();
    for (const [id, v] of Object.entries(add)) all[id] = { at, v };
    const ids = Object.keys(all).sort((a, b) => all[b].at - all[a].at);
    for (const id of ids.slice(CACHE_MAX)) delete all[id];
    localStorage.setItem(key, JSON.stringify(all));
  } catch {
    /* modo privado / cota cheia: só não guarda */
  }
}

export const cachedPrompt = (id: string): PublicPrompt | undefined => readCache<PublicPrompt>(PROMPTS_KEY)[id]?.v;
export const cachedAnswers = (id: string): PublicAnswer[] | undefined => readCache<PublicAnswer[]>(ANSWERS_KEY)[id]?.v;
export const rememberPrompts = (ps: PublicPrompt[]) => writeCache(PROMPTS_KEY, Object.fromEntries(ps.map((p) => [p.id, p])));
export const rememberAnswers = (id: string, answers: PublicAnswer[]) => writeCache(ANSWERS_KEY, { [id]: answers });

// ------------------------------------------------------------------ Trivia

let categoriesCache: { total: number; categories: CategoryInfo[] } | null = null;

export async function triviaCategories(): Promise<PlayResult<{ total: number; categories: CategoryInfo[] }>> {
  if (categoriesCache) return { ok: true, data: categoriesCache };
  const r = await call<{ total: number; categories: CategoryInfo[] }>('/api/play/trivia/categories');
  if (r.ok) categoriesCache = r.data;
  return r;
}

export interface DailyRound {
  date: string;
  number: number;
  round: number;
  total: number;
  prompt: PublicPrompt;
}

/** Uma pergunta da diária (sem respostas). */
export async function triviaDailyRound(date: string, round: number): Promise<PlayResult<DailyRound>> {
  const r = await call<DailyRound>(`/api/play/trivia/daily/${date}/${round}`);
  if (r.ok) rememberPrompts([r.data.prompt]);
  return r;
}

/** Gabarito de uma diária passada (tela "Respostas" do Arquivo). */
export async function triviaDailyAnswers(date: string): Promise<PlayResult<{ prompts: (PublicPrompt & { answers: PublicAnswer[] })[] }>> {
  const r = await call<{ prompts: (PublicPrompt & { answers: PublicAnswer[] })[] }>(`/api/play/trivia/daily/${date}/answers`);
  if (r.ok) rememberPrompts(r.data.prompts.map(({ answers: _a, ...p }) => p));
  return r;
}

/** Partida nova do ilimitado / por categoria. */
export async function triviaDeal(category: string | null, exclude: string[]): Promise<PlayResult<{ prompts: PublicPrompt[] }>> {
  const r = await call<{ prompts: PublicPrompt[] }>('/api/play/trivia/deal', { ...(category ? { category } : {}), exclude });
  if (r.ok) rememberPrompts(r.data.prompts);
  return r;
}

/** Enunciados por id (usa o que já está guardado; só busca o que falta). `daily` = é a diária de hoje? */
export async function triviaPrompts(ids: string[], needDaily = false): Promise<PlayResult<{ prompts: PublicPrompt[]; daily: string | null }>> {
  const local = ids.map(cachedPrompt);
  if (!needDaily && local.every(Boolean)) return { ok: true, data: { prompts: local as PublicPrompt[], daily: null } };
  const r = await call<{ prompts: PublicPrompt[]; daily: string | null }>('/api/play/trivia/prompts', { ids });
  if (r.ok) rememberPrompts(r.data.prompts);
  return r;
}

export type AnswerCheck =
  | { kind: 'match'; answer: PublicAnswer; answers?: PublicAnswer[]; limited?: boolean }
  | { kind: 'suggest'; name: string }
  | { kind: 'none' };

/** Confere um palpite no servidor. `confirm` = clicou no "Você quis dizer…?". */
export async function triviaAnswer(promptId: string, text: string, confirm = false): Promise<PlayResult<AnswerCheck>> {
  const r = await call<AnswerCheck>('/api/play/trivia/answer', { promptId, text, ...(confirm ? { confirm: true } : {}) });
  if (r.ok && r.data.kind === 'match' && r.data.answers) rememberAnswers(promptId, r.data.answers);
  return r;
}

/**
 * Gabaritos de perguntas que o jogador já terminou (usa o que já está guardado).
 * `miss` = a rodada acabou sem acerto agora (desistiu ou tempo): o servidor conta a jogada no % da galera.
 */
export async function triviaReveal(ids: string[], miss = false): Promise<PlayResult<Record<string, PublicAnswer[]>>> {
  const out: Record<string, PublicAnswer[]> = {};
  const missing: string[] = [];
  for (const id of ids) {
    const a = cachedAnswers(id);
    if (a) out[id] = a;
    else missing.push(id);
  }
  if (missing.length) {
    const r = await call<{ prompts: { id: string; answers: PublicAnswer[] }[] }>('/api/play/trivia/reveal', { promptIds: missing, ...(miss ? { miss: true } : {}) });
    if (!r.ok) return r;
    for (const p of r.data.prompts) {
      out[p.id] = p.answers;
      rememberAnswers(p.id, p.answers);
    }
  }
  return { ok: true, data: out };
}

// ------------------------------------------------------------------ Jogador do dia / Top 5 / Maior ou menor

let playersCache: PlayerOption[] | null = null;

/** Lista do autocomplete (só nicks). */
export async function jogadorPlayers(): Promise<PlayResult<PlayerOption[]>> {
  if (playersCache) return { ok: true, data: playersCache };
  const r = await call<{ players: PlayerOption[] }>('/api/play/jogador/players');
  if (!r.ok) return r;
  playersCache = r.data.players;
  return { ok: true, data: playersCache };
}

export const newSeed = async (mode: 'jogador' | 'top5' | 'mm' | 'lt' | 'cx' | 'traj' | 'ag' | 'hab' | 'arma' | 'fr' | 'rk' | 'mapas' | 'mchat') => {
  const r = await call<{ seed: string }>(`/api/play/${mode}/livre`, {});
  return r.ok ? ({ ok: true, data: r.data.seed } as const) : r;
};

export const jogadorState = (ref: GameRef, guesses: string[]) => call<JogadorState>('/api/play/jogador', { ...ref, guesses });
export const top5State = (ref: GameRef, attempts: string[]) => call<Top5State>('/api/play/top5', { ...ref, attempts });
export const linhaState = (ref: GameRef, attempts: string[]) => call<OrdenarState>('/api/play/lt', { ...ref, attempts });
export const conexoesState = (ref: GameRef, palpites: string[]) => call<CXState>('/api/play/cx', { ...ref, palpites });
export const trajetoriaState = (ref: GameRef, guesses: string[]) => call<TrajState>('/api/play/traj', { ...ref, guesses });
export const agenteState = (ref: GameRef, guesses: string[]) => call<AgenteState>('/api/play/agente', { ...ref, guesses });
export const armaState = (ref: GameRef, guesses: string[]) => call<ArmaState>('/api/play/arma', { ...ref, guesses });
export const fraseState = (ref: GameRef, guesses: string[], bonus?: string) =>
  call<FraseState>('/api/play/frase', { ...ref, guesses, ...(bonus ? { bonus } : {}) });
export const rankingDiaState = (ref: GameRef, tentativas: string[]) => call<RankingDiaState>('/api/play/rk', { ...ref, tentativas });
export const habilidadeState = (ref: GameRef, guesses: string[], bonus?: string) =>
  call<HabState>('/api/play/habilidade', { ...ref, guesses, ...(bonus ? { bonus } : {}) });

/**
 * Missões do passe e foguinho: avisa o servidor que a diária de hoje da Linha do tempo, do Conexões, da Trajetória,
 * do Maior ou menor, do Flash ou dos jogos "do dia" (Agente, Habilidade, Arma, Frase e Ranking)
 * acabou (ele refaz a partida com as jogadas). Só com conta; cada jogo e dia vai uma vez por aparelho, e
 * o servidor guarda só a primeira. Erro de rede fica para a próxima vez que a tela abrir.
 */
const ACERTOS_KEY = 'triviavlr:acertos-enviados';
/** Envios do acerto ainda em andamento (`jogo|dia`): o painel do ranking espera por eles antes de ler a posição. */
const enviando = new Map<string, Promise<unknown>>();
/** Espera o envio do fim da diária deste jogo e dia, se ainda estiver indo (para o ranking já ter a partida). */
export const esperarAcerto = (jogo: string, date: string) => enviando.get(`${jogo}|${date}`) ?? Promise.resolve();
export function anotarAcerto(jogo: 'linha' | 'conexoes' | 'trajetoria' | 'maiormenor' | 'agente' | 'arma' | 'rankingdia', date: string, jogadas: string[]): void;
export function anotarAcerto(jogo: 'habilidade' | 'frase', date: string, jogadas: string[], bonus: string | undefined): void;
export function anotarAcerto(jogo: 'flash', date: string, jogadas: JogadasFlash): void;
export function anotarAcerto(
  jogo: 'linha' | 'conexoes' | 'trajetoria' | 'maiormenor' | 'flash' | 'agente' | 'habilidade' | 'arma' | 'frase' | 'rankingdia',
  date: string,
  jogadas: string[] | JogadasFlash,
  bonus?: string,
): void {
  if (!onlineEnabled() || !getAccount()) return;
  const k = `${jogo}|${date}`;
  let feitos: string[] = [];
  try {
    feitos = JSON.parse(localStorage.getItem(ACERTOS_KEY) ?? '[]') as string[];
  } catch {
    /* lista corrompida: recomeça */
  }
  if (!Array.isArray(feitos)) feitos = [];
  if (feitos.includes(k)) return;
  const campo = jogo === 'flash' ? 'jogadas' : jogo === 'linha' ? 'attempts' : jogo === 'conexoes' || jogo === 'maiormenor' ? 'palpites' : jogo === 'rankingdia' ? 'tentativas' : 'guesses';
  const envio = api('/api/play/acerto', { method: 'POST', body: { jogo, date, [campo]: jogadas, ...(bonus ? { bonus } : {}) } }).then((r) => {
    // Aceito ou recusado de vez (fora do prazo, jogadas inválidas): não tenta de novo. Rede/servidor fora: tenta depois.
    // Partida anotada: o foguinho (e as skins) conferem de novo.
    if (r.ok && typeof window !== 'undefined') window.dispatchEvent(new Event(RESULT_EVENT));
    if (r.ok || r.status === 400 || r.status === 404 || r.status === 422) {
      try {
        localStorage.setItem(ACERTOS_KEY, JSON.stringify([...feitos.filter((x) => x.split('|')[1] >= addDaysKey(date, -7)), k]));
      } catch {
        /* sem espaço: tudo bem, o servidor ignora a repetição */
      }
    }
  });
  enviando.set(k, envio);
  void envio.finally(() => enviando.delete(k));
}

let trajCache: PlayerOption[] | null = null;
/** Lista do autocomplete da Trajetória (só nicks de quem tem trajetória). */
export async function trajetoriaPlayers(): Promise<PlayResult<PlayerOption[]>> {
  if (trajCache) return { ok: true, data: trajCache };
  const r = await call<{ players: PlayerOption[] }>('/api/play/traj/players');
  if (!r.ok) return r;
  trajCache = r.data.players;
  return { ok: true, data: trajCache };
}
export const mmState = (ref: GameRef, palpites: string[]) => call<MMState>('/api/play/mm', { ...ref, palpites });

/**
 * Flash (só a diária): manda as jogadas de todas as cartas e recebe o estado. `contar` = a jogada acabou de
 * terminar uma carta ou responder um bônus (entra nas estatísticas do dia; recarregar a página não manda).
 * `regioes` = respostas do bônus de região, uma por carta ('' = sem resposta).
 */
export const flashState = (date: string, jogadas: JogadasFlash, regioes: string[] = [], contar = false) =>
  call<FlashView & { date: string; number: number }>('/api/play/flash', { date, jogadas, ...(regioes.some(Boolean) ? { regioes } : {}), ...(contar ? { contar: true } : {}) });

// ------------------------------------------------------------------ Mapas

/**
 * Solo: `vistas` = códigos das fotos já vistas (a mesma lista em toda a partida; o servidor evita repeti-las).
 * `dif` = a dificuldade jogada: no zoom 3,5× o servidor manda o recorte em volta do detalhe marcado da foto.
 */
export type MapasRef = { date: string } | { seed: string; variante: Variante; oculto?: boolean; vistas?: string[]; dif?: Dificuldade };
export type MapasPlay = MapasView & { date?: string; number?: number };
export const mapasState = (ref: MapasRef, palpites: PalpiteRede[]) => call<MapasPlay>('/api/play/mapas', { ...ref, palpites });

let calloutsCache: Record<string, string[]> | null = null;
let calloutsPtCache: Record<string, Record<string, string>> = {};
/** Nomes oficiais dos callouts por mapa (públicos, sem posições), em inglês (a chave do chat). */
export async function mapasCallouts(): Promise<PlayResult<Record<string, string[]>>> {
  if (calloutsCache) return { ok: true, data: calloutsCache };
  const r = await call<{ callouts: Record<string, string[]>; pt?: Record<string, Record<string, string>> }>('/api/play/mapas/callouts');
  if (!r.ok) return r;
  calloutsCache = r.data.callouts;
  calloutsPtCache = r.data.pt ?? {};
  return { ok: true, data: calloutsCache };
}

/** Inglês → pt-BR dos callouts de um mapa (vazio até `mapasCallouts()` carregar). */
export const calloutsPt = (mapa: string): Record<string, string> => calloutsPtCache[mapa] ?? {};

/** Estatísticas do diário de mapas (só de quem joga com apelido). Rodadas só com o dia fechado. */
export interface MapasStats {
  date: string;
  fechado: boolean;
  jogadores: number;
  /** 10 faixas de 500 pontos (0–499, …, 4.500–5.000). */
  histograma: number[];
  /** Quantos fizeram menos que `score` (null sem score). */
  abaixo: number | null;
  rodadas: (Omit<RodadaRevelada, 'palpite' | 'dist' | 'pontos'> & { palpites: [number, number][] })[] | null;
}
// ------------------------------------------------------------------ desafio semanal de mapas

export type RodadaCalor = NonNullable<MapasStats['rodadas']>[number];
export interface SemanalInfo {
  semana: string;
  /** Quando a semana vira (ms). */
  fimEm: number;
  jogadores: number;
  /** Semana anterior já revelada (ou null). */
  anterior: string | null;
  meu: { raw: number; score: number; rank: number } | null;
}
export interface SemanalRanking {
  semana: string;
  fechada: boolean;
  jogadores: number;
  top: { rank: number; nickname: string; raw: number; avatar?: string | null }[];
  meu: { raw: number; rank: number } | null;
}
export interface SemanalRevelacao {
  semana: string;
  jogadores: number;
  rodadas: (RodadaCalor & { acertaramMapa: number })[];
  meus: RodadaRevelada[] | null;
  meu: { raw: number; rank: number } | null;
}
const semanalCall = async <T>(path: string, body?: unknown): Promise<PlayResult<T>> => {
  if (!onlineEnabled()) return { ok: false, offline: true, status: 0, error: 'servidor do jogo não configurado' };
  // Com o token (quando houver): o servidor devolve o "meu" de quem pede.
  const r = await api<T>(path, body === undefined ? {} : { method: 'POST', body });
  if (r.ok) return { ok: true, data: r.data };
  return { ok: false, offline: r.status === 0 || r.status >= 500, status: r.status, error: r.error };
};
export const semanalInfo = () => semanalCall<SemanalInfo>('/api/mapas/semanal');
export const semanalRodada = (semana: string, rodada: number) =>
  call<{ semana: string; total: number; rodada: number; atual: RodadaPublica }>('/api/play/mapas/semanal', { semana, rodada });
export const enviarSemanal = (semana: string, palpites: PalpiteRede[]) =>
  semanalCall<{ semana: string; raw: number; score: number; rank: number; jogadores: number }>(`/api/mapas/semanal/${semana}/submit`, { palpites });
export const rankingSemanal = (semana: string) => semanalCall<SemanalRanking>(`/api/mapas/semanal/${semana}/ranking`);
export const revelacaoSemanal = (semana: string) => semanalCall<SemanalRevelacao>(`/api/mapas/semanal/${semana}/revelacao`);

export const mapasDiarioStats = (date: string, score?: number) =>
  call<MapasStats>(`/api/play/mapas/diario/stats?date=${encodeURIComponent(date)}${score === undefined ? '' : `&score=${score}`}`);

export interface ChatRodada {
  total: number;
  rodada: number;
  atual: RodadaPublica;
}
export interface ChatRevelacao {
  total: number;
  rodada: number;
  revelada: RodadaRevelada;
  nomes: { nome: string; pontos: number; x: number | null; y: number | null }[];
  /** Só quando o streamer mandou palpite (streamer contra o chat). */
  streamer?: { pontos: number; dist: number | null };
}
/** `mapas`: só estes mapas (a MESMA lista em toda chamada da partida); vazio = todos. */
export const mapasChatRodada = (seed: string, rodada: number, mapas: string[] = [], dif?: Dificuldade) =>
  call<ChatRodada>('/api/play/mapas/chat', { seed, rodada, ...(mapas.length ? { mapas } : {}), ...(dif ? { dif } : {}) });
export const mapasChatRevelar = (seed: string, rodada: number, nomes: string[], palpite?: [number, number] | null, mapas: string[] = [], dif?: Dificuldade) =>
  call<ChatRevelacao>('/api/play/mapas/chat', { seed, rodada, nomes, ...(palpite ? { palpite } : {}), ...(mapas.length ? { mapas } : {}), ...(dif ? { dif } : {}) });

/** Semente do modo livre emitida pelo servidor (formato "modo.AAAAMMDD.…"); chaves antigas (Date.now) não valem mais. */
export const isSeed = (key: string | undefined, mode: string) => typeof key === 'string' && key.startsWith(`${mode}.`);
