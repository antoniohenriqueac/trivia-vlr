import { METRICAS } from '../../../src/data/top5';
import { MM_ROTULO, mmFormata, type MMTema } from '../../../src/data/maiormenor';
import type { PlayerCard, ProPlayer } from '../../../src/data/players';
import type { PromptWithCategory } from '../../../src/data/catalog';
import type { Top5Round } from '../../../src/data/top5';
import { LT_TIPO, ltDataTexto, type LTItem } from '../../../src/data/linha';
import { playerById } from '../../data/players';
import { MAX_PALPITES, acertou, compararPalpite, idadeEm, type Celula } from '../../../src/game/jogador';
import { matchAnswer } from '../../../src/game/match';
import { RODADAS_DIARIA, acertos, type MMItem, type Palpite } from '../../../src/game/maiormenor';
import { LETRAS_CX, MAX_ERROS, POR_GRUPO, jogarCX, lerPalpiteCX, type CXQuadro } from '../../../src/game/conexoes';
import { EXTRAS_TRAJ, MAX_PALPITES_TRAJ, extrasVisiveis, passagensVisiveis, type Passagem, type TrajJogador } from '../../../src/game/trajetoria';
import { trajById } from '../../data/trajetoria';
import { agenteById, type AgenteFicha } from '../../../src/data/agentes-dia';
import { MAX_PALPITES_AG, compararAgente, type CelulaAg } from '../../../src/game/agente';
import { armaById, type ArmaFicha } from '../../../src/data/armas-dia';
import { MAX_PALPITES_ARMA, compararArma, type CelulaArma } from '../../../src/game/arma';
import { ERROS_FUNCAO, ERROS_TECLA, MAX_PALPITES_HAB, descricaoVisivel, type Habilidade, type Palavra, type Tecla } from '../../../src/game/habilidade';
import { habilidades as todasHabilidades } from '../../data/habilidades-dia';
import { ERROS_FUNCAO_FRASE, ERROS_GENERO_FRASE, MAX_PALPITES_FRASE, opcoesBonusFrase, type Frase, type Situacao } from '../../../src/game/frase';
import { MAX_TENTATIVAS, avaliarOrdem, codificar, ordemCerta, type Ordem } from '../../../src/game/top5';
import { MAX_TENTATIVAS_RK, acertouRk, avaliarRk, decodificarRk, gabaritoRk, opcoesRk, type OpcaoRk, type RankingRodada } from '../../../src/game/rankingdia';
import type { Cor } from '../../../src/game/jogador';
import { LETRAS, lettersToOrder } from './puzzles';
import { MAX_INPUT } from './trivia';

/**
 * Regras de "o que o servidor mostra e quando" nos jogos solo. Tudo puro:
 * recebe o conteúdo já sorteado (core/dailies.ts) e as jogadas do cliente,
 * confere com as regras compartilhadas de src/game e devolve SÓ o que pode
 * aparecer na tela naquele momento. A resposta de uma rodada nunca sai antes
 * de a rodada acabar.
 */

// ------------------------------------------------------------------ Trivia

/** Pergunta sem gabarito (só a contagem de respostas válidas, que o site sempre mostrou). */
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

export const publicPrompt = (p: PromptWithCategory): PublicPrompt => ({
  id: p.id,
  question: p.question,
  hint: p.hint,
  categoryId: p.categoryId,
  categoryName: p.categoryName,
  categoryEmoji: p.categoryEmoji,
  answerCount: p.answers.length,
});

/** Gabarito de uma pergunta: só depois que a rodada termina. */
export const publicAnswers = (p: PromptWithCategory): PublicAnswer[] => p.answers.map((a) => ({ id: a.id, name: a.name, rarity: a.rarity }));

export type TriviaAnswerResult =
  | { kind: 'match'; answer: PublicAnswer; answers: PublicAnswer[] }
  | { kind: 'suggest'; name: string }
  | { kind: 'none' }
  | { kind: 'invalid'; error: string };

/**
 * Confere um palpite. Errou: só "não vale" (ou "Você quis dizer X?", como o site sempre fez).
 * Acertou: a rodada acaba, então já vem a resposta aceita e a lista completa.
 * `confirm` = o jogador clicou no "Você quis dizer…?" (o servidor confere de novo).
 */
