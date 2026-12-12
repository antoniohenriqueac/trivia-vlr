/**
 * Recorte da foto de perfil no navegador: o jogador escolhe um arquivo, arrasta e aproxima dentro de um
 * quadrado, e a foto sai reduzida para 256x256 em WebP (ou JPEG, no navegador que não gera WebP),
 * já pequena o bastante para o envio (o servidor aceita até 300 KB).
 *
 * Pedaço à parte do site (import dinâmico), aberto pelo botão "Enviar foto" da conta.
 */

export const FOTO_LADO = 256;
export const FOTO_MAX_BYTES = 300 * 1024;
const TIPOS_ACEITOS = ['image/webp', 'image/png', 'image/jpeg'];
/** Fotos de câmera grandes demais travam o navegador ao decodificar: corta antes. */
const ARQUIVO_MAX_BYTES = 20 * 1024 * 1024;

/** O quadrado recortado: posição e lado (em pixels da imagem original). */
export interface Recorte {
  x: number;
  y: number;
  lado: number;
}

/** Recorte do meio da imagem com o zoom dado (1 = o maior quadrado que cabe; 4 = um quarto dele). */
export function recorteCentral(w: number, h: number, zoom: number): Recorte {
  const lado = Math.min(w, h) / Math.max(1, zoom);
  return { x: (w - lado) / 2, y: (h - lado) / 2, lado };
}

/** Mantém o recorte dentro da imagem. */
export function prenderRecorte(r: Recorte, w: number, h: number): Recorte {
  const lado = Math.min(r.lado, w, h);
  return { lado, x: Math.min(Math.max(0, r.x), w - lado), y: Math.min(Math.max(0, r.y), h - lado) };
}

function desenhar(canvas: HTMLCanvasElement, img: CanvasImageSource, r: Recorte) {
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, r.x, r.y, r.lado, r.lado, 0, 0, canvas.width, canvas.height);
}

const blobDe = (canvas: HTMLCanvasElement, tipo: string, q: number) => new Promise<Blob | null>((ok) => canvas.toBlob(ok, tipo, q));

/** A foto final (256x256): WebP quando o navegador gera, senão JPEG; baixa a qualidade até caber em 300 KB. */
export async function gerarFoto(img: CanvasImageSource, r: Recorte): Promise<Blob | null> {
  const canvas = document.createElement('canvas');
  canvas.width = FOTO_LADO;
  canvas.height = FOTO_LADO;
  desenhar(canvas, img, r);
  for (const q of [0.86, 0.75, 0.6, 0.45]) {
    let b = await blobDe(canvas, 'image/webp', q);
    // Navegador sem WebP devolve PNG: aí vai em JPEG (fundo escuro no lugar do transparente).
    if (!b || b.type !== 'image/webp') {
      const ctx = canvas.getContext('2d')!;
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = '#1a1e29';
      ctx.fillRect(0, 0, FOTO_LADO, FOTO_LADO);
      ctx.globalCompositeOperation = 'source-over';
      b = await blobDe(canvas, 'image/jpeg', q);
    }
    if (b && b.size <= FOTO_MAX_BYTES && TIPOS_ACEITOS.includes(b.type)) return b;
  }
  return null;
}

async function carregar(arquivo: File): Promise<HTMLImageElement> {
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

/** Abre o seletor de arquivo; null se o jogador desistir. */
export function escolherArquivo(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = TIPOS_ACEITOS.join(',');
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null), { once: true });
    input.addEventListener('cancel', () => resolve(null), { once: true });
    input.click();
  });
}

/**
 * Escolhe o arquivo, abre o recorte e devolve a foto pronta (Blob de 256x256), ou null se desistir.
 * `erro` recebe a frase a mostrar quando o arquivo não serve.
 */
export async function escolherERecortar(erro: (msg: string) => void): Promise<Blob | null> {
  const arquivo = await escolherArquivo();
  if (!arquivo) return null;
  if (!TIPOS_ACEITOS.includes(arquivo.type)) {
    erro('Escolha uma imagem em JPG, PNG ou WebP.');
    return null;
  }
  if (arquivo.size > ARQUIVO_MAX_BYTES) {
    erro('Essa imagem é grande demais (máximo 20 MB).');
    return null;
  }
  let img: HTMLImageElement;
  try {
    img = await carregar(arquivo);
  } catch {
    erro('Não deu para abrir essa imagem. Tente outra.');
    return null;
  }
  if (img.naturalWidth < 32 || img.naturalHeight < 32) {
    erro('Essa imagem é pequena demais.');
    return null;
  }
  return abrirRecorte(img);
}

