import { ENVIO_ALTURA, ENVIO_LARGURA, ENVIO_MAX_BYTES, ENVIO_ORIGINAL_MIN_ALTURA, ENVIO_ORIGINAL_MIN_LARGURA } from '../game/envios';

/**
 * Prepara no navegador a foto de mapa que o jogador vai enviar: corta o screenshot no meio para
 * 16:9 e reduz para 1280×720 (o tamanho das fotos do jogo), em WebP (ou JPEG, no navegador que
 * não gera WebP), baixando a qualidade até caber no limite do servidor.
 */

export const TIPOS_DE_ARQUIVO = ['image/png', 'image/jpeg', 'image/webp'];
/** Arquivos enormes travam o navegador ao decodificar: corta antes. */
export const ARQUIVO_MAX_BYTES = 30 * 1024 * 1024;

export interface Retangulo {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** O maior retângulo 16:9 que cabe na imagem, no meio dela. */
export function recorte169(w: number, h: number): Retangulo {
  const alvo = ENVIO_LARGURA / ENVIO_ALTURA;
  if (w / h > alvo) {
    const lw = h * alvo;
    return { x: (w - lw) / 2, y: 0, w: lw, h };
  }
  const lh = w / alvo;
  return { x: 0, y: (h - lh) / 2, w, h: lh };
}

/** Por que o arquivo escolhido não serve (frase para o jogador); null = serve. */
export function problemaDoArquivo(tipo: string, bytes: number): string | null {
  if (!TIPOS_DE_ARQUIVO.includes(tipo)) return 'Escolha uma imagem em PNG, JPG ou WebP.';
  if (bytes > ARQUIVO_MAX_BYTES) return 'Essa imagem é grande demais (máximo 30 MB).';
  return null;
}

/** Por que a imagem aberta não serve; null = serve. O corte para 16:9 precisa sobrar com pelo menos 1280×720. */
export function problemaDaImagem(w: number, h: number): string | null {
  const r = recorte169(w, h);
  if (r.w < ENVIO_ORIGINAL_MIN_LARGURA || r.h < ENVIO_ORIGINAL_MIN_ALTURA)
    return `Essa imagem é pequena demais: o screenshot precisa ter pelo menos ${ENVIO_ORIGINAL_MIN_LARGURA}×${ENVIO_ORIGINAL_MIN_ALTURA} (Full HD é o ideal).`;
  return null;
}

export async function abrirImagem(arquivo: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(arquivo);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } finally {
    // A imagem já decodificada continua desenhável depois de soltar o endereço.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

const blobDe = (canvas: HTMLCanvasElement, tipo: string, q: number) => new Promise<Blob | null>((ok) => canvas.toBlob(ok, tipo, q));

/** A foto pronta para o envio (1280×720), ou null se o navegador não conseguir gerar uma que caiba. */
export async function prepararFotoDeMapa(img: HTMLImageElement): Promise<Blob | null> {
  const canvas = document.createElement('canvas');
  canvas.width = ENVIO_LARGURA;
  canvas.height = ENVIO_ALTURA;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const r = recorte169(img.naturalWidth, img.naturalHeight);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, r.x, r.y, r.w, r.h, 0, 0, ENVIO_LARGURA, ENVIO_ALTURA);
  for (const q of [0.86, 0.78, 0.68, 0.55, 0.42]) {
    let b = await blobDe(canvas, 'image/webp', q);
    // Navegador sem WebP devolve PNG: aí vai em JPEG.
    if (!b || b.type !== 'image/webp') b = await blobDe(canvas, 'image/jpeg', q);
    if (b && (b.type === 'image/webp' || b.type === 'image/jpeg') && b.size <= ENVIO_MAX_BYTES) return b;
  }
  return null;
}