export function triviaAnswer(p: PromptWithCategory, text: unknown, confirm: unknown): TriviaAnswerResult {
  const t = typeof text === 'string' ? text.trim() : '';
  if (!t || t.length > MAX_INPUT) return { kind: 'invalid', error: 'resposta vazia ou longa demais' };
  const m = matchAnswer(t, p.answers);
  const accepted = m.kind === 'match' || (m.kind === 'suggest' && confirm === true) ? m.answer : null;
  if (accepted) {
    return { kind: 'match', answer: { id: accepted.id, name: accepted.name, rarity: accepted.rarity }, answers: publicAnswers(p) };
  }
  return m.kind === 'suggest' ? { kind: 'suggest', name: m.answer.name } : { kind: 'none' };
}

// ------------------------------------------------------------------ Jogador do dia

/** O que o site mostra de um jogador chutado (ou do secreto, no fim). Idade já calculada; sem data de nascimento. */
export function playerCard(p: ProPlayer, today: string): PlayerCard {
  return { id: p.id, nome: p.nome, time: p.time, pais: p.pais, funcao: p.funcao, agente: p.agente, estreia: p.estreia, idade: idadeEm(p.nascimento, today) };
}

export interface JogadorView {
  today: string;
  max: number;
  rows: { player: PlayerCard; cells: Celula[] }[];
  done: boolean;
  won: boolean;
  /** Só quando a partida acabou (acertou ou gastou os palpites). */
  secret?: PlayerCard;
}

export type Checked<T> = { ok: true; view: T } | { ok: false; error: string };

function readList(raw: unknown, max: number, what: string): string[] | string {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > max || !raw.every((x) => typeof x === 'string' && x.length > 0 && x.length <= 40)) {
    return `envie no máximo ${max} ${what}`;
  }
  return raw as string[];
}

/** Estado de uma partida do Jogador do dia a partir dos palpites (ids), sem revelar o secreto antes do fim. */
export function jogadorState(secret: ProPlayer, rawGuesses: unknown, today: string): Checked<JogadorView> {
  const guesses = readList(rawGuesses, MAX_PALPITES, 'palpites');
  if (typeof guesses === 'string') return { ok: false, error: guesses };
  if (new Set(guesses).size !== guesses.length) return { ok: false, error: 'palpite repetido' };
  const rows: JogadorView['rows'] = [];
  for (const id of guesses) {
    const p = playerById.get(id);
    if (!p) return { ok: false, error: 'jogador desconhecido' };
    const cells = compararPalpite(p, secret, today);
    if (rows.some((r) => acertou(r.cells))) return { ok: false, error: 'palpites depois do acerto' };
    rows.push({ player: playerCard(p, today), cells });
  }
  const won = rows.some((r) => acertou(r.cells));
  const done = won || rows.length >= MAX_PALPITES;
  return { ok: true, view: { today, max: MAX_PALPITES, rows, done, won, ...(done ? { secret: playerCard(secret, today) } : {}) } };
}

// ------------------------------------------------------------------ Top 5

export interface Top5View {
  evento: string;
  metrica: Top5Round['metrica'];
  titulo: string;
  explica: string;
  media: boolean;
  max: number;
  /** Os 5 itens na ordem inicial embaralhada, cada um com uma letra. Sem colocação nem valor. */
  items: { k: string; nome: string; time: string }[];
  attempts: { order: string; colors: ReturnType<typeof avaliarOrdem> }[];
  done: boolean;
  won: boolean;
  /** Só no fim: a ordem certa (1º → 5º), com a letra de cada item e o valor. */
  answer?: { k: string; nome: string; time: string; valor: string }[];
}

/** A parte comum dos jogos de ordenar 5 itens (Top 5 e Linha do tempo). */
export type OrdenarView = Pick<Top5View, 'max' | 'items' | 'attempts' | 'done' | 'won' | 'answer'>;

/**
 * Estado de um jogo de ordenar: `itens` na ordem certa ([nome, linha de baixo, valor já formatado]),
 * `initial[posição] = colocação real`; as tentativas chegam como letras. O valor só sai no fim.
 */
