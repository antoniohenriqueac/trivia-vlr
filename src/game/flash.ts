import { hashString } from './daily';
import { prng, sortearRecorte, type Recorte } from './mapas';

/**
 * Regras do "Flash": a foto de um canto de um mapa pisca na tela e o jogador diz QUAL É O MAPA.
 * São 5 cartas por dia, de mapas diferentes; cada carta tem até 5 olhadas, cada uma mais longa que
 * a anterior. Errar o mapa ou pular gasta a olhada. Da primeira carta para a última, a foto vira um
 * pedaço cada vez mais ampliado (o servidor sorteia o pedaço).
 *
 * O gabarito (qual foto, qual mapa) fica só no servidor; aqui estão as regras que os dois usam.
 */

export const CARTAS_FLASH = 5;
/** Quanto dura cada olhada, em ms. */
export const OLHADAS_FLASH: readonly number[] = [100, 500, 2000, 5000, 10000];
export const MAX_OLHADAS = OLHADAS_FLASH.length;
/** Jogada de pular (gasta a olhada sem chutar mapa). */
export const PULAR = '';

/** As 5 cartas do dia, da mais fácil para a mais difícil: o zoom do pedaço da foto. */
export const NIVEIS_FLASH: readonly { nome: string; zoom: number }[] = [
  { nome: 'Fácil', zoom: 1 },
  { nome: 'Médio', zoom: 1.5 },
  { nome: 'Difícil', zoom: 2 },
  { nome: 'Extrema', zoom: 2.75 },
  { nome: 'Impossível', zoom: 3.5 },
];

/** "0,1 s", "2 s". */
export function textoOlhada(ms: number): string {
  return `${String(ms / 1000).replace('.', ',')} s`;
}

// ---------------------------------------------------------------- jogadas

/** As jogadas de uma partida: por carta, os mapas chutados em ordem ('' = pulou). */
export type JogadasFlash = string[][];

export interface FimCarta {
  done: boolean;
  won: boolean;
  /** Olhadas gastas sem acertar (0 = de primeira; 5 = não acertou). */
  erros: number;
}

/** Situação de uma carta pelas jogadas dela. */
export function fimDaCarta(jogadas: readonly string[], mapa: string): FimCarta {
  const hit = jogadas.indexOf(mapa);
  const won = hit !== -1;
  return { done: won || jogadas.length >= MAX_OLHADAS, won, erros: won ? hit : jogadas.length };
}

/**
 * Confere o formato das jogadas contra o gabarito (`mapas` = o mapa certo de cada carta):
 * no máximo 5 por carta, só mapas válidos ou pular, sem repetir mapa, nada depois do acerto e
 * nenhuma jogada numa carta antes de a anterior acabar. Devolve as jogadas ou o erro.
 */
export function lerJogadasFlash(raw: unknown, mapas: readonly string[], validos: readonly string[]): JogadasFlash | string {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > mapas.length) return 'jogadas inválidas';
  const out: JogadasFlash = [];
  for (let i = 0; i < raw.length; i++) {
    const carta = raw[i] as unknown;
    if (!Array.isArray(carta) || carta.length > MAX_OLHADAS) return 'jogadas inválidas';
    const js: string[] = [];
    for (const j of carta) {
      if (typeof j !== 'string' || (j !== PULAR && !validos.includes(j))) return 'mapa desconhecido';
      if (j !== PULAR && js.includes(j)) return 'mapa repetido na mesma carta';
      if (js.includes(mapas[i])) return 'jogadas depois do acerto';
      js.push(j);
    }
    if (js.length && i > 0 && !fimDaCarta(out[i - 1], mapas[i - 1]).done) return 'a carta anterior ainda não acabou';
    out.push(js);
  }
  return out;
}

/** Total do dia: cartas acertadas e olhadas gastas sem acertar (0 = tudo de primeira; 25 = nada). */
export function totalFlash(cartas: readonly { won: boolean; erros: number }[]): { acertos: number; erros: number } {
  return { acertos: cartas.filter((c) => c.won).length, erros: cartas.reduce((s, c) => s + c.erros, 0) };
}

export const ERROS_MAX_FLASH = CARTAS_FLASH * MAX_OLHADAS;

// ---------------------------------------------------------------- bônus: a região

/**
 * Nas duas últimas cartas, quem acerta o mapa ganha uma pergunta bônus: em que parte do mapa a foto
 * foi tirada? Uma tentativa só. Acertar vale uma estrela (desempata o dia); errar não tira nada.
 */
