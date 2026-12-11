/**
 * Skins do avatar: peças especiais por cima do boneco (fundo animado, acessório na cabeça, moldura e mascote).
 * Aqui ficam só os nomes e a raridade (o servidor confere sem carregar o desenho); o desenho vem de
 * `src/ui/avatar-skins.ts`. A ordem das listas faz parte do código guardado: só acrescente no fim.
 * O índice 0 de cada lista é "sem".
 */
export type Raridade = 'raro' | 'epico' | 'lendario';
export const NOME_RARIDADE: Record<Raridade, string> = { raro: 'Raro', epico: 'Épico', lendario: 'Lendário' };

export interface ItemSkin {
  id: string;
  nome: string;
  raridade?: Raridade;
}

export const SKINS = {
  fundo: [
    { id: 'sem', nome: 'Normal' },
    { id: 'neon', nome: 'Grade neon', raridade: 'raro' },
    { id: 'confete', nome: 'Confete', raridade: 'raro' },
    { id: 'galaxia', nome: 'Galáxia', raridade: 'epico' },
    { id: 'chamas', nome: 'Chamas', raridade: 'epico' },
    { id: 'tempestade', nome: 'Tempestade', raridade: 'epico' },
    { id: 'radiante', nome: 'Radiante', raridade: 'lendario' },
    { id: 'holo', nome: 'Holográfico', raridade: 'lendario' },
  ],
  acessorio: [
    { id: 'sem', nome: 'Sem' },
    { id: 'gato', nome: 'Orelhas de gato', raridade: 'raro' },
    { id: 'festa', nome: 'Chapéu de festa', raridade: 'raro' },
    { id: 'headset', nome: 'Headset gamer', raridade: 'raro' },
    { id: 'chifres', nome: 'Chifres', raridade: 'epico' },
    { id: 'aureola', nome: 'Auréola', raridade: 'epico' },
    { id: 'antenas', nome: 'Antenas alien', raridade: 'epico' },
    { id: 'coroa', nome: 'Coroa', raridade: 'lendario' },
    { id: 'chama', nome: 'Cabeça em chamas', raridade: 'lendario' },
  ],
  moldura: [
    { id: 'sem', nome: 'Sem' },
    { id: 'ouro', nome: 'Ouro', raridade: 'raro' },
    { id: 'gelo', nome: 'Gelo', raridade: 'raro' },
    { id: 'neon', nome: 'Neon pulsante', raridade: 'epico' },
    { id: 'louros', nome: 'Louros', raridade: 'epico' },
    { id: 'arcoiris', nome: 'Arco-íris girando', raridade: 'lendario' },
    { id: 'fogo', nome: 'Anel de fogo', raridade: 'lendario' },
  ],
  mascote: [
    { id: 'sem', nome: 'Sem' },
    { id: 'pintinho', nome: 'Pintinho', raridade: 'raro' },
    { id: 'gato', nome: 'Gatinho', raridade: 'raro' },
    { id: 'raposa', nome: 'Raposa', raridade: 'epico' },
    { id: 'fantasma', nome: 'Fantasma', raridade: 'epico' },
    { id: 'robo', nome: 'Robô', raridade: 'epico' },
    { id: 'dragao', nome: 'Dragão', raridade: 'lendario' },
  ],
} as const satisfies Record<string, readonly ItemSkin[]>;

export type PecaSkin = keyof typeof SKINS;
export const ORDEM_SKIN = Object.keys(SKINS) as PecaSkin[];
/** As skins de um avatar: o índice de cada peça (0 = sem). */
export type Skin = Record<PecaSkin, number>;
export const SEM_SKIN: Skin = { fundo: 0, acessorio: 0, moldura: 0, mascote: 0 };

/** A raridade mais alta entre as peças do avatar (null = nenhuma skin). */
export function raridadeDaSkin(s: Skin): Raridade | null {
  const ordem: Raridade[] = ['raro', 'epico', 'lendario'];
  let melhor = -1;
  for (const k of ORDEM_SKIN) {
    const r = (SKINS[k][s[k]] as ItemSkin | undefined)?.raridade;
    if (r) melhor = Math.max(melhor, ordem.indexOf(r));
  }
  return melhor < 0 ? null : ordem[melhor];
}
