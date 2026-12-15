import { hashString, pickDaily } from './daily';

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

/** Local com foto (VALORANT Wiki). SÓ NO SERVIDOR: a posição é o gabarito. */
export interface LocalFoto extends Ponto {
  id: string;
  mapa: string;
  /** Nome oficial em inglês (título da wiki = superRegion + region da valorant-api). */
  nome: string;
  /** Nome oficial em pt-BR (valorant-api ?language=pt-BR); ausente → usa `nome`. */
  nomePt?: string;
  /** 1 = foto de spike site. */
  site: 0 | 1;
  /** Caminho neutro da foto (public/mapas/f/<hash>.webp): o nome do arquivo não entrega o lugar. */
  foto: string;
  /** true = x/y é onde a câmera estava (marcado à mão); sem isso, x/y é o marcador do callout na wiki. */
  camera?: true;
  /**
   * Rodada que vale pelo DETALHE (só o servidor preenche, nos modos de zoom 3,5×): o ponto do detalhe
   * na foto e o centro do recorte. Com eles, `x`/`y` já são o lugar do detalhe, não o da câmera.
   */
  det?: [number, number];
  foco?: [number, number];
  /** Foto enviada por um jogador: o apelido de quem mandou (aparece como crédito depois do palpite). */
  autor?: string;
}

/** Mínimo de fotos marcadas para o diário passar a usar só elas (abaixo disso, repetiria demais). */
export const MIN_FOTOS_CAMERA_DIARIO = 30;

/** As fotos com x/y trocados pela câmera quando ela foi marcada (id → posição da câmera). */
export function aplicarCameras(fotos: LocalFoto[], cameras: ReadonlyMap<string, Ponto>): LocalFoto[] {
  return fotos.map((f) => {
    const c = cameras.get(f.id);
    return c ? { ...f, x: c.x, y: c.y, camera: true as const } : f;
  });
}

/** Fotos que o diário pode sortear: só as com câmera, quando já há o mínimo marcado. */
export function fotosDoDiario(fotos: LocalFoto[]): LocalFoto[] {
  const marcadas = fotos.filter((f) => f.camera);
  return marcadas.length >= MIN_FOTOS_CAMERA_DIARIO ? marcadas : fotos;
}

/** Callout oficial (nome da valorant-api; posição da wiki quando existe o mesmo nome). SÓ NO SERVIDOR. */
export interface LocalCallout extends Ponto {
  id: string;
  mapa: string;
  /** Nome oficial em inglês ("superRegion region"). É a chave usada no chat da live. */
  nome: string;
  /** Nome oficial em pt-BR; ausente → usa `nome`. */
  nomePt?: string;
  fonte: 'wiki' | 'api';
}

/** Foto nova, ainda FORA do jogo (sem posição): só a ferramenta de marcação do dono a usa. SÓ NO SERVIDOR. */
export interface FotoCandidata {
  id: string;
  mapa: string;
  /** Título do arquivo na wiki (sem o nome do mapa). */
  nome: string;
  /** Caminho neutro (public/mapas/c/<hash>.webp) ou, nas fotos enviadas por jogadores, o endereço completo da imagem. */
  foto: string;
  /** Foto enviada por um jogador: o apelido dele. */
  autor?: string;
}

export interface DadosMapas {
  mapas: MapaInfo[];
  fotos: LocalFoto[];
  callouts: LocalCallout[];
  /** Fotos novas em triagem (fora de qualquer sorteio). */
  candidatas?: FotoCandidata[];
}

export type Variante = 'foto' | 'nome';
export const isVariante = (s: unknown): s is Variante => s === 'foto' || s === 'nome';

export type Local = LocalFoto | LocalCallout;

/** Nome mostrado ao jogador: o oficial em pt-BR, ou o inglês se faltar a tradução. */
export const nomeExibido = (l: { nome?: string; nomePt?: string }): string => l.nomePt?.trim() || l.nome || '';
export const temFoto = (l: Local): l is LocalFoto => 'foto' in l;

