import { cxFontes } from '../../data/conexoes';
import { ltItens } from '../../data/linha-do-tempo';
import { trajJogadores } from '../../data/trajetoria';
import { mmTemaById, mmTemas } from '../../data/maiormenor';
import { playerById, players } from '../../data/players';
import { top5ById, top5Rounds } from '../../data/top5';
import type { MMTema } from '../../../src/data/maiormenor';
import type { ProPlayer } from '../../../src/data/players';
import type { Top5Round } from '../../../src/data/top5';
import { addDays, hashString, pickDaily } from '../../../src/game/daily';
import { jogadorDoDia } from '../../../src/game/jogador';
import { gerarQuadro, type CXQuadro } from '../../../src/game/conexoes';
import { rodadaLinha } from '../../../src/game/linha';
import { trajetoriaDoDia, type TrajJogador } from '../../../src/game/trajetoria';
import { agenteDoDia } from '../../../src/game/agente';
import { armaDoDia } from '../../../src/game/arma';
import { habilidadeDoDia, type Habilidade } from '../../../src/game/habilidade';
import { habilidades } from '../../data/habilidades-dia';
import { fraseDoDia, type Frase } from '../../../src/game/frase';
import { frases } from '../../data/frases-dia';
import { rankingDoDia, type RankingRodada } from '../../../src/game/rankingdia';
import { rodadasRanking } from '../../data/ranking-dia';
import { AGENTES_DIA, type AgenteFicha } from '../../../src/data/agentes-dia';
import { ARMAS_DIA, type ArmaFicha } from '../../../src/data/armas-dia';
import type { LTItem } from '../../../src/data/linha';
import { temaDoDia } from '../../../src/game/maiormenor';
import { PROMPTS_PER_GAME } from '../../../src/game/scoring';
import { top5DoDia } from '../../../src/game/top5';
import { serverPrompts } from '../catalog';
import { saltFor, type Calendar } from './calendar';

/**
 * "Do dia" de cada jogo, no servidor. Antes de `cal.since` é o sorteio público de
 * sempre (as mesmas funções de src/game); a partir dele, o sorteio mistura o sal
 * secreto (ver ./calendar.ts) e os ciclos sem repetição recomeçam em `since`.
 */

/** Ids das perguntas da Trivia diária da data. */
export function triviaDailyIds(date: string, cal: Calendar | null | undefined): string[] {
  const salt = saltFor(date, cal);
  return pickDaily(salt ? `${date}|${salt}` : date, serverPrompts, PROMPTS_PER_GAME).map((p) => p.id);
}

export function jogadorDoDiaServer(date: string, cal: Calendar | null | undefined): ProPlayer {
  const salt = saltFor(date, cal);
  return salt ? jogadorDoDia(date, players, `jogador-do-dia|${salt}`, cal!.since) : jogadorDoDia(date, players);
}

export function top5DoDiaServer(date: string, cal: Calendar | null | undefined): Top5Round {
  const salt = saltFor(date, cal);
  return salt ? top5DoDia(date, top5Rounds, `top5|${salt}`, cal!.since) : top5DoDia(date, top5Rounds);
}

export function mmTemaDoDia(date: string, cal: Calendar | null | undefined): MMTema {
  const salt = saltFor(date, cal);
  return salt ? temaDoDia(date, mmTemas, `maior-ou-menor|${salt}`, cal!.since) : temaDoDia(date, mmTemas);
}

/** Semente da sequência do Maior ou menor diário (antes: a própria data). */
export function mmSementeDoDia(date: string, cal: Calendar | null | undefined): string {
  const salt = saltFor(date, cal);
  return salt ? `${date}|${salt}` : date;
}

/** Os 5 itens da Linha do tempo da data, do mais antigo ao mais recente. */
export function linhaDoDia(date: string, cal: Calendar | null | undefined): LTItem[] {
  const salt = saltFor(date, cal);
  return rodadaLinha(ltItens, salt ? `${date}|${salt}` : date);
}

/** Linha do tempo do modo livre: sai da semente (assinada) da partida + sal. */
export const linhaLivre = (seed: string, cal: Calendar): LTItem[] => rodadaLinha(ltItens, `livre|${cal.salt}|${seed}`);

/** Quadro do Conexões da data. */
export function conexoesDoDia(date: string, cal: Calendar | null | undefined): CXQuadro {
  const salt = saltFor(date, cal);
  return gerarQuadro(cxFontes, salt ? `${date}|${salt}` : date);
}

export const conexoesLivre = (seed: string, cal: Calendar): CXQuadro => gerarQuadro(cxFontes, `livre|${cal.salt}|${seed}`);

export function trajetoriaDoDiaServer(date: string, cal: Calendar | null | undefined): TrajJogador {
  const salt = saltFor(date, cal);
  return salt ? trajetoriaDoDia(date, trajJogadores, `trajetoria|${salt}`, cal!.since) : trajetoriaDoDia(date, trajJogadores);
}

export function agenteDoDiaServer(date: string, cal: Calendar | null | undefined): AgenteFicha {
  const salt = saltFor(date, cal);
  return salt ? agenteDoDia(date, AGENTES_DIA, `agente-do-dia|${salt}`, cal!.since) : agenteDoDia(date, AGENTES_DIA);
}