function ordenarState(itens: [string, string, string][], initial: number[], rawAttempts: unknown): Checked<OrdenarView> {
  const attempts = readList(rawAttempts, MAX_TENTATIVAS, 'tentativas');
  if (typeof attempts === 'string') return { ok: false, error: attempts };
  const orders: Ordem[] = [];
  for (const a of attempts) {
    const o = lettersToOrder(a, initial);
    if (!o) return { ok: false, error: 'ordem inválida' };
    if (orders.some(ordemCerta)) return { ok: false, error: 'tentativas depois do acerto' };
    if (orders.some((x) => codificar(x) === codificar(o))) return { ok: false, error: 'ordem repetida' };
    orders.push(o);
  }
  const won = orders.some(ordemCerta);
  const done = won || orders.length >= MAX_TENTATIVAS;
  return {
    ok: true,
    view: {
      max: MAX_TENTATIVAS,
      items: initial.map((real, i) => ({ k: LETRAS[i], nome: itens[real][0], time: itens[real][1] })),
      attempts: orders.map((o, i) => ({ order: attempts[i], colors: avaliarOrdem(o) })),
      done,
      won,
      ...(done ? { answer: itens.map(([nome, time, valor], real) => ({ k: LETRAS[initial.indexOf(real)], nome, time, valor })) } : {}),
    },
  };
}

/** Estado de uma partida do Top 5. `initial[posição] = colocação real`; as tentativas chegam como letras. */
export function top5State(round: Top5Round, initial: number[], rawAttempts: unknown): Checked<Top5View> {
  const m = METRICAS[round.metrica];
  const r = ordenarState(round.itens.map(([nome, time, valor]) => [nome, time, m.formata(valor)]), initial, rawAttempts);
  if (!r.ok) return r;
  return { ok: true, view: { evento: round.evento, metrica: round.metrica, titulo: m.titulo, explica: m.explica, media: m.media, ...r.view } };
}

// ------------------------------------------------------------------ Linha do tempo

/**
 * Estado de uma partida da Linha do tempo. `rodada` = os 5 itens do mais antigo ao mais recente.
 * Na tela vão o nome e o tipo do item; a data (e o campeão, nas finais) só no fim.
 */
export function linhaState(rodada: LTItem[], initial: number[], rawAttempts: unknown): Checked<OrdenarView> {
  return ordenarState(rodada.map((i) => [i.nome, LT_TIPO[i.tipo], ltDataTexto(i)]), initial, rawAttempts);
}

// ------------------------------------------------------------------ Maior ou menor

export interface MMView {
  temaId: string;
  evento: string;
  metrica: MMTema['metrica'];
  rotulo: string;
  explica: string;
  /** Comparações da partida (diária: RODADAS_DIARIA; livre: até acabar a lista). */
  total: number;
  /** Jogadores já com o valor à mostra: a referência inicial + um por palpite respondido. */
  shown: { nome: string; time: string; valor: number; texto: string }[];
  /** Próximo jogador a comparar (valor escondido), enquanto a partida não acabou. */
  next: { nome: string; time: string } | null;
  certos: number;
  done: boolean;
  errou: boolean;
}

/**
 * Estado do Maior ou menor a partir dos palpites. O valor de cada jogador só aparece
 * depois do palpite sobre ele; o próximo vem só com nome e time.
 */
export function mmState(tema: MMTema, seq: MMItem[], rawPalpites: unknown, daily: boolean): Checked<MMView> {
  const max = daily ? RODADAS_DIARIA : Math.max(0, seq.length - 1);
  const list = readList(rawPalpites, Math.max(1, max), 'palpites');
  if (typeof list === 'string') return { ok: false, error: list };
  if (!list.every((p) => p === 'maior' || p === 'menor')) return { ok: false, error: 'palpite inválido' };
  const palpites = list as Palpite[];
  const certos = acertos(seq, palpites);
  if (certos < palpites.length - 1) return { ok: false, error: 'palpites depois do erro' };
  const errou = certos < palpites.length;
  const done = errou || palpites.length >= seq.length - 1;
  const show = (j: MMItem) => ({ nome: j[0], time: j[1], valor: j[2], texto: mmFormata(tema.metrica, j[2]) });
  const m = METRICAS[tema.metrica];
  return {
    ok: true,
    view: {
      temaId: tema.id,
      evento: tema.evento,
      metrica: tema.metrica,
      rotulo: MM_ROTULO[tema.metrica],
      explica: m.explica,
      total: seq.length - 1,
      shown: seq.slice(0, palpites.length + 1).map(show),
      next: done ? null : { nome: seq[palpites.length + 1][0], time: seq[palpites.length + 1][1] },
      certos,
      done,
      errou,
    },
  };
}