export function locaisDaVariante(dados: DadosMapas, v: Variante): Local[] {
  return v === 'foto' ? dados.fotos : dados.callouts;
}

/**
 * Rodadas da diária de mapas: a mesma `pickDaily` da Trivia, com o mapa no papel da
 * categoria (no máximo um local por mapa). `chave` é a data — no servidor, data + sal
 * secreto do calendário (core/dailies.ts), como nas outras diárias. Sempre "com foto".
 */
export function rodadasDoDia(chave: string, fotos: LocalFoto[], n = RODADAS_MAPAS): LocalFoto[] {
  const itens = fotos.map((f) => ({ id: f.id, categoryId: f.mapa }));
  const porId = new Map(fotos.map((f) => [f.id, f]));
  return pickDaily(`mapas|${chave}`, itens, n).map((it) => porId.get(it.id)!);
}

/** PRNG determinístico (mulberry32) a partir de uma semente numérica. */
export function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * `n` locais de mapas diferentes (enquanto houver mapas), fora de `evitar` quando der.
 * Com `rand` determinístico (semente do servidor), a partida é reprodutível.
 */
export function rodadasAleatorias<T extends Local>(locais: T[], n = RODADAS_MAPAS, evitar: string[] = [], rand: () => number = Math.random): T[] {
  const evitarSet = new Set(evitar);
  const frescos = locais.filter((l) => !evitarSet.has(l.id));
  const pool = (frescos.length >= n * 3 ? frescos : locais).slice().sort((a, b) => a.id.localeCompare(b.id));
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const out: T[] = [];
  const mapasUsados = new Set<string>();
  for (const l of pool) {
    if (out.length >= n) break;
    if (mapasUsados.has(l.mapa)) continue;
    mapasUsados.add(l.mapa);
    out.push(l);
  }
  for (const l of pool) {
    if (out.length >= n) break;
    if (!out.includes(l)) out.push(l);
  }
  return out;
}

// ---------------------------------------------------------------- jogadas e o que o servidor mostra

/**
 * Palpite como viaja na rede: [x, y] normalizados, ou null (tempo esgotado / pulou).
 * Na dificuldade Extrema (mapa escondido) vai também o mapa escolhido: [x, y, mapaId].
 */
export type PalpiteRede = [number, number] | [number, number, string] | null;

const round4 = (n: number) => Math.round(n * 10000) / 10000;

/**
 * Lê a lista de palpites do cliente. Erro = string. Com `mapasValidos` (mapa escondido),
 * cada palpite TEM de trazer o mapa escolhido; sem ele, só [x, y] vale.
 */
export function lerPalpites(raw: unknown, max: number, mapasValidos?: readonly string[]): PalpiteRede[] | string {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) return 'palpites inválidos';
  if (raw.length > max) return 'palpites demais';
  const out: PalpiteRede[] = [];
  for (const p of raw) {
    if (p === null) {
      out.push(null);
      continue;
    }
    if (!Array.isArray(p) || p.length !== (mapasValidos ? 3 : 2)) return 'palpite inválido';
    const [x, y, m] = p;
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return 'palpite inválido';
    if (x < 0 || x > 1 || y < 0 || y > 1) return 'palpite fora do minimapa';
    if (mapasValidos) {
      if (typeof m !== 'string' || !mapasValidos.includes(m)) return 'mapa inválido';
      out.push([round4(x), round4(y), m]);
    } else out.push([round4(x), round4(y)]);
  }
  return out;
}

/** Rodada ainda em jogo, como o cliente a vê (sem posição). */
export interface RodadaPublica {
  /** Id do mapa; '' = escondido (dificuldade Extrema: o jogador escolhe o mapa). */
  mapa: string;
  /** Variante "com foto": caminho neutro da foto. */
  foto?: string;
  /** Variante "só o nome": nome oficial do callout (inglês). */
  nome?: string;
  /** Variante "só o nome": o mesmo nome em pt-BR (é o que aparece na tela). */
  nomePt?: string;
  /**
   * Rodada que vale pelo DETALHE da foto: o centro do recorte (0..1 da foto), perto do detalhe marcado.
   * Com ele, o recorte não é sorteado e o lugar certo é o do que aparece, não o da câmera.
   */
  foco?: [number, number];
}