export function armaDoDiaServer(date: string, cal: Calendar | null | undefined): ArmaFicha {
  const salt = saltFor(date, cal);
  return salt ? armaDoDia(date, ARMAS_DIA, `arma-do-dia|${salt}`, cal!.since) : armaDoDia(date, ARMAS_DIA);
}

export function fraseDoDiaServer(date: string, cal: Calendar | null | undefined): Frase {
  const salt = saltFor(date, cal);
  return salt ? fraseDoDia(date, frases, `frase-do-dia|${salt}`, cal!.since) : fraseDoDia(date, frases);
}

/**
 * Rodada do Ranking do dia. As perguntas são as mesmas do Top 5: se cair a mesma do Top 5 do dia, vai a de um
 * segundo sorteio (para um jogo não entregar o outro).
 */
export function rankingDoDiaServer(date: string, cal: Calendar | null | undefined): RankingRodada {
  const salt = saltFor(date, cal);
  const sorteio = (extra: string) =>
    salt ? rankingDoDia(date, rodadasRanking, `ranking-dia${extra}|${salt}`, cal!.since) : rankingDoDia(date, rodadasRanking, `ranking-dia${extra}`);
  const r = sorteio('');
  return r.id === top5DoDiaServer(date, cal).id ? sorteio('|2') : r;
}

export function habilidadeDoDiaServer(date: string, cal: Calendar | null | undefined): Habilidade {
  const salt = saltFor(date, cal);
  return salt ? habilidadeDoDia(date, habilidades, `habilidade-do-dia|${salt}`, cal!.since) : habilidadeDoDia(date, habilidades);
}

// ------------------------------------------------------------------ modos livres

/** Escolhe um item pela semente (assinada) da partida + sal, fora dos itens de `evitar`. */
function porSemente<T extends { id: string }>(itens: T[], seed: string, cal: Calendar, sal: string, evitar: Set<string>): T {
  const pool = itens.filter((x) => !evitar.has(x.id)).sort((a, b) => a.id.localeCompare(b.id));
  const lista = pool.length ? pool : [...itens].sort((a, b) => a.id.localeCompare(b.id));
  return lista[hashString(`${sal}|${cal.salt}|${seed}`) % lista.length];
}

/** Datas cujas diárias o modo livre não deve estragar: ontem e hoje (amanhã NÃO, para não dar pista dela). */
const vizinhas = (today: string) => [addDays(today, -1), today];

/** `issued` = data em que a semente foi emitida (vem dentro dela). */
export function jogadorLivre(seed: string, cal: Calendar, issued: string): ProPlayer {
  const evitar = new Set(vizinhas(issued).map((d) => jogadorDoDiaServer(d, cal).id));
  return porSemente(players, seed, cal, 'jogador-livre', evitar);
}

export function top5Livre(seed: string, cal: Calendar, issued: string): Top5Round {
  const evitar = new Set(vizinhas(issued).map((d) => top5DoDiaServer(d, cal).id));
  return porSemente(top5Rounds, seed, cal, 'top5-livre', evitar);
}

export function mmLivre(seed: string, cal: Calendar, issued: string): MMTema {
  const evitar = new Set(vizinhas(issued).map((d) => mmTemaDoDia(d, cal).id));
  return porSemente(mmTemas, seed, cal, 'mm-livre', evitar);
}

export function trajetoriaLivre(seed: string, cal: Calendar, issued: string): TrajJogador {
  const evitar = new Set(vizinhas(issued).map((d) => trajetoriaDoDiaServer(d, cal).id));
  return porSemente(trajJogadores, seed, cal, 'trajetoria-livre', evitar);
}

export function agenteLivre(seed: string, cal: Calendar, issued: string): AgenteFicha {
  const evitar = new Set(vizinhas(issued).map((d) => agenteDoDiaServer(d, cal).id));
  return porSemente(AGENTES_DIA, seed, cal, 'agente-livre', evitar);
}

export function armaLivre(seed: string, cal: Calendar, issued: string): ArmaFicha {
  const evitar = new Set(vizinhas(issued).map((d) => armaDoDiaServer(d, cal).id));
  return porSemente(ARMAS_DIA, seed, cal, 'arma-livre', evitar);
}

export function fraseLivre(seed: string, cal: Calendar, issued: string): Frase {
  const evitar = new Set(vizinhas(issued).map((d) => fraseDoDiaServer(d, cal).id));
  return porSemente(frases, seed, cal, 'frase-livre', evitar);
}

export function rankingLivre(seed: string, cal: Calendar, issued: string): RankingRodada {
  const evitar = new Set(vizinhas(issued).flatMap((d) => [rankingDoDiaServer(d, cal).id, top5DoDiaServer(d, cal).id]));
  return porSemente(rodadasRanking, seed, cal, 'ranking-livre', evitar);
}

export function habilidadeLivre(seed: string, cal: Calendar, issued: string): Habilidade {
  const evitar = new Set(vizinhas(issued).map((d) => habilidadeDoDiaServer(d, cal).id));
  return porSemente(habilidades, seed, cal, 'habilidade-livre', evitar);
}

export { mmTemaById, playerById, top5ById };