// ------------------------------------------------------------------ Conexões

export interface CXGrupoView {
  /** Cor do grupo (0–3). */
  cor: number;
  titulo: string;
  itens: string[];
}

export interface CXView {
  max: number;
  /** Peças ainda no quadro, na ordem embaralhada, cada uma com a sua letra. */
  pecas: { k: string; nome: string }[];
  /** Grupos já acertados, na ordem em que saíram. */
  resolvidos: CXGrupoView[];
  jogadas: { letras: string; ok: boolean; quase: boolean }[];
  erros: number;
  done: boolean;
  won: boolean;
  /** Só no fim: os grupos que faltaram. */
  resto?: CXGrupoView[];
  /** Só no fim: a cor do grupo de cada peça de cada palpite (para o card de compartilhar). */
  cores?: number[][];
}

/** Estado do Conexões a partir dos palpites (4 letras cada). O grupo de uma peça só sai quando o grupo é resolvido ou no fim. */
export function conexoesState(quadro: CXQuadro, rawPalpites: unknown): Checked<CXView> {
  // No máximo 3 acertos + MAX_ERROS erros, ou 4 acertos + (MAX_ERROS − 1) erros.
  const lista = readList(rawPalpites, POR_GRUPO + MAX_ERROS - 1, 'palpites');
  if (typeof lista === 'string') return { ok: false, error: lista };
  const palpites = lista.map(lerPalpiteCX);
  if (palpites.some((p) => !p)) return { ok: false, error: 'palpite inválido' };
  const r = jogarCX(quadro, palpites as string[]);
  if (typeof r === 'string') return { ok: false, error: r };
  const grupo = (g: number): CXGrupoView => ({ cor: g, titulo: quadro.grupos[g].titulo, itens: quadro.grupos[g].itens });
  const nome = (i: number) => quadro.grupos[quadro.pecas[i][0]].itens[quadro.pecas[i][1]];
  return {
    ok: true,
    view: {
      max: MAX_ERROS,
      pecas: quadro.pecas.flatMap(([g], i) => (r.resolvidos.includes(g) ? [] : [{ k: LETRAS_CX[i], nome: nome(i) }])),
      resolvidos: r.resolvidos.map(grupo),
      jogadas: r.jogadas.map((j) => ({ letras: j.letras, ok: j.grupo !== null, quase: j.quase })),
      erros: r.erros,
      done: r.done,
      won: r.won,
      ...(r.done
        ? {
            resto: quadro.grupos.map((_, g) => g).filter((g) => !r.resolvidos.includes(g)).map(grupo),
            cores: r.jogadas.map((j) => [...j.letras].map((c) => quadro.pecas[LETRAS_CX.indexOf(c)][0])),
          }
        : {}),
    },
  };
}

// ------------------------------------------------------------------ Trajetória

export interface TrajView {
  max: number;
  /** Quantos times a carreira tem (os que ainda não apareceram ficam como "?"). */
  total: number;
  /** Passagens já reveladas, da mais antiga para a mais recente. */
  passagens: Passagem[];
  /** Pistas extras, quando os times acabam. */
  pais?: string;
  funcao?: string;
  guesses: { id: string; nome: string }[];
  done: boolean;
  won: boolean;
  /** Só no fim. */
  secret?: { id: string; nome: string; passagens: Passagem[]; pais: string; funcao: string };
}

/** Estado da Trajetória a partir dos palpites (ids). Os times seguintes e o nome só saem com os erros ou no fim. */
export function trajetoriaState(secret: TrajJogador, rawGuesses: unknown): Checked<TrajView> {
  const guesses = readList(rawGuesses, MAX_PALPITES_TRAJ, 'palpites');
  if (typeof guesses === 'string') return { ok: false, error: guesses };
  if (new Set(guesses).size !== guesses.length) return { ok: false, error: 'palpite repetido' };
  if (guesses.some((id) => !trajById.has(id))) return { ok: false, error: 'jogador desconhecido' };
  const hit = guesses.indexOf(secret.id);
  if (hit !== -1 && hit !== guesses.length - 1) return { ok: false, error: 'palpites depois do acerto' };
  const won = hit !== -1;
  const done = won || guesses.length >= MAX_PALPITES_TRAJ;
  const erros = won ? guesses.length - 1 : guesses.length;
  const ficha = playerById.get(secret.id)!;
  const extras = done ? EXTRAS_TRAJ.length : extrasVisiveis(secret.times.length, erros);
  return {
    ok: true,
    view: {
      max: MAX_PALPITES_TRAJ,
      total: secret.times.length,
      passagens: done ? secret.times : secret.times.slice(0, passagensVisiveis(secret.times.length, erros)),
      ...(extras >= 1 ? { pais: ficha.pais } : {}),
      ...(extras >= 2 ? { funcao: ficha.funcao } : {}),
      guesses: guesses.map((id) => ({ id, nome: trajById.get(id)!.nome })),
      done,
      won,
      ...(done ? { secret: { id: secret.id, nome: secret.nome, passagens: secret.times, pais: ficha.pais, funcao: ficha.funcao } } : {}),
    },
  };
}