/** Rodada já respondida: agora com a posição certa. */
export interface RodadaRevelada {
  mapa: string;
  /** Nome oficial em inglês (chave do chat). */
  nome: string;
  /** Nome oficial em pt-BR (o que aparece na tela). */
  nomePt?: string;
  foto?: string;
  x: number;
  y: number;
  palpite: PalpiteRede;
  /** Distância em px de minimapa (null = sem palpite ou mapa errado). */
  dist: number | null;
  pontos: number;
  /** Mapa escondido: o mapa que o jogador escolheu, quando NÃO era o certo (vale 0). */
  mapaErrado?: string;
  /** Rodada que valeu pelo detalhe: o ponto dele na foto (0..1), para marcar na foto inteira. */
  det?: [number, number];
  /** Foto enviada por um jogador: o apelido dele. */
  autor?: string;
}

export interface MapasView {
  variante: Variante;
  total: number;
  rodadas: RodadaRevelada[];
  atual: RodadaPublica | null;
  score: number;
  done: boolean;
}

export const rodadaPublica = (l: Local, oculto = false): RodadaPublica =>
  temFoto(l) ? { mapa: oculto ? '' : l.mapa, foto: l.foto, ...(l.foco ? { foco: l.foco } : {}) } : { mapa: l.mapa, nome: l.nome, ...(l.nomePt ? { nomePt: l.nomePt } : {}) };

export function revelar(l: Local, p: PalpiteRede): RodadaRevelada {
  // Mapa escondido: o palpite traz o mapa escolhido; mapa errado vale 0, sem distância.
  const errado = p && p.length === 3 && p[2] !== l.mapa ? p[2] : null;
  const d = p && !errado ? distancia(l, { x: p[0], y: p[1] }) : null;
  return {
    mapa: l.mapa,
    nome: l.nome,
    ...(l.nomePt ? { nomePt: l.nomePt } : {}),
    ...(temFoto(l) ? { foto: l.foto } : {}),
    x: l.x,
    y: l.y,
    palpite: p,
    dist: d === null ? null : Math.round(d),
    pontos: d === null ? 0 : pontosPorDistancia(d),
    ...(errado ? { mapaErrado: errado } : {}),
    ...(temFoto(l) && l.det ? { det: l.det } : {}),
    ...(temFoto(l) && l.autor ? { autor: l.autor } : {}),
  };
}

/** O que o servidor devolve depois de cada jogada (puro: recebe as rodadas já sorteadas). */
export function estadoMapas(
  locais: Local[],
  variante: Variante,
  rawPalpites: unknown,
  /** Mapa escondido (Extrema): ids válidos de mapa; a rodada em jogo vai sem o mapa. */
  oculto?: readonly string[],
): { ok: true; view: MapasView } | { ok: false; error: string } {
  const palpites = lerPalpites(rawPalpites, locais.length, oculto);
  if (typeof palpites === 'string') return { ok: false, error: palpites };
  const rodadas = palpites.map((p, i) => revelar(locais[i], p));
  const done = palpites.length >= locais.length;
  return {
    ok: true,
    view: {
      variante,
      total: locais.length,
      rodadas,
      atual: done ? null : rodadaPublica(locais[palpites.length], !!oculto),
      score: rodadas.reduce((s, r) => s + r.pontos, 0),
      done,
    },
  };
}

/** Pontos da diária no ranking: 0–5000 → 0–1000. */
export const normalizarMapas = (raw: number) => Math.round(Math.max(0, Math.min(PONTOS_MAX_PARTIDA, raw)) / RODADAS_MAPAS);

// ---------------------------------------------------------------- dificuldades

