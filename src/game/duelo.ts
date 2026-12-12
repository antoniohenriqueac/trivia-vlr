import { lerOpcoesMapas1x1, type OpcoesMapas1x1, type PalpiteRede, type RodadaPublica, type RodadaRevelada } from './mapas';

/**
 * Duelo de Mapas (a regra do modo ranked): os dois veem o MESMO lugar ao mesmo tempo e
 * marcam no minimapa. Quem chega mais perto tira vida do outro: o dano é a diferença de
 * pontos da rodada — ou, se for maior, a diferença de distância em px (os pontos zeram a 350 px;
 * sem isso, dois palpites longe quase não tiravam vida) — vezes o multiplicador. Quem não palpita
 * ou erra o mapa conta como DIST_SEM_PALPITE. O primeiro palpite aperta o relógio do outro
 * (APRESSA_MS). Acaba quando a vida de alguém zera (MAX_RODADAS é só um teto de segurança).
 *
 * Aqui ficam só constantes, contas puras e os tipos do que o servidor mostra — nada de gabarito.
 */

export const VIDA_INICIAL = 6000;
/** Tempo máximo de uma rodada, enquanto ninguém palpitou. */
export const RODADA_DUELO_MS = 40_000;
/** Depois do primeiro palpite, quanto tempo sobra para o outro. */
export const APRESSA_MS = 10_000;
/** Pausa entre rodadas, com os dois palpites e o dano na tela. */
export const REVELA_DUELO_MS = 6_000;
/**
 * A partida vai até a vida de alguém zerar. Este teto é só de segurança (dois jogadores parados,
 * rodada após rodada, não prendem a sala para sempre): chegou aqui, vence quem tiver mais vida.
 * Com o multiplicador crescendo a cada rodada, uma partida de verdade acaba muito antes.
 */
export const MAX_RODADAS = 40;
/** Até esta rodada (1-based) o multiplicador da rodada é ×1; depois sobe PASSO_RODADA por rodada. */
export const RODADAS_SEM_ESCALADA = 5;
export const PASSO_RODADA = 0.5;
export const PASSO_SEQUENCIA = 0.5;
export const TETO_SEQUENCIA = 3;
/**
 * Zoom das rodadas de detalhe: o alvo é o DETALHE marcado na foto (o lugar do que aparece no
 * recorte, não o da câmera). Só nas fotos com detalhe publicado; as outras vêm inteiras.
 */
export const ZOOM_ALVO = 3.5;
/** A partir desta rodada (0-based) as fotos vêm com o mapa escondido. */
export const RODADA_MAPA_OCULTO = 9;

/** Multiplicador pela sequência: `vitorias` = rodadas seguidas que o jogador JÁ tinha vencido antes desta. */
export const multSequencia = (vitorias: number) => Math.min(TETO_SEQUENCIA, 1 + PASSO_SEQUENCIA * Math.max(0, vitorias));

/** Multiplicador da rodada (0-based): ×1 nas primeiras, depois cresce para a partida acabar. */
export const multRodada = (rodada: number) => 1 + PASSO_RODADA * Math.max(0, rodada + 1 - RODADAS_SEM_ESCALADA);

/** Multiplicador total de uma rodada vencida por quem tinha `vitorias` seguidas. */
export const multDuelo = (rodada: number, vitorias: number) => multSequencia(vitorias) * multRodada(rodada);

/** Dano da rodada: diferença de pontos × multiplicador (arredondado). */
export const danoDuelo = (pontosVencedor: number, pontosPerdedor: number, mult: number) =>
  Math.max(0, Math.round((pontosVencedor - pontosPerdedor) * mult));

/**
 * Distância (px de minimapa) de quem não palpitou ou errou o mapa escondido. Igual ao máximo de
 * pontos da rodada, para a base do dano nunca passar de 1000 (acerto perfeito contra ninguém).
 */
export const DIST_SEM_PALPITE = 1000;
/** A distância que vale no duelo: a do palpite, ou DIST_SEM_PALPITE (que também é o teto). */
export const distDuelo = (dist: number | null) => (dist === null || !Number.isFinite(dist) ? DIST_SEM_PALPITE : Math.min(DIST_SEM_PALPITE, Math.max(0, dist)));

export interface PalpiteDoDuelo {
  pontos: number;
  /** null = sem palpite ou mapa errado. */
  dist: number | null;
}

/** Quem venceu a rodada (0 ou 1): mais pontos; no empate de pontos, quem ficou mais perto. null = empate. */
export function vencedorDuelo(a: PalpiteDoDuelo, b: PalpiteDoDuelo): 0 | 1 | null {
  if (a.pontos !== b.pontos) return a.pontos > b.pontos ? 0 : 1;
  const da = Math.round(distDuelo(a.dist));
  const db = Math.round(distDuelo(b.dist));
  return da === db ? null : da < db ? 0 : 1;
}

/** Base do dano (antes do multiplicador): a diferença de pontos ou a de distância em px, a que for maior. */
export const baseDuelo = (vencedor: PalpiteDoDuelo, perdedor: PalpiteDoDuelo) =>
  Math.max(0, vencedor.pontos - perdedor.pontos, Math.round(distDuelo(perdedor.dist)) - Math.round(distDuelo(vencedor.dist)));

/**
 * A conta do dano em texto, a partir do que ficou gravado: "600 de diferença ×2" quando o dano veio
 * dos pontos, "225 px mais perto ×2" quando veio da distância.
 */