// ------------------------------------------------------------------ Agente do dia

export interface AgenteView {
  max: number;
  /** Cada palpite com a ficha do agente chutado (dados públicos) e as cores. */
  rows: { agente: AgenteFicha; cells: CelulaAg[] }[];
  done: boolean;
  won: boolean;
  /** Só no fim. */
  secret?: AgenteFicha;
}

/** Estado do Agente do dia a partir dos palpites (ids). O secreto só sai no fim. */
export function agenteState(secret: AgenteFicha, rawGuesses: unknown): Checked<AgenteView> {
  const guesses = readList(rawGuesses, MAX_PALPITES_AG, 'palpites');
  if (typeof guesses === 'string') return { ok: false, error: guesses };
  if (new Set(guesses).size !== guesses.length) return { ok: false, error: 'palpite repetido' };
  if (guesses.some((id) => !agenteById.has(id))) return { ok: false, error: 'agente desconhecido' };
  const hit = guesses.indexOf(secret.id);
  if (hit !== -1 && hit !== guesses.length - 1) return { ok: false, error: 'palpites depois do acerto' };
  const won = hit !== -1;
  const done = won || guesses.length >= MAX_PALPITES_AG;
  const rows = guesses.map((id) => {
    const agente = agenteById.get(id)!;
    return { agente, cells: compararAgente(agente, secret) };
  });
  return { ok: true, view: { max: MAX_PALPITES_AG, rows, done, won, ...(done ? { secret } : {}) } };
}

// ------------------------------------------------------------------ Habilidade do dia

export interface HabView {
  max: number;
  /** A descrição: palavra à mostra (texto) ou escondida (número de letras). */
  palavras: Palavra[];
  /** Pistas extras, depois de alguns erros. */
  tecla?: Tecla;
  funcao?: string;
  guesses: { id: string; nome: string }[];
  /** Acabaram os palpites (acertou ou gastou todos). */
  done: boolean;
  won: boolean;
  /** Acertou o agente: o bônus de escolher o nome da habilidade (uma tentativa). */
  bonus?: { opcoes: string[]; escolha?: string; certo?: boolean };
  /** Partida inteira acabou (perdeu, ou acertou e respondeu o bônus). */
  fim: boolean;
  /** Só no fim. */
  secret?: { agente: string; agenteNome: string; nome: string; tecla: Tecla; descricao: string };
}

/**
 * Estado da Habilidade do dia a partir dos palpites (ids de agentes) e da escolha do bônus (nome da habilidade).
 * O nome da habilidade nunca sai antes do fim: com o acerto vêm só as 4 opções do bônus.
 */