/**
 * Cada dificuldade é como um jogo à parte, escolhido ANTES de entrar (padrão: a máxima):
 * muda o zoom num recorte sorteado da foto, o tempo por rodada, o desfoque inicial e o
 * multiplicador dos pontos. No jogo de callouts (sem foto) valem o tempo e o multiplicador.
 * O servidor calcula os pontos por distância (0–1000 por rodada); o multiplicador é do solo,
 * aplicado no cliente (o solo não vai para o ranking). O diário (REGRAS_DIARIO: as do Difícil, com
 * 5 s de desfoque) e o 1x1 (REGRAS_DUELO: foto inteira, 60 s) têm regras fixas, sem multiplicador.
 */
export type Dificuldade = 'facil' | 'medio' | 'dificil' | 'extrema';
export const isDificuldade = (s: unknown): s is Dificuldade => s === 'facil' || s === 'medio' || s === 'dificil' || s === 'extrema';

export interface RegrasDificuldade {
  nome: string;
  desc: string;
  /** Segundos por rodada (0 = sem limite). Acabou o tempo: vale o marcador que estiver no mapa (ou 0). */
  tempo: number;
  /** Zoom no recorte da foto (1 = foto inteira). */
  zoom: number;
  /** Desfoque inicial da foto (px), que some em `nitidezMs`. */
  blur: number;
  nitidezMs: number;
  /** Largura (em blocos) da foto pixelada que fica depois do desfoque; sem isto, a foto fica nítida. */
  pixel?: number;
  /** Multiplicador dos pontos no solo. */
  mult: number;
  /** Extrema: o nome do mapa não aparece; o jogador escolhe o mapa antes de marcar (mapa errado = 0). */
  mapaOculto?: boolean;
}

export const DIFICULDADES: Record<Dificuldade, RegrasDificuldade> = {
  facil: { nome: 'Fácil', desc: 'Foto inteira, sem tempo', tempo: 0, zoom: 1, blur: 0, nitidezMs: 0, mult: 1 },
  medio: { nome: 'Médio', desc: 'Zoom de 2× num recorte da foto, 60 s por rodada', tempo: 60, zoom: 2, blur: 0, nitidezMs: 0, mult: 1.25 },
  dificil: { nome: 'Difícil', desc: 'Zoom de 3,5× num detalhe da foto, que começa desfocado, 30 s por rodada', tempo: 30, zoom: 3.5, blur: 10, nitidezMs: 12_000, mult: 1.5 },
  // Mais difícil que o Difícil: o mesmo zoom de 3,5×, o mapa escondido e a foto nunca fica nítida —
  // começa desfocada e, em 20 s, fica pixelada até o fim (15 s a mais pela escolha do mapa).
  extrema: { nome: 'Extrema', desc: 'Mapa escondido: descubra o mapa e o lugar. Zoom de 3,5× num detalhe da foto, que começa desfocado e fica pixelado, 45 s por rodada', tempo: 45, zoom: 3.5, blur: 16, nitidezMs: 20_000, pixel: 110, mult: 2, mapaOculto: true },
};

/**
 * Regras fixas do diário (iguais para todo mundo; vale para o ranking): as do Difícil — zoom de 3,5×
 * num detalhe sorteado pela data e 30 s — com o desfoque sumindo em 5 s e sem multiplicador.
 */
export const REGRAS_DIARIO: RegrasDificuldade = {
  nome: 'Diário',
  desc: 'Zoom de 3,5× num detalhe da foto, desfocado nos primeiros 5 s, 30 s por rodada',
  tempo: 30,
  zoom: 3.5,
  blur: 10,
  nitidezMs: 5_000,
  mult: 1,
};

/** Regras fixas do 1x1 e das telas ao vivo: foto inteira, 60 s, sem multiplicador. */
export const REGRAS_DUELO: RegrasDificuldade = { nome: '1x1', desc: 'Foto inteira, 60 s por rodada', tempo: 60, zoom: 1, blur: 0, nitidezMs: 0, mult: 1 };

