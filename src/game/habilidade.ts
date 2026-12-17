import { hashString, itemDoDia, seededShuffle } from './daily';
import { normalize } from './match';

/**
 * Regras do modo "Habilidade do dia": a descrição oficial de uma habilidade aparece com quase todas as palavras
 * escondidas, e o jogador diz de qual agente ela é. Cada erro revela mais palavras (e, depois, a tecla e a função
 * do agente). O nome da habilidade e o do agente ficam sempre escondidos até o fim. Acertou o agente, ganha um
 * bônus: escolher o nome da habilidade entre as 4 do agente (uma tentativa).
 */

export const MAX_PALPITES_HAB = 6;
/** Fração das palavras à mostra depois de 0, 1, 2… erros. */
export const FRACOES_HAB = [0.3, 0.45, 0.6, 0.75, 0.9, 1] as const;
/** Erros a partir dos quais aparecem a tecla da habilidade e a função do agente. */
export const ERROS_TECLA = 2;
export const ERROS_FUNCAO = 4;

export type Tecla = 'q' | 'e' | 'c' | 'x';
export const TECLAS: Record<Tecla, string> = { q: 'Q', e: 'E', c: 'C', x: 'X (ultimate)' };

export interface Habilidade {
  /** `<agente>-<tecla>`, ex.: "jett-e". */
  id: string;
  agente: string;
  tecla: Tecla;
  nome: string;
  descricao: string;
}

/** Uma palavra da descrição: à mostra (texto) ou escondida (quantas letras tem, para o tamanho da tarja). */
export type Palavra = string | number;

const nucleo = (w: string) => normalize(w).replace(/[^a-z0-9]/g, '');

/**
 * Índices das palavras que entregam a resposta: as que formam o nome da habilidade (sequência inteira, em qualquer
 * caixa e com pontuação em volta) e o nome do agente.
 */
export function palavrasDoNome(palavras: string[], nomeHabilidade: string, nomeAgente: string): Set<number> {
  const out = new Set<number>();
  const nucleos = palavras.map(nucleo);
  for (const nome of [nomeHabilidade, nomeAgente]) {
    const alvo = nome.split(/\s+/).map(nucleo).filter(Boolean);
    if (!alvo.length) continue;
    for (let i = 0; i + alvo.length <= nucleos.length; i++) {
      if (alvo.every((w, k) => nucleos[i + k] === w)) for (let k = 0; k < alvo.length; k++) out.add(i + k);
    }
  }
  return out;
}

/** Quantas das `total` palavras reveláveis aparecem depois de `erros` erros (pelo menos 1). */
export function quantasVisiveis(total: number, erros: number): number {
  const f = FRACOES_HAB[Math.min(erros, FRACOES_HAB.length - 1)];
  return Math.min(total, Math.max(1, Math.ceil(total * f)));
}

/**
 * A descrição como o jogador a vê depois de `erros` erros. A ordem em que as palavras aparecem é fixa para cada
 * habilidade (sorteada pelo id), então recarregar a página mostra as mesmas. `tudo` = fim de jogo: mostra tudo.
 */
export function descricaoVisivel(h: Habilidade, nomeAgente: string, erros: number, tudo = false): Palavra[] {
  const palavras = h.descricao.split(/\s+/).filter(Boolean);
  if (tudo) return palavras;
  const nomes = palavrasDoNome(palavras, h.nome, nomeAgente);
  const livres = palavras.map((_, i) => i).filter((i) => !nomes.has(i));
  const ordem = seededShuffle(livres, hashString(`habilidade|${h.id}`));
  const mostrar = new Set(ordem.slice(0, quantasVisiveis(livres.length, erros)));
  return palavras.map((w, i) => (mostrar.has(i) ? w : w.length));
}

export function habilidadeDoDia<T extends { id: string }>(dateKey: string, itens: T[], sal = 'habilidade-do-dia', inicio?: string): T {
  return itemDoDia(dateKey, itens, sal, inicio);
}

/** 🟥 por palpite errado, 🟩 no acerto e ⭐ se acertou também o nome no bônus (sem spoiler). */
export function gradeHab(palpites: number, won: boolean, bonus: boolean): string {
  return '🟥'.repeat(won ? palpites - 1 : palpites) + (won ? '🟩' : '') + (bonus ? ' ⭐' : '');
}