export function habilidadeState(secret: Habilidade, rawGuesses: unknown, rawBonus: unknown): Checked<HabView> {
  const guesses = readList(rawGuesses, MAX_PALPITES_HAB, 'palpites');
  if (typeof guesses === 'string') return { ok: false, error: guesses };
  if (new Set(guesses).size !== guesses.length) return { ok: false, error: 'palpite repetido' };
  if (guesses.some((id) => !agenteById.has(id))) return { ok: false, error: 'agente desconhecido' };
  const hit = guesses.indexOf(secret.agente);
  if (hit !== -1 && hit !== guesses.length - 1) return { ok: false, error: 'palpites depois do acerto' };
  const won = hit !== -1;
  const done = won || guesses.length >= MAX_PALPITES_HAB;
  const erros = won ? guesses.length - 1 : guesses.length;
  const opcoes = won ? todasHabilidades.filter((h) => h.agente === secret.agente).map((h) => h.nome).sort((a, b) => a.localeCompare(b, 'pt-BR')) : [];
  let escolha: string | undefined;
  if (rawBonus !== undefined && rawBonus !== null && rawBonus !== '') {
    if (!won) return { ok: false, error: 'bônus sem acerto' };
    if (typeof rawBonus !== 'string' || !opcoes.includes(rawBonus)) return { ok: false, error: 'opção inválida' };
    escolha = rawBonus;
  }
  const fim = done && (!won || escolha !== undefined);
  const agente = agenteById.get(secret.agente)!;
  return {
    ok: true,
    view: {
      max: MAX_PALPITES_HAB,
      palavras: descricaoVisivel(secret, agente.nome, erros, fim),
      ...(erros >= ERROS_TECLA || fim ? { tecla: secret.tecla } : {}),
      ...(erros >= ERROS_FUNCAO || done ? { funcao: agente.funcao } : {}),
      guesses: guesses.map((id) => ({ id, nome: agenteById.get(id)!.nome })),
      done,
      won,
      ...(won ? { bonus: { opcoes, ...(escolha !== undefined ? { escolha, certo: escolha === secret.nome } : {}) } } : {}),
      fim,
      ...(fim ? { secret: { agente: secret.agente, agenteNome: agente.nome, nome: secret.nome, tecla: secret.tecla, descricao: secret.descricao } } : {}),
    },
  };
}

// ------------------------------------------------------------------ Arma do dia

export interface ArmaView {
  max: number;
  /** Cada palpite com a ficha da arma chutada (dados públicos) e as cores. */
  rows: { arma: ArmaFicha; cells: CelulaArma[] }[];
  done: boolean;
  won: boolean;
  /** Só no fim. */
  secret?: ArmaFicha;
}

/** Estado da Arma do dia a partir dos palpites (ids). A secreta só sai no fim. */
export function armaState(secret: ArmaFicha, rawGuesses: unknown): Checked<ArmaView> {
  const guesses = readList(rawGuesses, MAX_PALPITES_ARMA, 'palpites');
  if (typeof guesses === 'string') return { ok: false, error: guesses };
  if (new Set(guesses).size !== guesses.length) return { ok: false, error: 'palpite repetido' };
  if (guesses.some((id) => !armaById.has(id))) return { ok: false, error: 'arma desconhecida' };
  const hit = guesses.indexOf(secret.id);
  if (hit !== -1 && hit !== guesses.length - 1) return { ok: false, error: 'palpites depois do acerto' };
  const won = hit !== -1;
  const done = won || guesses.length >= MAX_PALPITES_ARMA;
  const rows = guesses.map((id) => {
    const arma = armaById.get(id)!;
    return { arma, cells: compararArma(arma, secret) };
  });
  return { ok: true, view: { max: MAX_PALPITES_ARMA, rows, done, won, ...(done ? { secret } : {}) } };
}

// ------------------------------------------------------------------ Frase do dia

export interface FraseView {
  max: number;
  /** A fala: original em inglês e tradução livre (à mostra desde o começo). */
  en: string;
  pt: string;
  /** Pistas que aparecem com os erros. */
  funcao?: string;
  genero?: string;
  guesses: { id: string; nome: string }[];
  /** Acabaram os palpites (acertou ou gastou todos). */
  done: boolean;
  won: boolean;
  /** Acertou o agente: o bônus de dizer a situação da fala (uma tentativa). */
  bonus?: { opcoes: Situacao[]; escolha?: Situacao; certo?: boolean };
  /** Partida inteira acabou (perdeu, ou acertou e respondeu o bônus). */
  fim: boolean;
  /** Só no fim. */
  secret?: { agente: string; agenteNome: string; situacao: Situacao };
}

