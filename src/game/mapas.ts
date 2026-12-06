import { pickDaily } from './daily';

/**
 * Regras do modo "Mapas" (estilo GeoGuessr): aparece a foto de um lugar (ou só o nome
 * oficial do callout) e o jogador clica no minimapa onde acha que ele fica.
 *
 * Coordenadas: tudo é guardado NORMALIZADO em 0..1 com origem no topo-esquerdo do
 * minimapa (o displayIcon de 1024×1024 da valorant-api, inclusive a área transparente).
 * Distâncias e pontos são medidos nessa escala × 1024 ("px de minimapa"), então não
 * dependem do tamanho em que o minimapa aparece na tela.
 */

export const RODADAS_MAPAS = 5;
export const PONTOS_MAX_RODADA = 1000;
export const PONTOS_MAX_PARTIDA = RODADAS_MAPAS * PONTOS_MAX_RODADA;
/** Lado do minimapa de referência, em px. */
export const LADO_MINIMAPA = 1024;
/** Até esta distância (px de minimapa) vale a pontuação cheia. */
export const RAIO_PERFEITO = 15;
/** A partir desta distância (px de minimapa) a rodada vale 0. */
export const RAIO_ZERO = 350;

export interface Ponto {
  /** 0..1, da esquerda para a direita. */
  x: number;
  /** 0..1, de cima para baixo. */
  y: number;
}

// ---------------------------------------------------------------- conversões

/**
 * Marcador do VALORANT Wiki → normalizado. A wiki guarda `position: [x, y]` em pixels com
 * origem no canto INFERIOR esquerdo de um quadro de `mapBounds` px (1024; 2048 na Corrode).
 */
export function wikiParaNorm(position: [number, number], mapBounds: number): Ponto {
  return { x: position[0] / mapBounds, y: 1 - position[1] / mapBounds };
}

export interface TransformApi {
  xMultiplier: number;
  yMultiplier: number;
  xScalarToAdd: number;
  yScalarToAdd: number;
}

/**
 * Coordenada do jogo (callout da valorant-api) → normalizado. Convenção da própria API:
 * o X do minimapa vem do Y do jogo, e vice-versa.
 */
export function apiParaNorm(loc: { x: number; y: number }, t: TransformApi): Ponto {
  return { x: loc.y * t.xMultiplier + t.xScalarToAdd, y: loc.x * t.yMultiplier + t.yScalarToAdd };
}

/**
 * Clique/toque na tela → normalizado, pelo retângulo RENDERIZADO do minimapa (o elemento
 * quadrado que contém o PNG inteiro, inclusive a parte transparente). Fica preso em 0..1.
 */
export function cliqueParaNorm(clientX: number, clientY: number, rect: { left: number; top: number; width: number; height: number }): Ponto {
  const clamp = (n: number) => Math.min(1, Math.max(0, n));
  if (!(rect.width > 0) || !(rect.height > 0)) return { x: 0.5, y: 0.5 };
  return { x: clamp((clientX - rect.left) / rect.width), y: clamp((clientY - rect.top) / rect.height) };
}

/** Distância euclidiana em px de minimapa (coordenadas normalizadas × 1024). */
export function distancia(a: Ponto, b: Ponto): number {
  return Math.hypot(a.x - b.x, a.y - b.y) * LADO_MINIMAPA;
}

/**
 * Pontos da rodada pela distância d (px de minimapa):
 *   d ≤ 15            → 1000
 *   15 < d < 350      → round(1000 · (1 − t)²), com t = (d − 15) / (350 − 15)
 *   d ≥ 350           → 0
 * Contínua e decrescente; cai rápido perto do alvo (50 px ≈ 800, 100 px ≈ 560, 200 px ≈ 200).
 */
export function pontosPorDistancia(d: number): number {
  if (!Number.isFinite(d) || d >= RAIO_ZERO) return 0;
  if (d <= RAIO_PERFEITO) return PONTOS_MAX_RODADA;
  const t = (d - RAIO_PERFEITO) / (RAIO_ZERO - RAIO_PERFEITO);
  return Math.round(PONTOS_MAX_RODADA * (1 - t) ** 2);
}

// ---------------------------------------------------------------- dados

export interface MapaInfo {
  id: string;
  nome: string;
  /** Caminho relativo à raiz do site (public/), ex.: "mapas/minimapas/ascent.png". */
  minimapa: string;
}

/** Local com foto (VALORANT Wiki). */
export interface LocalFoto extends Ponto {
  id: string;
  mapa: string;
  nome: string;
  /** 1 = foto de spike site. */
  site: 0 | 1;
  foto: string;
}

