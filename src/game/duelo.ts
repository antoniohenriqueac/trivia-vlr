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
export const RODADA_DUELO_MS = 30_000;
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

/**
 * Quem venceu a rodada (0 ou 1): mais pontos. Com os mesmos pontos é empate (null), e ninguém perde vida —
 * 1000 × 1000 não vira dano por causa de 1 px. Só com os dois zerados (longe demais, sem palpite) vale quem
 * ficou mais perto, para a partida não travar.
 */
export function vencedorDuelo(a: PalpiteDoDuelo, b: PalpiteDoDuelo): 0 | 1 | null {
  if (a.pontos !== b.pontos) return a.pontos > b.pontos ? 0 : 1;
  if (a.pontos > 0) return null;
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

// ---------------------------------------------------------------- Duelo caótico

/**
 * Duelo caótico (só nas salas entre amigos): a cada rodada o servidor sorteia, para cada jogador, uma
 * VANTAGEM e uma SACANAGEM. As vantagens mexem na conta (Crítico, Escudo), dão uma pista (Radar) ou
 * anulam a sacanagem (Limpeza). As sacanagens são só visuais, aplicadas na foto pelo navegador de
 * quem as recebeu. As cartas vêm da loja (ver abaixo), tanto na sala entre amigos (`tipo: 'compra'`) quanto na fila
 * do competitivo; o sorteio (`sortearCaos`) ficou sem uso nas partidas. Vale também nas partidas de campeonato.
 */
export type CaosBuff = 'critico' | 'escudo' | 'radar' | 'limpeza';
export type CaosDebuff = 'pb' | 'espelho' | 'cabeca' | 'giro' | 'flash' | 'smoke' | 'paranoia' | 'piscada' | 'borrao';

export interface CaosCarta {
  icone: string;
  nome: string;
  desc: string;
}

/**
 * Aberto a todos: qualquer conta cria a sala caótica (com loja) e toda partida da fila do competitivo, em
 * qualquer liga (colocação incluída), e toda partida de campeonato é com loja. Para voltar atrás: `CAOS_SO_ADMIN = true` (só o dono do
 * site cria a sala) e `CAOS_NO_COMPETITIVO = false` (a fila e os campeonatos voltam ao duelo sem cartas).
 */
export const CAOS_SO_ADMIN: boolean = false;
export const CAOS_NO_COMPETITIVO: boolean = true;
/** A partida da fila é com loja? Vale para qualquer liga; `ligas` fica na assinatura para quem quiser voltar a filtrar. */
export const caosNoCompetitivo = (_ligas?: readonly (number | null | undefined)[], ligado = CAOS_NO_COMPETITIVO) => ligado;
/** Esta conta pode criar a sala caótica? */
export const podeCriarCaos = (dono: boolean) => dono || !CAOS_SO_ADMIN;

/** Vencer com Crítico multiplica o dano; perder com Escudo divide. */
export const FATOR_CRITICO = 1.5;
export const FATOR_ESCUDO = 0.5;
/** Raio do círculo do Radar e até onde o centro dele se afasta do lugar certo (px do minimapa de 1024). */
export const RAIO_RADAR = 170;
export const FOLGA_RADAR = 110;

export const CAOS_BUFFS: Record<CaosBuff, CaosCarta> = {
  critico: { icone: '⚔️', nome: 'Crítico', desc: 'se vencer a rodada, o dano sai ×1,5' },
  escudo: { icone: '🛡️', nome: 'Escudo', desc: 'se perder a rodada, leva só metade do dano' },
  radar: { icone: '📡', nome: 'Radar', desc: 'um círculo no minimapa mostra a região do lugar certo' },
  limpeza: { icone: '🧼', nome: 'Limpeza', desc: 'anula a sacanagem desta rodada' },
};

export const CAOS_DEBUFFS: Record<CaosDebuff, CaosCarta> = {
  pb: { icone: '🎞️', nome: 'Preto e branco', desc: 'a foto perde as cores' },
  espelho: { icone: '↔️', nome: 'Espelhada', desc: 'a foto aparece invertida, esquerda com direita' },
  cabeca: { icone: '🙃', nome: 'De ponta-cabeça', desc: 'a foto aparece de cabeça para baixo' },
  giro: { icone: '🔄', nome: '90 graus', desc: 'a foto aparece deitada, girada 90°' },
  flash: { icone: '💥', nome: 'Flash', desc: 'a tela começa branca e vai voltando aos poucos' },
  smoke: { icone: '💨', nome: 'Smoke', desc: 'uma fumaça cobre o meio da foto' },
  paranoia: { icone: '👁️', nome: 'Paranoia', desc: 'só dá para ver um círculo da foto, que segue o mouse ou o dedo' },
  piscada: { icone: '⏱️', nome: 'Piscada', desc: 'a foto aparece por 2 s e some por 3 s, sem parar' },
  borrao: { icone: '🌫️', nome: 'Borrão (blur)', desc: 'a foto fica desfocada a rodada inteira' },
};

/**
 * O que um jogador tem numa rodada, como os dois veem: a vantagem dele e a sacanagem que ele SOFRE
 * (null = nenhuma; a sacanagem também fica null quando a Limpeza a anula).
 */
export interface CaosVisto {
  buff: CaosBuff | null;
  debuff: CaosDebuff | null;
}
export interface CaosDaRodada {
  me: CaosVisto;
  opp: CaosVisto;
}

/** O sorteio de um jogador numa rodada (`rand` em [0, 1)). */
export function sortearCaos(rand: () => number): { buff: CaosBuff; debuff: CaosDebuff } {
  const de = <T extends string>(cartas: Record<T, CaosCarta>) => {
    const ids = Object.keys(cartas) as T[];
    return ids[Math.floor(rand() * ids.length) % ids.length];
  };
  return { buff: de(CAOS_BUFFS), debuff: de(CAOS_DEBUFFS) };
}

/** Quanto as vantagens mudam o multiplicador da rodada, dado o que tinham quem venceu e quem perdeu. */
export const fatorCaos = (vencedor: CaosBuff | null | undefined, perdedor: CaosBuff | null | undefined) =>
  (vencedor === 'critico' ? FATOR_CRITICO : 1) * (perdedor === 'escudo' ? FATOR_ESCUDO : 1);

// ---------------------------------------------------------------- Duelo caótico com loja

/**
 * Variante com loja (`tipo: 'compra'`): em vez do sorteio, cada um ganha créditos a cada rodada e, entre
 * as rodadas, compra uma vantagem para si e uma sacanagem para o outro (no máximo uma de cada). A compra
 * fica escondida até a rodada abrir e vale só para ela. As cartas e os efeitos são os do sorteio.
 */
export const CRED_INICIAL = 100;
/** Por rodada: a base, mais os pontos ÷ 10 e, para quem perdeu a rodada, o bônus de derrota. */
export const CRED_BASE = 30;
export const CRED_DERROTA = 40;
export const CRED_MAX = 600;
/** Entre as rodadas, com a loja aberta, a revelação dura mais. */
export const REVELA_COMPRA_MS = 20_000;
/** Os últimos segundos da revelação são a fase de compra: a loja abre por cima da tela, com contador. */
export const FASE_COMPRA_MS = 15_000;
/**
 * O fim da fase de compra é a contagem 3, 2, 1 antes da rodada: a loja fecha (e não aceita mais compra) quando
 * faltam CONTAGEM_LOJA_MS. A loja fica aberta FASE_COMPRA_MS − CONTAGEM_LOJA_MS (12 s).
 */
export const CONTAGEM_LOJA_MS = 3000;
/** Os dois apertaram "Pronto": a rodada abre depois deste respiro (1 s e a contagem), sem esperar o resto da fase de compra. */
export const PRONTO_MS = 1000 + CONTAGEM_LOJA_MS;
/** A Limpeza é a vantagem mais cara: anula a sacanagem que o outro pagou para mandar. */
export const PRECO_BUFF: Record<CaosBuff, number> = { escudo: 120, critico: 150, radar: 250, limpeza: 280 };
/** Girar a foto (ponta-cabeça, 90 graus) confunde mais que esconder parte dela: fica entre as mais caras. */
export const PRECO_DEBUFF: Record<CaosDebuff, number> = { pb: 60, borrao: 120, smoke: 140, flash: 160, piscada: 180, espelho: 200, cabeca: 220, paranoia: 220, giro: 250 };

export const creditosDaRodada = (pontos: number, perdeu: boolean) => CRED_BASE + Math.floor(Math.max(0, pontos) / 10) + (perdeu ? CRED_DERROTA : 0);

/** A compra de um jogador para a próxima rodada: a vantagem para si e a sacanagem para o outro. */
export interface CompraLoja {
  buff: CaosBuff | null;
  debuff: CaosDebuff | null;
}
export const COMPRA_VAZIA: CompraLoja = { buff: null, debuff: null };
export const precoCompra = (c: CompraLoja) => (c.buff ? PRECO_BUFF[c.buff] : 0) + (c.debuff ? PRECO_DEBUFF[c.debuff] : 0);

/** Lê a compra vinda da rede: null = inválida. */
export function lerCompra(raw: unknown): CompraLoja | null {
  if (!raw || typeof raw !== 'object') return null;
  const { buff = null, debuff = null } = raw as { buff?: unknown; debuff?: unknown };
  const okBuff = buff === null || (typeof buff === 'string' && Object.hasOwn(PRECO_BUFF, buff));
  const okDebuff = debuff === null || (typeof debuff === 'string' && Object.hasOwn(PRECO_DEBUFF, debuff));
  return okBuff && okDebuff ? { buff: buff as CaosBuff | null, debuff: debuff as CaosDebuff | null } : null;
}

/** O que o servidor mostra da loja. */
export interface LojaView {
  /** Os meus créditos, já sem a compra que fiz para a próxima rodada; os do oponente, antes da compra dele. */
  creditos: { me: number; opp: number };
  /** Quanto cada um ganhou na última rodada fechada (null antes da primeira). */
  ganho: { me: number; opp: number } | null;
  /** Com a loja aberta: o que eu já comprei para a próxima rodada. */
  compra: CompraLoja | null;
  /** Quem já apertou "Pronto" nesta fase de compra (mudar a compra desfaz o meu). */
  pronto?: { me: boolean; opp: boolean };
  /** A próxima rodada é de mapa escondido: o Radar (que mostraria o mapa) não está à venda. */
  semRadar?: boolean;
}

// ---------------------------------------------------------------- o que o servidor mostra

/** Rodada em jogo (sem posição). */
export interface DueloAtual extends RodadaPublica {
  /** 1 = foto inteira; maior = recorte (o mesmo para os dois, sorteado por `sal`). */
  zoom: number;
  /** Mapa escondido: o palpite precisa trazer o mapa escolhido. */
  oculto: boolean;
  euPalpitei: boolean;
  oppPalpitou: boolean;
  /** Duelo caótico, vantagem "Radar": um círculo do minimapa que contém o lugar certo ([x, y, raio], 0..1). */
  regiao?: [number, number, number];
}

/** Rodada fechada: a resposta, os dois palpites e o dano. */
export interface DueloRodada extends RodadaRevelada {
  zoom: number;
  oculto: boolean;
  opp: Pick<RodadaRevelada, 'palpite' | 'dist' | 'pontos' | 'mapaErrado'>;
  /** Quem levou o dano (null = empate na rodada). */
  alvo: 'me' | 'opp' | null;
  dano: number;
  /** No Duelo caótico, já com o Crítico e o Escudo da rodada. */
  mult: number;
  /** Duelo caótico: o que cada um tinha tirado nesta rodada. */
  caos?: CaosDaRodada;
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
  /** Duelo caótico, com a rodada aberta: o que cada um tirou no sorteio (ou comprou). Ausente nas outras salas. */
  caos?: CaosDaRodada | null;
  /** Duelo caótico com loja: os créditos e a compra. Ausente nas outras salas. */
  loja?: LojaView;
  atual: DueloAtual | null;
  rodadas: DueloRodada[];
}

export type PalpiteDuelo = PalpiteRede;

/**
 * Opção da sala de Duelo (só entre amigos; a fila do competitivo é sempre misturada):
 * só fotos com zoom 3,5× (sem mapa escondido), só fotos inteiras ou só nomes de callout. Sem opção, igual ao competitivo.
 * 'compra' = Duelo caótico com loja: as fotos com zoom, e as vantagens e sacanagens compradas entre as rodadas.
 */
export interface OpcoesDuelo {
  tipo: 'foto' | 'detalhe' | 'nome' | 'compra';
}

/** A sala é do Duelo caótico (com loja)? */
export const ehCaotico = (t: unknown): t is 'compra' => t === 'compra';

/** Lê a opção vinda da rede: undefined/null = misturado; 'erro' = inválida. */
export function lerOpcoesDuelo(raw: unknown): OpcoesDuelo | null | 'erro' {
  if (raw === undefined || raw === null) return null;
  const t = (raw as { tipo?: unknown }).tipo;
  return typeof raw === 'object' && (t === 'foto' || t === 'detalhe' || t === 'nome' || ehCaotico(t)) ? { tipo: t } : 'erro';
}

/**
 * As três opções da tela de criar sala. Os tipos 'foto' e 'detalhe' continuam valendo para as salas que já
 * existem (e para quem mandar pela API), mas não são mais oferecidos.
 */
export const ESCOLHAS_DUELO: { tipo: 'misto' | OpcoesDuelo['tipo']; nome: string; desc: string }[] = [
  { tipo: 'compra', nome: '🏆 Igual ao competitivo', desc: 'fotos com zoom 3,5×, mapa escondido da rodada 10 em diante e loja de poderes entre as rodadas' },
  { tipo: 'misto', nome: '🚫 Competitivo sem poderes', desc: 'as mesmas fotos e o mapa escondido, sem loja' },
  { tipo: 'nome', nome: '📍 Só nomes dos lugares', desc: 'aparece só o nome do lugar: onde ele fica no mapa?' },
];

/** As opções que a tela de criar sala mostra: a com loja só para quem pode criá-la. */
export const escolhasDuelo = (dono: boolean) => ESCOLHAS_DUELO.filter((e) => !ehCaotico(e.tipo) || podeCriarCaos(dono));

export const nomeOpcoesDuelo = (o: OpcoesDuelo | null | undefined) => (!o ? '' : o.tipo === 'compra' ? 'Igual ao competitivo' : o.tipo === 'nome' ? 'Só nomes dos lugares' : o.tipo === 'detalhe' ? 'Só fotos com zoom 3,5×' : 'Só fotos inteiras');

/** Opções de uma sala, conforme o modo: o Mapas e o Duelo têm; os outros, não. */
export type OpcoesSala = OpcoesMapas1x1 | OpcoesDuelo;
export function lerOpcoesSala(mode: unknown, raw: unknown): OpcoesSala | null | 'erro' {
  return mode === 'mapas' ? lerOpcoesMapas1x1(raw) : mode === 'duelo' ? lerOpcoesDuelo(raw) : null;
}
export const opcoesMapas = (o: OpcoesSala | null | undefined): OpcoesMapas1x1 | null => (o && 'variante' in o ? o : null);
export const opcoesDuelo = (o: OpcoesSala | null | undefined): OpcoesDuelo | null => (o && 'tipo' in o ? o : null);
