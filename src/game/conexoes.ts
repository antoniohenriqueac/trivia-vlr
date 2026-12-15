import { hashString, seededShuffle } from './daily';
import { normalize } from './match';

/**
 * Regras do modo "Conexões": 16 nomes na tela, que formam 4 grupos de 4. O jogador marca 4 e
 * confere; grupo certo sai do quadro com o título. MAX_ERROS erros e acabou.
 *
 * O quadro sai do catálogo da Trivia: cada grupo é uma pergunta ("Cite um agente Sentinela") e os
 * itens são respostas dela. Um item só entra se for resposta de UM ÚNICO grupo do quadro — nunca
 * há nome que caiba em dois grupos.
 */

export const GRUPOS = 4;
export const POR_GRUPO = 4;
export const MAX_ERROS = 4;
export const PECAS = GRUPOS * POR_GRUPO;
/** Letra de cada peça do quadro (a–p), na ordem embaralhada em que aparece. */
export const LETRAS_CX = 'abcdefghijklmnop';

/** Um grupo possível: o título e TODAS as respostas que pertencem a ele. */
export interface CXFonte {
  id: string;
  titulo: string;
  /** Grupos da mesma família têm respostas do mesmo tipo (agentes, armas, times…). */
  familia: string;
  itens: string[];
}

export interface CXGrupo {
  id: string;
  titulo: string;
  itens: string[];
}

export interface CXQuadro {
  /** Os 4 grupos, na ordem das cores (0 = amarelo … 3 = roxo). */
  grupos: CXGrupo[];
  /** pecas[i] = [grupo, item] da peça de letra LETRAS_CX[i]. */
  pecas: [number, number][];
}

const chaves = (itens: string[]) => new Set(itens.map(normalize));

/**
 * Monta os 4 grupos a partir de 4 fontes: de cada uma, 4 itens que não são resposta de nenhuma
 * das outras três. Devolve null se alguma fonte não tiver 4 itens exclusivos.
 */
export function montarGrupos(fontes: CXFonte[], semente: number): CXGrupo[] | null {
  const sets = fontes.map((f) => chaves(f.itens));
  const grupos: CXGrupo[] = [];
  for (let g = 0; g < fontes.length; g++) {
    const vistos = new Set<string>();
    const exclusivos = fontes[g].itens.filter((nome) => {
      const k = normalize(nome);
      if (!k || vistos.has(k) || sets.some((s, o) => o !== g && s.has(k))) return false;
      vistos.add(k);
      return true;
    });
    if (exclusivos.length < POR_GRUPO) return null;
    grupos.push({ id: fontes[g].id, titulo: fontes[g].titulo, itens: seededShuffle(exclusivos, semente + g).slice(0, POR_GRUPO) });
  }
  return grupos;
}

/**
 * Quadro de uma partida, pela semente. Metade das vezes os 4 grupos são da mesma família (4 grupos
 * de agentes: mais difícil); na outra metade, 2 famílias com 2 grupos cada. Tenta combinações até
 * achar uma em que todo grupo tenha 4 itens exclusivos.
 */
export function gerarQuadro(fontes: CXFonte[], semente: string): CXQuadro {
  const porFamilia = new Map<string, CXFonte[]>();
  for (const f of [...fontes].sort((a, b) => a.id.localeCompare(b.id))) porFamilia.set(f.familia, [...(porFamilia.get(f.familia) ?? []), f]);
  const familias = [...porFamilia.keys()].sort();
  for (let n = 0; n < 500; n++) {
    const h = hashString(`conexoes|${semente}|${n}`);
    const fams = seededShuffle(familias, h);
    const uma = h % 2 === 0 && porFamilia.get(fams[0])!.length >= GRUPOS;
    const escolha = uma
      ? seededShuffle(porFamilia.get(fams[0])!, h + 1).slice(0, GRUPOS)
      : [...seededShuffle(porFamilia.get(fams[0])!, h + 1).slice(0, 2), ...seededShuffle(porFamilia.get(fams[1])!, h + 2).slice(0, 2)];
    if (escolha.length < GRUPOS) continue;
    const grupos = montarGrupos(seededShuffle(escolha, h + 3), h + 4);
    if (!grupos) continue;
    const todas: [number, number][] = grupos.flatMap((_, g) => Array.from({ length: POR_GRUPO }, (_, i) => [g, i] as [number, number]));
    return { grupos, pecas: seededShuffle(todas, h + 5) };
  }
  throw new Error('conexões: nenhum quadro válido para a semente');
}

/** Palpite: 4 letras diferentes (a–p), em ordem alfabética. Devolve a forma canônica ou null. */
export function lerPalpiteCX(p: unknown): string | null {
  if (typeof p !== 'string' || p.length !== POR_GRUPO) return null;
  const letras = [...p].sort();
  if (letras.some((c) => !LETRAS_CX.includes(c)) || new Set(letras).size !== POR_GRUPO) return null;
  return letras.join('');
}

export interface CXJogada {
  letras: string;
  /** Grupo acertado (0–3), ou null se errou. */
  grupo: number | null;
  /** Errou por um: 3 das 4 são do mesmo grupo. */
  quase: boolean;
}

export interface CXPartida {
  jogadas: CXJogada[];
  /** Grupos já resolvidos, na ordem em que saíram. */
  resolvidos: number[];
  erros: number;
  done: boolean;
  won: boolean;
}

/** Confere a lista de palpites, em ordem. Devolve o erro (texto) se a lista não for uma partida possível. */
export function jogarCX(quadro: CXQuadro, palpites: string[]): CXPartida | string {
  const jogadas: CXJogada[] = [];
  const resolvidos: number[] = [];
  let erros = 0;
  const acabou = () => resolvidos.length === GRUPOS || erros >= MAX_ERROS;
  for (const letras of palpites) {
    if (acabou()) return 'palpites depois do fim';
    if (jogadas.some((j) => j.letras === letras)) return 'palpite repetido';
    const grupos = [...letras].map((c) => quadro.pecas[LETRAS_CX.indexOf(c)][0]);
    if (grupos.some((g) => resolvidos.includes(g))) return 'peça de um grupo já resolvido';
    const conta = new Map<number, number>();
    for (const g of grupos) conta.set(g, (conta.get(g) ?? 0) + 1);
    const maior = Math.max(...conta.values());
    if (maior === POR_GRUPO) {
      resolvidos.push(grupos[0]);
      jogadas.push({ letras, grupo: grupos[0], quase: false });
    } else {
      erros++;
      jogadas.push({ letras, grupo: null, quase: maior === POR_GRUPO - 1 });
    }
  }
  return { jogadas, resolvidos, erros, done: acabou(), won: resolvidos.length === GRUPOS };
}

export const EMOJI_CX = ['🟨', '🟩', '🟦', '🟪'];

/** Uma linha por palpite, com a cor do grupo de cada peça marcada (sem nomes: sem spoiler). */
export function gradeCX(cores: number[][]): string {
  return cores.map((l) => l.map((g) => EMOJI_CX[g]).join('')).join('\n');
}