/** Callout oficial (nome da valorant-api; posição da wiki quando existe o mesmo nome). */
export interface LocalCallout extends Ponto {
  id: string;
  mapa: string;
  nome: string;
  fonte: 'wiki' | 'api';
}

export interface DadosMapas {
  mapas: MapaInfo[];
  fotos: LocalFoto[];
  callouts: LocalCallout[];
}

export type Variante = 'foto' | 'nome';

/** Uma rodada: o id do local na lista da variante. */
export type Local = LocalFoto | LocalCallout;

export function locaisDaVariante(dados: DadosMapas, v: Variante): Local[] {
  return v === 'foto' ? dados.fotos : dados.callouts;
}

/**
 * Rodadas da diária de mapas: mesma seleção (e mesma data em America/Sao_Paulo) da diária
 * da Trivia — `pickDaily` com o mapa no papel da categoria, então sai no máximo um local por
 * mapa e todo mundo recebe a mesma sequência. A diária é sempre "com foto".
 */
export function rodadasDoDia(dateKey: string, dados: DadosMapas, n = RODADAS_MAPAS): LocalFoto[] {
  const itens = dados.fotos.map((f) => ({ ...f, categoryId: f.mapa }));
  return pickDaily(`mapas|${dateKey}`, itens, n).map((it) => dados.fotos.find((f) => f.id === it.id)!);
}

/**
 * Rodadas do modo solo: `n` locais aleatórios, de mapas diferentes enquanto houver mapas
 * suficientes, evitando os ids em `evitar` (vistos há pouco) quando possível.
 */
export function rodadasAleatorias<T extends Local>(locais: T[], n = RODADAS_MAPAS, evitar: string[] = [], rand: () => number = Math.random): T[] {
  const evitarSet = new Set(evitar);
  const frescos = locais.filter((l) => !evitarSet.has(l.id));
  const pool = frescos.length >= n * 3 ? frescos : locais;
  const embaralhado = [...pool];
  for (let i = embaralhado.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [embaralhado[i], embaralhado[j]] = [embaralhado[j], embaralhado[i]];
  }
  const out: T[] = [];
  const mapasUsados = new Set<string>();
  for (const l of embaralhado) {
    if (out.length >= n) break;
    if (mapasUsados.has(l.mapa)) continue;
    mapasUsados.add(l.mapa);
    out.push(l);
  }
  // Menos mapas do que rodadas: completa com o que sobrou.
  for (const l of embaralhado) {
    if (out.length >= n) break;
    if (!out.includes(l)) out.push(l);
  }
  return out;
}

// ---------------------------------------------------------------- partida / estado salvo

export interface RodadaMapas {
  /** Id do local (foto ou callout). */
  id: string;
  /** Palpite normalizado (null = não respondeu). */
  palpite: Ponto | null;
  /** Distância em px de minimapa (arredondada). */
  dist: number | null;
  pontos: number;
}

/** Calcula o resultado de uma rodada. */
export function avaliar(local: Ponto & { id: string }, palpite: Ponto): RodadaMapas {
  const d = distancia(local, palpite);
  return { id: local.id, palpite: { x: round4(palpite.x), y: round4(palpite.y) }, dist: Math.round(d), pontos: pontosPorDistancia(d) };
}

const round4 = (n: number) => Math.round(n * 10000) / 10000;

export const totalMapas = (rodadas: RodadaMapas[]) => rodadas.reduce((s, r) => s + r.pontos, 0);

/** Diária de mapas terminada. */
export interface MapasRecord {
  key: string;
  rodadas: RodadaMapas[];
  score: number;
  finishedAt: number;
}

/** Diária de mapas em andamento (as rodadas já respondidas ficam gravadas: recarregar não dá outra chance). */
export interface MapasAndamento {
  key: string;
  rodadas: RodadaMapas[];
}

export interface MapasState {
  dailies: Record<string, MapasRecord>;
  daily: MapasAndamento | null;
  /** Locais vistos há pouco no solo (evita repetição). */
  recentes: string[];
  soloJogadas: number;
  soloRecorde: number;
}

export function emptyMapas(): MapasState {
  return { dailies: {}, daily: null, recentes: [], soloJogadas: 0, soloRecorde: 0 };
}

/** Quadradinho por rodada para compartilhar (sem spoiler). */
export function quadradoMapas(pontos: number): string {
  if (pontos >= 900) return '🟩';
  if (pontos >= 500) return '🟨';
  if (pontos > 0) return '🟧';
  return '🟥';
}

export function gradeMapas(rodadas: RodadaMapas[]): string {
  return rodadas.map((r) => quadradoMapas(r.pontos)).join('');
}
