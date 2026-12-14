/**
 * Avatar em pixel art ("av:x:<fundo>.<cabelo>.<cabeca>.<roupa>.<calca>.<tenis>.<costas>.<pele>"): um boneco montado
 * com camadas geradas no PixelLab (public/pixel/avatar/), todas do mesmo tamanho (96x96) e alinhadas pixel a
 * pixel, empilhadas na ordem de PECAS_PIXEL. Aqui ficam só os nomes das peças (o servidor valida sem
 * carregar o desenho); o desenho vem de `src/ui/avatar-pixel.ts`.
 * A ordem das peças e das listas faz parte do código guardado: só acrescente no fim.
 */

import { FUNDOS_AVATAR } from './avatar';

export interface ItemPixel {
  /** Nome do arquivo em public/pixel/avatar/ (sem .png); '' = nenhum. */
  arq: string;
  nome: string;
  /** Peça de cabeça que cobre o cabelo inteiro (o cabelo não é desenhado). */
  escondeCabelo?: boolean;
}

const SEM: ItemPixel = { arq: '', nome: 'Nenhum' };

/** As peças, na ordem do código. O fundo usa as cores de FUNDOS_AVATAR. */
export const PECAS_PIXEL = {
  cabelo: [
    { arq: 'cabelo-castanho', nome: 'Castanho curto' },
    { arq: 'cabelo-rosa', nome: 'Rosa com rabo de cavalo' },
    { arq: 'cabelo-azul', nome: 'Azul espetado' },
    { ...SEM, nome: 'Careca' },
    { arq: 'cabelo-preto-longo', nome: 'Preto longo' },
    { arq: 'cabelo-black-power', nome: 'Black power' },
    { arq: 'cabelo-loiro-chanel', nome: 'Loiro chanel' },
    { arq: 'cabelo-ruivo', nome: 'Ruivo bagunçado' },
    { arq: 'cabelo-verde-coques', nome: 'Verde com coques' },
  ],
  cabeca: [
    SEM,
    { arq: 'cabeca-bone', nome: 'Boné' },
    { arq: 'cabeca-capuz-sapo', nome: 'Capuz de sapo', escondeCabelo: true },
    { arq: 'cabeca-cartola', nome: 'Cartola' },
    { arq: 'cabeca-gorro', nome: 'Gorro' },
    { arq: 'cabeca-headset', nome: 'Headset gamer' },
    { arq: 'cabeca-bandana', nome: 'Bandana' },
    { arq: 'cabeca-cowboy', nome: 'Chapéu de cowboy' },
    { arq: 'cabeca-mago', nome: 'Chapéu de mago' },
    { arq: 'cabeca-coroa', nome: 'Coroa' },
  ],
  roupa: [
    { arq: 'roupa-camiseta', nome: 'Camiseta branca' },
    { arq: 'roupa-jaqueta', nome: 'Jaqueta universitária' },
    { arq: 'roupa-moletom', nome: 'Moletom amarelo' },
    { arq: 'roupa-jaqueta-couro', nome: 'Jaqueta de couro' },
    { arq: 'roupa-jaqueta-militar', nome: 'Jaqueta militar' },
    { arq: 'roupa-listrada', nome: 'Camisa listrada' },
    { arq: 'roupa-agasalho-roxo', nome: 'Agasalho roxo' },
    { arq: 'roupa-regata-basquete', nome: 'Regata de basquete' },
  ],
  calca: [
    { arq: 'calca-jeans', nome: 'Calça jeans' },
    { arq: 'calca-bermuda', nome: 'Bermuda preta' },
    { arq: 'calca-caqui', nome: 'Calça cáqui' },
    { arq: 'calca-moletom-vermelha', nome: 'Calça de moletom vermelha' },
    { arq: 'calca-saia-xadrez', nome: 'Saia xadrez' },
  ],
  tenis: [
    { arq: 'tenis-branco', nome: 'Tênis branco' },
    { arq: 'tenis-vermelho', nome: 'Tênis vermelho' },
    { arq: 'tenis-coturno', nome: 'Coturno' },
    { arq: 'tenis-galocha', nome: 'Galocha amarela' },
  ],
  costas: [SEM, { arq: 'costas-mochila', nome: 'Mochila' }, { arq: 'costas-asas', nome: 'Asas de anjo' }, { arq: 'costas-capa', nome: 'Capa vermelha' }],
  /** O corpo (a primeira camada) em cada tom de pele: os outros tons são o corpo do PixelLab recolorido. */
  pele: [
    { arq: 'corpo', nome: 'Pele 1' },
    { arq: 'corpo-pele-2', nome: 'Pele 2' },
    { arq: 'corpo-pele-3', nome: 'Pele 3' },
    { arq: 'corpo-pele-4', nome: 'Pele 4' },
    { arq: 'corpo-pele-5', nome: 'Pele 5' },
    { arq: 'corpo-pele-6', nome: 'Pele 6' },
  ],
} as const satisfies Record<string, readonly ItemPixel[]>;