export function contaDuelo(dano: number, mult: number, diferencaDePontos: number): string {
  const { base, porPontos } = baseDaConta(dano, mult, diferencaDePontos);
  return `${base.toLocaleString('pt-BR')} ${porPontos ? 'de diferença' : 'px mais perto'} ${fmtMult(mult)}`;
}

/** De onde o dano gravado saiu: a base (antes do multiplicador) e se ela foi a diferença de pontos ou a de distância. */
export function baseDaConta(dano: number, mult: number, diferencaDePontos: number): { base: number; porPontos: boolean } {
  const porPontos = Math.abs(Math.abs(diferencaDePontos) * mult - dano) < 1;
  return { base: porPontos ? Math.abs(diferencaDePontos) : Math.round(dano / (mult || 1)), porPontos };
}

/** "×1,5" */
export const fmtMult = (m: number) => `×${String(Math.round(m * 100) / 100).replace('.', ',')}`;

// ---------------------------------------------------------------- o que o servidor mostra

/** Rodada em jogo (sem posição). */
export interface DueloAtual extends RodadaPublica {
  /** 1 = foto inteira; maior = recorte (o mesmo para os dois, sorteado por `sal`). */
  zoom: number;
  /** Mapa escondido: o palpite precisa trazer o mapa escolhido. */
  oculto: boolean;
  euPalpitei: boolean;
  oppPalpitou: boolean;
}

/** Rodada fechada: a resposta, os dois palpites e o dano. */
export interface DueloRodada extends RodadaRevelada {
  zoom: number;
  oculto: boolean;
  opp: Pick<RodadaRevelada, 'palpite' | 'dist' | 'pontos' | 'mapaErrado'>;
  /** Quem levou o dano (null = empate na rodada). */
  alvo: 'me' | 'opp' | null;
  dano: number;
  mult: number;
}

export interface DueloView {
  /** O servidor aceita o ponto marcado sem confirmar (rascunho), que vale se o tempo acabar. Ausente em servidor antigo. */
  rascunhos?: boolean;
  total: number;
  /** Rodada atual (0-based). */
  round: number;
  roundStart: number;
  roundEnd: number;
  /** Rodada fechada: mostrando a resposta até este instante. */
  revealUntil: number | null;
  vidaMax: number;
  vida: { me: number; opp: number };
  /** Rodadas seguidas vencidas por cada um. */
  sequencia: { me: number; opp: number };
  /** Multiplicador se EU vencer a rodada em jogo (ou a próxima, com a rodada fechada) / se o oponente vencer. */
  mult: { me: number; opp: number };
  /** Sal público do recorte das fotos (igual para os dois). */
  sal: string;
  atual: DueloAtual | null;
  rodadas: DueloRodada[];
}

export type PalpiteDuelo = PalpiteRede;

/**
 * Opção da sala de Duelo (só entre amigos; a fila do competitivo é sempre misturada):
 * só fotos com zoom 3,5× (sem mapa escondido), só fotos inteiras ou só nomes de callout. Sem opção, igual ao competitivo.
 */
export interface OpcoesDuelo {
  tipo: 'foto' | 'detalhe' | 'nome';
}

/** Lê a opção vinda da rede: undefined/null = misturado; 'erro' = inválida. */
export function lerOpcoesDuelo(raw: unknown): OpcoesDuelo | null | 'erro' {
  if (raw === undefined || raw === null) return null;
  const t = (raw as { tipo?: unknown }).tipo;
  return typeof raw === 'object' && (t === 'foto' || t === 'detalhe' || t === 'nome') ? { tipo: t } : 'erro';
}

export const ESCOLHAS_DUELO: { tipo: 'misto' | OpcoesDuelo['tipo']; nome: string; desc: string }[] = [
  { tipo: 'misto', nome: '🏆 Como no competitivo', desc: 'fotos com zoom 3,5×; da rodada 10 em diante, mapa escondido' },
  { tipo: 'detalhe', nome: '🔍 Só fotos com zoom 3,5×', desc: 'um pedaço ampliado da foto: onde fica o que aparece nele?' },
  { tipo: 'foto', nome: '📷 Só fotos inteiras', desc: 'a foto sem zoom: de onde ela foi tirada?' },
  { tipo: 'nome', nome: '🏷️ Só callouts', desc: 'onde fica o lugar com esse nome?' },
];

export const nomeOpcoesDuelo = (o: OpcoesDuelo | null | undefined) => (!o ? '' : o.tipo === 'nome' ? 'Só callouts' : o.tipo === 'detalhe' ? 'Só fotos com zoom 3,5×' : 'Só fotos inteiras');

/** Opções de uma sala, conforme o modo: o Mapas e o Duelo têm; os outros, não. */
export type OpcoesSala = OpcoesMapas1x1 | OpcoesDuelo;
export function lerOpcoesSala(mode: unknown, raw: unknown): OpcoesSala | null | 'erro' {
  return mode === 'mapas' ? lerOpcoesMapas1x1(raw) : mode === 'duelo' ? lerOpcoesDuelo(raw) : null;
}
export const opcoesMapas = (o: OpcoesSala | null | undefined): OpcoesMapas1x1 | null => (o && 'variante' in o ? o : null);
export const opcoesDuelo = (o: OpcoesSala | null | undefined): OpcoesDuelo | null => (o && 'tipo' in o ? o : null);