/** Estado da Frase do dia a partir dos palpites (ids de agentes) e da escolha do bônus (id da situação). */
export function fraseState(secret: Frase, rawGuesses: unknown, rawBonus: unknown): Checked<FraseView> {
  const guesses = readList(rawGuesses, MAX_PALPITES_FRASE, 'palpites');
  if (typeof guesses === 'string') return { ok: false, error: guesses };
  if (new Set(guesses).size !== guesses.length) return { ok: false, error: 'palpite repetido' };
  if (guesses.some((id) => !agenteById.has(id))) return { ok: false, error: 'agente desconhecido' };
  const hit = guesses.indexOf(secret.agente);
  if (hit !== -1 && hit !== guesses.length - 1) return { ok: false, error: 'palpites depois do acerto' };
  const won = hit !== -1;
  const done = won || guesses.length >= MAX_PALPITES_FRASE;
  const erros = won ? guesses.length - 1 : guesses.length;
  const opcoes = won ? opcoesBonusFrase(secret) : [];
  let escolha: Situacao | undefined;
  if (rawBonus !== undefined && rawBonus !== null && rawBonus !== '') {
    if (!won) return { ok: false, error: 'bônus sem acerto' };
    if (typeof rawBonus !== 'string' || !(opcoes as string[]).includes(rawBonus)) return { ok: false, error: 'opção inválida' };
    escolha = rawBonus as Situacao;
  }
  const fim = done && (!won || escolha !== undefined);
  const agente = agenteById.get(secret.agente)!;
  return {
    ok: true,
    view: {
      max: MAX_PALPITES_FRASE,
      en: secret.en,
      pt: secret.pt,
      ...(erros >= ERROS_FUNCAO_FRASE || done ? { funcao: agente.funcao } : {}),
      ...(erros >= ERROS_GENERO_FRASE || done ? { genero: agente.genero } : {}),
      guesses: guesses.map((id) => ({ id, nome: agenteById.get(id)!.nome })),
      done,
      won,
      ...(won ? { bonus: { opcoes, ...(escolha !== undefined ? { escolha, certo: escolha === secret.situacao } : {}) } } : {}),
      fim,
      ...(fim ? { secret: { agente: secret.agente, agenteNome: agente.nome, situacao: secret.situacao } } : {}),
    },
  };
}

// ------------------------------------------------------------------ Ranking do dia

export interface RankingView {
  evento: string;
  metrica: RankingRodada['metrica'];
  titulo: string;
  explica: string;
  /** As médias só contam quem jogou 200 rounds ou mais. */
  media: boolean;
  max: number;
  /** As 12 opções, sempre na mesma ordem (sem dizer quais são do top 5). */
  opcoes: OpcaoRk[];
  /** Cada tentativa: os índices das 5 opções escolhidas (1º ao 5º) e a cor de cada posição. */
  tentativas: { palpite: number[]; cores: Cor[] }[];
  done: boolean;
  won: boolean;
  /** Só no fim: os 12 na ordem real (1º ao 12º), com o valor formatado e o índice da opção. */
  secret?: { opcao: number; nome: string; time: string; valor: string }[];
}

/** Estado do Ranking do dia a partir das tentativas ("3,7,0,11,5"). O gabarito só sai no fim. */
export function rankingState(r: RankingRodada, rawTentativas: unknown): Checked<RankingView> {
  const lidas = readList(rawTentativas, MAX_TENTATIVAS_RK, 'tentativas');
  if (typeof lidas === 'string') return { ok: false, error: lidas };
  const palpites = lidas.map(decodificarRk);
  if (palpites.some((p) => !p)) return { ok: false, error: 'tentativa inválida: escolha 5 jogadores diferentes' };
  const gab = gabaritoRk(r);
  const tentativas = (palpites as number[][]).map((palpite) => ({ palpite, cores: avaliarRk(palpite, gab) }));
  const hit = tentativas.findIndex((t) => acertouRk(t.cores));
  if (hit !== -1 && hit !== tentativas.length - 1) return { ok: false, error: 'tentativas depois do acerto' };
  const won = hit !== -1;
  const done = won || tentativas.length >= MAX_TENTATIVAS_RK;
  const m = METRICAS[r.metrica];
  const ops = opcoesRk(r);
  const todos = [...r.itens, ...r.iscas];
  return {
    ok: true,
    view: {
      evento: r.evento,
      metrica: r.metrica,
      titulo: m.titulo,
      explica: m.explica,
      media: m.media,
      max: MAX_TENTATIVAS_RK,
      opcoes: ops.map(({ nome, time }) => ({ nome, time })),
      tentativas,
      done,
      won,
      ...(done
        ? { secret: todos.map(([nome, time, valor], lugar) => ({ opcao: ops.findIndex((o) => o.lugar === lugar), nome, time, valor: m.formata(valor) })) }
        : {}),
    },
  };
}