export type PecaPixel = keyof typeof PECAS_PIXEL;
export const ORDEM_PIXEL = Object.keys(PECAS_PIXEL) as PecaPixel[];
/** Ordem de desenho (de baixo para cima), depois do corpo. */
export const CAMADAS_PIXEL: readonly PecaPixel[] = ['calca', 'tenis', 'roupa', 'costas', 'cabelo', 'cabeca'];

export type BonecoPixel = { fundo: number } & Record<PecaPixel, number>;

export const PIXEL_PADRAO: BonecoPixel = { fundo: 6, cabelo: 0, cabeca: 0, roupa: 0, calca: 0, tenis: 0, costas: 0, pele: 0 };

export const codigoPixel = (b: BonecoPixel) => `av:x:${[b.fundo, ...ORDEM_PIXEL.map((k) => b[k])].join('.')}`;

const RE_PIXEL = /^av:x:(\d{1,2}(?:\.\d{1,2})*)$/;

/** Lê um código de avatar em pixel art; null se não for um (ou alguma peça estiver fora da lista). */
export function lerPixel(s: unknown): BonecoPixel | null {
  const m = typeof s === 'string' && s.length <= 40 ? RE_PIXEL.exec(s) : null;
  if (!m) return null;
  const n = m[1].split('.').map(Number);
  if (n.length !== ORDEM_PIXEL.length + 1 || n[0] >= FUNDOS_AVATAR.length) return null;
  const b = { fundo: n[0] } as BonecoPixel;
  for (let i = 0; i < ORDEM_PIXEL.length; i++) {
    const k = ORDEM_PIXEL[i];
    if (n[i + 1] >= PECAS_PIXEL[k].length) return null;
    b[k] = n[i + 1];
  }
  return b;
}

/** Os arquivos das camadas, de baixo para cima (o corpo primeiro). */
export function camadasPixel(b: BonecoPixel): string[] {
  const cabeca: ItemPixel = PECAS_PIXEL.cabeca[b.cabeca];
  return [
    PECAS_PIXEL.pele[b.pele].arq,
    ...CAMADAS_PIXEL.filter((k) => !(k === 'cabelo' && cabeca.escondeCabelo))
      .map((k) => (PECAS_PIXEL[k][b[k]] as ItemPixel).arq)
      .filter(Boolean),
  ];
}

/** Um boneco sorteado (botão "Aleatório"). */
export function pixelAleatorio(rand: () => number = Math.random): BonecoPixel {
  const b = { fundo: Math.floor(rand() * FUNDOS_AVATAR.length) } as BonecoPixel;
  for (const k of ORDEM_PIXEL) b[k] = Math.floor(rand() * PECAS_PIXEL[k].length);
  // Chapéu e algo nas costas ficam para metade dos sorteios (senão quase todo boneco sairia de chapéu).
  if (rand() < 0.5) b.cabeca = 0;
  if (rand() < 0.6) b.costas = 0;
  return b;
}
