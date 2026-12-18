import { hashString, itemDoDia, seededShuffle } from './daily';

/**
 * Regras do modo "Frase do dia": uma fala de agente aparece escrita (o original em inglês e uma tradução livre), e o
 * jogador diz de qual agente ela é. Cada erro conta; com alguns erros aparecem a função e o gênero do agente.
 * Acertou o agente, ganha um bônus: dizer em que situação a fala aparece no jogo, entre 4 opções (uma tentativa).
 */

export const MAX_PALPITES_FRASE = 6;
/** Erros a partir dos quais aparecem a função e o gênero do agente. */
export const ERROS_FUNCAO_FRASE = 2;
export const ERROS_GENERO_FRASE = 4;

/** As situações das falas (seções das páginas de falas da wiki de VALORANT). */
export const SITUACOES = {
  escolha: 'Ao ser escolhido',
  inicio: 'No começo da partida',
  ultimate: 'Ao usar a ultimate',
  abate: 'Ao fazer um abate',
  fim_rodada: 'No fim de uma rodada',
  fim_partida: 'Ao vencer a partida',
  conversa: 'Falando de outro agente',
} as const;
export type Situacao = keyof typeof SITUACOES;

export interface Frase {
  /** `<agente>-<hash>`, ex.: "jett-1a2b3c". */
  id: string;
  agente: string;
  situacao: Situacao;
  /** A fala original, em inglês. */
  en: string;
  /** Tradução livre (não é a dublagem). */
  pt: string;
}

/** As 4 opções do bônus: a situação certa e mais 3, numa ordem fixa para cada frase. */
export function opcoesBonusFrase(f: Pick<Frase, 'id' | 'situacao'>): Situacao[] {
  const outras = (Object.keys(SITUACOES) as Situacao[]).filter((s) => s !== f.situacao);
  const tres = seededShuffle(outras, hashString(`frase-bonus|${f.id}`)).slice(0, 3);
  return seededShuffle([f.situacao, ...tres], hashString(`frase-ordem|${f.id}`));
}

export function fraseDoDia<T extends { id: string }>(dateKey: string, itens: T[], sal = 'frase-do-dia', inicio?: string): T {
  return itemDoDia(dateKey, itens, sal, inicio);
}