/**
 * Opções de uma sala 1x1 de Mapas, escolhidas por quem cria: fotos ou callouts, e o nível.
 * Sem opções vale o 1x1 de sempre (fotos inteiras, 60 s).
 */
export interface OpcoesMapas1x1 {
  variante: Variante;
  dificuldade: Dificuldade;
}

/** Lê as opções vindas da rede: undefined/null = sem opções; 'erro' = inválidas. */
export function lerOpcoesMapas1x1(raw: unknown): OpcoesMapas1x1 | null | 'erro' {
  if (raw === undefined || raw === null) return null;
  const o = raw as { variante?: unknown; dificuldade?: unknown };
  if (typeof raw !== 'object' || !isVariante(o.variante) || !isDificuldade(o.dificuldade) || !dificuldadesDe(o.variante).includes(o.dificuldade)) return 'erro';
  return { variante: o.variante, dificuldade: o.dificuldade };
}

/**
 * Regras do 1x1 com as opções da sala: as da dificuldade do solo, sem multiplicador (é igual para
 * os dois) e sempre com relógio (o Fácil fica com 60 s). Nos callouts só o tempo muda.
 */
export function regras1x1(o: OpcoesMapas1x1 | null | undefined): RegrasDificuldade {
  if (!o) return REGRAS_DUELO;
  const d = DIFICULDADES[o.dificuldade];
  const tempo = d.tempo || REGRAS_DUELO.tempo;
  if (o.variante === 'nome') return { ...REGRAS_DUELO, nome: d.nome, desc: `Callouts, ${tempo} s por rodada`, tempo };
  return { ...d, tempo, mult: 1 };
}

/** As escolhas do 1x1 de Mapas, na ordem em que aparecem (da mais fácil para a mais difícil). */
export const ESCOLHAS_MAPAS_1X1: { variante: Variante; dificuldade: Dificuldade; nome: string; desc: string }[] = [
  { variante: 'foto', dificuldade: 'facil', nome: 'Fácil', desc: 'foto inteira · 60 s' },
  { variante: 'foto', dificuldade: 'medio', nome: 'Médio', desc: 'zoom 2× · 60 s' },
  { variante: 'foto', dificuldade: 'dificil', nome: 'Difícil', desc: 'zoom 3,5×, começa desfocada · 30 s' },
  { variante: 'foto', dificuldade: 'extrema', nome: 'Extrema', desc: 'mapa escondido, zoom 3,5× · 45 s' },
  { variante: 'nome', dificuldade: 'medio', nome: 'Médio', desc: '60 s por callout' },
  { variante: 'nome', dificuldade: 'dificil', nome: 'Difícil', desc: '30 s por callout' },
];

/** "Fotos · Difícil" / "Callouts · Médio" (sem opções: "Fotos"). */
export const nomeOpcoesMapas1x1 = (o: OpcoesMapas1x1 | null | undefined) => (o ? `${o.variante === 'nome' ? 'Callouts' : 'Fotos'} · ${DIFICULDADES[o.dificuldade].nome}` : 'Fotos');

/** Dificuldade padrão: a máxima. */
export const DIFICULDADE_PADRAO: Dificuldade = 'dificil';
/** Ordem da tela de escolha (da padrão para a mais fácil). */
export const ORDEM_DIFICULDADES: Dificuldade[] = ['dificil', 'medio', 'facil'];
/** Dificuldades de cada jogo: a Extrema (mapa escondido) só existe no jogo de fotos. */
export const dificuldadesDe = (v: Variante): Dificuldade[] => (v === 'foto' ? ['extrema', ...ORDEM_DIFICULDADES] : ORDEM_DIFICULDADES);

/** Pontos da rodada com o multiplicador (arredondado). */
export const pontosComMultiplicador = (base: number, mult: number) => Math.round(base * mult);

/** Máximo da partida solo na dificuldade: 5 × 1000 × multiplicador. */
export const maxPartida = (dif: Dificuldade, n = RODADAS_MAPAS) => pontosComMultiplicador(n * PONTOS_MAX_RODADA, DIFICULDADES[dif].mult);