/** O modal do recorte: quadrado com a prévia redonda, arrastar para mover, controle de zoom. */
function abrirRecorte(img: HTMLImageElement): Promise<Blob | null> {
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const dlg = document.createElement('dialog');
  dlg.className = 'confirmar-modal foto-modal';
  dlg.setAttribute('aria-labelledby', 'foto-modal-tit');
  dlg.innerHTML = `<div class="av-modal-topo"><h2 id="foto-modal-tit">📷 Ajuste a sua foto</h2>
      <button type="button" class="creditos-fechar" data-foto-fechar aria-label="Fechar">×</button></div>
    <p class="fine">Arraste para enquadrar e use o zoom. A foto fica redonda no site.</p>
    <div class="foto-recorte">
      <canvas class="foto-recorte-tela" width="${FOTO_LADO}" height="${FOTO_LADO}" data-foto-tela aria-label="Prévia da foto" role="img"></canvas>
      <canvas class="foto-recorte-mini" width="64" height="64" data-foto-mini aria-hidden="true"></canvas>
    </div>
    <label class="foto-zoom">Zoom <input type="range" min="1" max="4" step="0.01" value="1" data-foto-zoom /></label>
    <p class="feedback" role="status" data-foto-msg></p>
    <div class="confirmar-acoes"><button type="button" class="btn ghost" data-foto-cancelar>Cancelar</button>
      <button type="button" class="btn primary" data-foto-usar>Usar esta foto</button></div>`;
  document.body.append(dlg);
  const tela = dlg.querySelector<HTMLCanvasElement>('[data-foto-tela]')!;
  const mini = dlg.querySelector<HTMLCanvasElement>('[data-foto-mini]')!;
  const zoom = dlg.querySelector<HTMLInputElement>('[data-foto-zoom]')!;
  let r = recorteCentral(w, h, 1);
  const pintar = () => {
    desenhar(tela, img, r);
    desenhar(mini, img, r);
  };
  pintar();

  zoom.addEventListener('input', () => {
    // O zoom mantém o centro do recorte.
    const cx = r.x + r.lado / 2;
    const cy = r.y + r.lado / 2;
    const lado = Math.min(w, h) / Number(zoom.value);
    r = prenderRecorte({ lado, x: cx - lado / 2, y: cy - lado / 2 }, w, h);
    pintar();
  });
  let arraste: { px: number; py: number; x: number; y: number } | null = null;
  tela.addEventListener('pointerdown', (e) => {
    arraste = { px: e.clientX, py: e.clientY, x: r.x, y: r.y };
    tela.setPointerCapture(e.pointerId);
  });
  tela.addEventListener('pointermove', (e) => {
    if (!arraste) return;
    // Pixels da tela -> pixels da imagem (o quadrado mostrado tem `r.lado` pixels da imagem).
    const escala = r.lado / tela.getBoundingClientRect().width;
    r = prenderRecorte({ lado: r.lado, x: arraste.x - (e.clientX - arraste.px) * escala, y: arraste.y - (e.clientY - arraste.py) * escala }, w, h);
    pintar();
  });
  const soltar = () => (arraste = null);
  tela.addEventListener('pointerup', soltar);
  tela.addEventListener('pointercancel', soltar);
  tela.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      zoom.value = String(Math.min(4, Math.max(1, Number(zoom.value) - e.deltaY / 500)));
      zoom.dispatchEvent(new Event('input'));
    },
    { passive: false },
  );

  return new Promise((resolve) => {
    let resposta: Blob | null = null;
    const fechar = (v: Blob | null) => {
      resposta = v;
      dlg.close();
    };
    dlg.querySelector('[data-foto-cancelar]')!.addEventListener('click', () => fechar(null));
    dlg.querySelector('[data-foto-fechar]')!.addEventListener('click', () => fechar(null));
    dlg.querySelector<HTMLButtonElement>('[data-foto-usar]')!.addEventListener('click', async (e) => {
      const b = e.currentTarget as HTMLButtonElement;
      b.disabled = true;
      const foto = await gerarFoto(img, r);
      if (foto) return fechar(foto);
      b.disabled = false;
      dlg.querySelector<HTMLElement>('[data-foto-msg]')!.innerHTML = '<span class="bad">Não deu para preparar a foto neste navegador.</span>';
    });
    dlg.addEventListener('close', () => {
      dlg.remove();
      resolve(resposta);
    });
    if (typeof dlg.showModal === 'function') dlg.showModal();
    else dlg.setAttribute('open', '');
  });
}