export const CARTAS_COM_BONUS: readonly number[] = [3, 4];

/** As partes de um mapa, na ordem em que aparecem. `prefixo` = como o nome oficial (em inglês) do lugar começa. */
export const REGIOES_FLASH: readonly { id: string; nome: string; prefixo: string }[] = [
  { id: 'a', nome: 'A', prefixo: 'A' },
  { id: 'b', nome: 'B', prefixo: 'B' },
  { id: 'c', nome: 'C', prefixo: 'C' },
  { id: 'mid', nome: 'Meio', prefixo: 'Mid' },
  { id: 'atk', nome: 'Base atacante', prefixo: 'Attacker Side' },
  { id: 'def', nome: 'Base defensora', prefixo: 'Defender Side' },
];
export const nomeRegiao = (id: string) => REGIOES_FLASH.find((r) => r.id === id)?.nome ?? id;

/** Região de um lugar pelo nome oficial em inglês ("B Tower" → 'b', "Defender Side Spawn" → 'def'); null = não dá para saber. */
export function regiaoDoNome(nome: string | undefined): string | null {
  if (!nome) return null;
  return REGIOES_FLASH.find((r) => nome === r.prefixo || nome.startsWith(`${r.prefixo} `))?.id ?? null;
}

/** Lê as respostas do bônus: uma por carta ('' = sem resposta). Devolve a lista ou o erro. */
export function lerRegioesFlash(raw: unknown): string[] | string {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > CARTAS_FLASH) return 'bônus inválido';
  if (!raw.every((r) => r === '' || REGIOES_FLASH.some((x) => x.id === r))) return 'região desconhecida';
  return raw as string[];
}

// ---------------------------------------------------------------- recorte

/** Grade do mapa de detalhe de cada foto (scripts/flash/gerar-detalhe.py). */
export const GRADE_DETALHE = { colunas: 16, linhas: 9 } as const;
/** Quantos recortes são sorteados por carta antes de escolher um. */
const TENTATIVAS_RECORTE = 4;
/** Um recorte "tem o que ver" se a nota média dele chega a esta fração da nota média da foto inteira. */
const PISO_DETALHE = 0.7;

/** Nota média (0..15) das células da grade cujo centro cai dentro do recorte; null = sem dado. */
export function detalheDoRecorte(r: Recorte, notas: string | undefined): number | null {
  const { colunas, linhas } = GRADE_DETALHE;
  if (!notas || notas.length !== colunas * linhas) return null;
  const lado = 1 / r.zoom;
  let soma = 0;
  let n = 0;
  for (let y = 0; y < linhas; y++) {
    for (let x = 0; x < colunas; x++) {
      const cx = (x + 0.5) / colunas;
      const cy = (y + 0.5) / linhas;
      if (cx < r.x || cx > r.x + lado || cy < r.y || cy > r.y + lado) continue;
      soma += parseInt(notas[y * colunas + x], 16) || 0;
      n++;
    }
  }
  return n ? soma / n : null;
}

/**
 * O pedaço da foto mostrado numa carta. Sorteia alguns recortes pela `chave` (o dia e a carta) e
 * pela foto, joga fora os que caem num pedaço liso (só céu, só chão) e fica com o mais longe do
 * centro da foto: o assunto da foto costuma estar no meio, então a beirada é mais difícil.
 * `notas` = mapa de detalhe da foto; sem ele, vale só a distância do centro.
 */
export function recorteFlash(foto: string, zoom: number, chave: string, notas?: string): Recorte {
  if (!(zoom > 1)) return { zoom: 1, x: 0, y: 0 };
  const rand = prng(hashString(`flash-recorte|${chave}|${foto}`));
  const sorteados = Array.from({ length: TENTATIVAS_RECORTE }, () => sortearRecorte(zoom, rand));
  const inteira = detalheDoRecorte({ zoom: 1, x: 0, y: 0 }, notas);
  const nota = (r: Recorte) => detalheDoRecorte(r, notas) ?? 0;
  let bons = sorteados;
  if (inteira !== null) {
    bons = sorteados.filter((r) => nota(r) >= inteira * PISO_DETALHE);
    // Nenhum passou (foto quase toda lisa): fica o que mais tem para ver.
    if (!bons.length) bons = [sorteados.reduce((a, b) => (nota(b) > nota(a) ? b : a))];
  }
  const longe = (r: Recorte) => Math.hypot(r.x + 0.5 / zoom - 0.5, r.y + 0.5 / zoom - 0.5);
  return bons.reduce((a, b) => (longe(b) > longe(a) ? b : a));
}