/** Total do solo com o multiplicador (cada rodada arredondada). */
export const totalComMultiplicador = (rodadas: { pontos: number }[], mult: number) => rodadas.reduce((s, r) => s + pontosComMultiplicador(r.pontos, mult), 0);

/** Cada jogo solo tem o seu recorde: "fotos-dificil", "fotos-medio", "fotos-facil", "callouts-dificil"… */
export const chaveJogo = (v: Variante, dif: Dificuldade) => `${v === 'nome' ? 'callouts' : 'fotos'}-${dif}`;

/**
 * Recorte da foto mostrado na rodada. `x`/`y` = canto superior esquerdo em frações (0..1) da
 * imagem; o recorte mede 1/zoom da largura e da altura e sempre cabe inteiro na imagem
 * (0 ≤ x, y ≤ 1 − 1/zoom). Em frações, acompanha qualquer tamanho de tela.
 */
export interface Recorte {
  zoom: number;
  x: number;
  y: number;
}

/** Sorteia o recorte. zoom ≤ 1 (ou inválido) → foto inteira. */
export function sortearRecorte(zoom: number, rand: () => number = Math.random): Recorte {
  const z = Number.isFinite(zoom) && zoom > 1 ? zoom : 1;
  const folga = 1 - 1 / z;
  const u = () => Math.min(1, Math.max(0, rand() || 0));
  const a = u();
  const b = u();
  return { zoom: z, x: folga * a, y: folga * b };
}

/** Recorte em volta de um ponto da foto (o `foco` da rodada), sempre inteiro dentro da imagem. */
export function recorteNoFoco(zoom: number, foco: readonly [number, number]): Recorte {
  const z = Number.isFinite(zoom) && zoom > 1 ? zoom : 1;
  const folga = 1 - 1 / z;
  const canto = (c: number) => Math.min(folga, Math.max(0, (Number.isFinite(c) ? c : 0.5) - 1 / (2 * z)));
  return { zoom: z, x: canto(foco[0]), y: canto(foco[1]) };
}

/** Alias de `prng` (nome usado nos testes do recorte). */
export const geradorComSeed = (seed: number) => prng(seed);

/**
 * Recorte de uma rodada: determinístico pela partida (`sal`, ex.: a semente do solo) e pela
 * foto — sorteado uma vez, igual em todo re-render e resize; partidas diferentes, recortes diferentes.
 */
export const recorteDaRodada = (foto: string, zoom: number, sal = '') => sortearRecorte(zoom, prng(hashString(`recorte|${sal}|${foto}`)));

/** Estilo (em %) da imagem dentro do quadro 16:9: maior que o quadro e deslocada pelo recorte. */
export function estiloRecorte(r: Recorte): { width: string; height: string; left: string; top: string } {
  const pct = (n: number) => `${Math.round(n * 1e4) / 1e2}%`;
  return { width: pct(r.zoom), height: pct(r.zoom), left: pct(-r.x * r.zoom), top: pct(-r.y * r.zoom) };
}

// ---------------------------------------------------------------- estado salvo no navegador

export interface MapasRecord {
  key: string;
  palpites: PalpiteRede[];
  /** Rodadas como o servidor revelou (para mostrar o resultado sem pedir de novo). */
  rodadas: RodadaRevelada[];
  score: number;
  finishedAt: number;
}

/** Diária em andamento: os palpites já mandados (recarregar não dá outra chance). */
export interface MapasAndamento {
  key: string;
  palpites: PalpiteRede[];
}