// ---------------------------------------------------------------- o que o servidor devolve

/** Como todo mundo foi numa carta (só de quem jogou no próprio dia). */
export interface StatsCartaFlash {
  /** Quantos terminaram a carta. */
  n: number;
  /** Quantos acertaram em cada olhada (5 posições). */
  olhadas: number[];
  /** Quantos não acertaram. */
  x: number;
  /** Os mapas errados mais chutados: [id do mapa, quantos]. */
  enganos: [string, number][];
  /** Bônus da região: quantos responderam e quantos acertaram. */
  regiao?: { n: number; ok: number };
}

/** A pergunta bônus de uma carta (só existe com o mapa acertado). Sem `resposta`, ainda está para responder. */
export interface BonusFlash {
  /** As partes que este mapa tem (ids de REGIOES_FLASH). */
  opcoes: string[];
  resposta?: string;
  /** A região certa: só depois da resposta. */
  certa?: string;
  ok?: boolean;
}

export interface CartaFlashView {
  nivel: string;
  zoom: number;
  jogadas: string[];
  done: boolean;
  won: boolean;
  /** Carta em jogo ou terminada: a foto e o pedaço dela. As cartas seguintes vêm sem nada. */
  foto?: string;
  recorte?: Recorte;
  /** Só com a carta terminada. */
  mapa?: string;
  /** Nome do lugar, quando a foto tem um. Com bônus na carta, só depois de ele ser respondido. */
  nome?: string;
  bonus?: BonusFlash;
  /** Foto enviada por um jogador: o apelido dele. */
  autor?: string;
  stats?: StatsCartaFlash;
}

export interface FlashView {
  /** Duração de cada olhada, em ms. */
  olhadas: number[];
  cartas: CartaFlashView[];
  /** Carta em jogo (−1 = acabou). */
  atual: number;
  done: boolean;
  acertos: number;
  erros: number;
  /** Bônus de região acertados. */
  estrelas: number;
  /** Carta com bônus esperando resposta (−1 = nenhuma). */
  pendente: number;
  /** Só no fim: quantos terminaram o dia e quantos deles foram pior do que você (mais olhadas; no empate, menos estrelas). */
  dia?: { n: number; piores: number };
}

// ---------------------------------------------------------------- estado salvo no navegador

export interface FlashRecord {
  key: string;
  jogadas: JogadasFlash;
  /** Respostas do bônus, uma por carta ('' = sem resposta). */
  regioes?: string[];
  estrelas?: number;
  acertos: number;
  erros: number;
  finishedAt: number;
}

export interface FlashAndamento {
  key: string;
  jogadas: JogadasFlash;
  regioes?: string[];
  /**
   * Quantas olhadas da carta em jogo já começaram. Guardado ANTES de a foto aparecer, para
   * recarregar a página não dar a mesma olhada de novo.
   */
  vistas: number;
}

export interface FlashState {
  dailies: Record<string, FlashRecord>;
  daily: FlashAndamento | null;
}

export const emptyFlash = (): FlashState => ({ dailies: {}, daily: null });

/** Uma linha por carta: 🟥 por olhada gasta, 🟩 no acerto e ⭐ no bônus da região (sem spoiler). */
export function gradeFlash(cartas: readonly { won: boolean; erros: number; estrela?: boolean }[]): string {
  return cartas.map((c) => '🟥'.repeat(c.erros) + (c.won ? '🟩' : '') + (c.estrela ? '⭐' : '')).join('\n');
}

/** Sequência de dias jogados e os totais, para a tela de fim e a de estatísticas. */
export function statsFlash(st: FlashState, hoje: string): { jogados: number; perfeitos: number; mediaErros: number; melhor: number | null } {
  const recs = Object.values(st.dailies).filter((r) => r.key <= hoje);
  const jogados = recs.length;
  return {
    jogados,
    perfeitos: recs.filter((r) => r.erros === 0).length,
    mediaErros: jogados ? Math.round((recs.reduce((s, r) => s + r.erros, 0) / jogados) * 10) / 10 : 0,
    melhor: jogados ? Math.min(...recs.map((r) => r.erros)) : null,
  };
}