export interface MapasState {
  dailies: Record<string, MapasRecord>;
  daily: MapasAndamento | null;
  soloJogadas: number;
  /** Maior pontuação no solo em qualquer jogo (legado; vale a de cada jogo em `recordes`). */
  soloRecorde: number;
  /** Recorde por jogo solo (chave de `chaveJogo`). */
  recordes: Record<string, number>;
  /** Diários de dias passados jogados pelo arquivo (não contam na sequência nem no ranking). */
  arquivo: Record<string, MapasRecord>;
  /** Fotos já vistas (o código hex do nome neutro), da mais antiga para a mais recente; o solo evita repetir. */
  vistas: string[];
  /** Desafio semanal, por semana (segunda-feira): palpites guardados a cada rodada e o resultado do envio. */
  semanal: Record<string, SemanalLocal>;
}

export interface SemanalLocal {
  palpites: PalpiteRede[];
  /** Rodada que está em jogo e quando começou (recarregar não dá tempo novo). */
  inicio?: { rodada: number; em: number };
  enviado?: { raw: number; rank: number; jogadores: number };
}

export function emptyMapas(): MapasState {
  return { dailies: {}, daily: null, soloJogadas: 0, soloRecorde: 0, recordes: {}, arquivo: {}, vistas: [], semanal: {} };
}

/** Segunda-feira da semana de `dia` (AAAA-MM-DD): a chave do desafio semanal. */
export function semanaDe(dia: string): string {
  const [y, m, d] = dia.split('-').map(Number);
  const t = Date.UTC(y, m - 1, d);
  const dow = new Date(t).getUTCDay(); // 0 = domingo
  return new Date(t - ((dow + 6) % 7) * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Quantas fotos vistas o solo evita (das 294). Sobra folga para o sorteio achar 5 fotos
 * novas fora dos diários; passado disso, as mais antigas voltam a poder aparecer.
 */
export const VISTAS_MAX = 240;

/** "mapas/f/2332bf36bf03c14d.webp" → "2332bf36bf03c14d" (o que viaja na rede). */
export const codigoFoto = (foto: string): string | null => /(?:^|\/)([0-9a-f]{16})\.(?:webp|jpg)$/.exec(foto)?.[1] ?? null;

/** Marca a foto como vista: vai para o fim da lista (a mais recente) e a lista não passa de VISTAS_MAX. */
export function registrarVista(vistas: string[], foto: string | undefined): string[] {
  const c = foto ? codigoFoto(foto) : null;
  if (!c) return vistas;
  return [...vistas.filter((v) => v !== c), c].slice(-VISTAS_MAX);
}

/** Dia anterior de uma chave AAAA-MM-DD (UTC puro, sem fuso). */
const diaAntes = (k: string) => new Date(Date.parse(`${k}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/**
 * Sequência do diário de mapas: dias seguidos jogados NO PRÓPRIO DIA (`dailies`; o arquivo
 * não conta). `atual` termina hoje, ou ontem se hoje ainda não foi jogado; `melhor` é a maior já feita.
 */
export function sequenciaMapas(dailies: Record<string, { rodadas?: unknown[] }>, today: string): { atual: number; melhor: number } {
  const feitos = new Set(Object.keys(dailies).filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k) && (dailies[k].rodadas?.length ?? 0) > 0 && k <= today));
  let atual = 0;
  for (let d = feitos.has(today) ? today : diaAntes(today); feitos.has(d); d = diaAntes(d)) atual++;
  let melhor = 0;
  for (const k of feitos) {
    if (feitos.has(diaAntes(k))) continue; // só conta a partir do começo de cada sequência
    let n = 0;
    for (let d = k; feitos.has(d); d = new Date(Date.parse(`${d}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10)) n++;
    melhor = Math.max(melhor, n);
  }
  return { atual, melhor };
}

/** Quadradinho por rodada para compartilhar (sem spoiler). */
export function quadradoMapas(pontos: number): string {
  if (pontos >= 900) return '🟩';
  if (pontos >= 500) return '🟨';
  if (pontos > 0) return '🟧';
  return '🟥';
}

export function gradeMapas(rodadas: { pontos: number }[]): string {
  return rodadas.map((r) => quadradoMapas(r.pontos)).join('');
}

export const totalMapas = (rodadas: { pontos: number }[]) => rodadas.reduce((s, r) => s + r.pontos, 0);
