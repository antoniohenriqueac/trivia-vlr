import { cliqueParaNorm, type MapaInfo, type Ponto } from '../game/mapas';
import { esc } from './html';

/**
 * Minimapa clicável com zoom (modo Mapas: solo, diário, 1x1 e chat).
 *
 * - O quadrado inteiro do PNG (inclusive a parte transparente) é o sistema 0..1.
 * - Zoom de 1× a 4×: botões +/−, roda do mouse, pinça com dois dedos, teclas + e −.
 *   Com zoom, arrastar move o mapa. Um toque/clique SEM arrastar marca o palpite.
 * - O clique é convertido pelo retângulo RENDERIZADO da camada com zoom
 *   (`getBoundingClientRect` já inclui o transform), então a conta é a mesma de sempre.
 * - Teclado: setas movem o marcador (Shift = passo maior), Enter confirma.
 * - Nos jogos (`umClique`): o clique já envia o palpite, como no GeoGuessr. Uma chave embaixo do mapa
 *   desliga isso (aí o clique só marca e o botão confirma); a escolha fica guardada no navegador.
 */

const CHAVE_UM_CLIQUE = 'triviavlr:mapa-um-clique';
/** O clique no minimapa já envia o palpite? (padrão: sim) */
export function umCliqueLigado(): boolean {
  try {
    return localStorage.getItem(CHAVE_UM_CLIQUE) !== '0';
  } catch {
    return true;
  }
}
function guardarUmClique(sim: boolean) {
  try {
    localStorage.setItem(CHAVE_UM_CLIQUE, sim ? '1' : '0');
  } catch {
    /* modo privado */
  }
}
export const chaveUmCliqueHtml = (ligado = umCliqueLigado()) =>
  `<label class="ab-chave mp-um-clique" data-um-clique title="Ligado: clicar no minimapa já envia o palpite. Desligado: o clique só marca o ponto e você confirma no botão."><input type="checkbox" role="switch"${
    ligado ? ' checked' : ''
  } /><span>Enviar o palpite no clique <small>(desligue para confirmar no botão)</small></span></label>`;

export const ZOOM_MAX = 4;
/** Movimento (px) a partir do qual um toque vira arrasto e não marca palpite. */
const ARRASTO_PX = 7;

export interface Marca {
  p: Ponto;
  /** Classe extra do marcador: 'certo' (verde), 'palpite' (amarelo), 'outro' (azul). */
  tipo: 'certo' | 'palpite' | 'outro';
  rotulo?: string;
}

export interface Minimapa {
  /** Marcador do palpite atual (null = some). */
  setPalpite(p: Ponto | null): void;
  /** Mostra a resposta: marcadores e linhas do(s) palpite(s) até o lugar certo. Trava os cliques. */
  revelar(certo: Ponto, palpites: Marca[]): void;
  travar(sim: boolean): void;
  resetZoom(): void;
  destroy(): void;
}

export function minimapaHtml(mapa: MapaInfo, src: string, extra = ''): string {
  return `<div class="mp-minimapa" data-minimapa tabindex="0" role="application" style="--z:1"
      aria-label="Minimapa de ${esc(mapa.nome)}. Clique ou toque onde fica o lugar; com zoom, arraste para mover. No teclado: setas movem o marcador, + e − dão zoom, Enter confirma.">
      <div class="mp-mm-zoom" data-zoom>
        <img src="${esc(src)}" width="1024" height="1024" alt="" draggable="false" />
        <svg class="mp-linha" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true" data-linhas></svg>
        <div data-marcas></div>
      </div>
      <div class="mp-mm-ctrl" data-ctrl>
        <button type="button" class="mp-mm-btn" data-z="+" aria-label="Mais zoom">+</button>
        <button type="button" class="mp-mm-btn" data-z="-" aria-label="Menos zoom">−</button>
      </div>
      ${extra}
    </div>`;
}

export function montarMinimapa(
  el: HTMLElement,
  /**
   * `fixas`: marcadores que ficam sempre no mapa, junto com o palpite (ex.: o callout em #/cameras).
   * `umClique`: nos jogos, o clique já envia o palpite (com a chave embaixo do mapa para desligar).
   */
  opts: { onPalpite?: (p: Ponto) => void; onConfirmar?: () => void; fixas?: Marca[]; umClique?: boolean } = {},
): Minimapa {
  const camada = el.querySelector<HTMLElement>('[data-zoom]')!;
  const marcas = el.querySelector<HTMLElement>('[data-marcas]')!;
  const linhas = el.querySelector<SVGElement>('[data-linhas]')!;
  let z = 1;
  let tx = 0;
  let ty = 0;
  let travado = false;
  let palpite: Ponto | null = null;

  const W = () => el.clientWidth || 1;
  const H = () => el.clientHeight || 1;
  function aplicar() {
    z = Math.min(ZOOM_MAX, Math.max(1, z));
    tx = Math.min(0, Math.max(W() * (1 - z), tx));
    ty = Math.min(0, Math.max(H() * (1 - z), ty));
    camada.style.transform = `translate(${tx}px, ${ty}px) scale(${z})`;
    el.style.setProperty('--z', String(z));
    el.classList.toggle('mp-zoom', z > 1.001);
  }
  /** Zoom mantendo fixo o ponto (cx, cy) do container. */
  function zoomEm(novo: number, cx: number, cy: number) {
    const z1 = Math.min(ZOOM_MAX, Math.max(1, novo));
    tx = cx - ((cx - tx) * z1) / z;
    ty = cy - ((cy - ty) * z1) / z;
    z = z1;
    aplicar();
  }

  const pin = (m: Marca) =>
    `<span class="mp-pin mp-pin-${m.tipo}" style="left:${m.p.x * 100}%;top:${m.p.y * 100}%">${
      m.rotulo ? `<span class="mp-pin-rot">${esc(m.rotulo)}</span>` : ''
    }</span>`;
  function desenharPalpite() {
    marcas.innerHTML = (opts.fixas ?? []).map(pin).join('') + (palpite ? pin({ p: palpite, tipo: 'palpite' }) : '');
    linhas.innerHTML = '';
  }

  const marcar = (clientX: number, clientY: number) => {
    if (travado || !opts.onPalpite) return;
    palpite = cliqueParaNorm(clientX, clientY, camada.getBoundingClientRect());
    desenharPalpite();
    opts.onPalpite(palpite);
    // Só o clique/toque envia direto: pelas setas do teclado o marcador anda aos poucos e o Enter confirma.
    if (opts.umClique && umCliqueLigado()) opts.onConfirmar?.();
  };
  // A chave "enviar no clique" fica logo abaixo do mapa (uma só, mesmo se o mapa for montado de novo).
  if (opts.umClique && opts.onPalpite && opts.onConfirmar && !el.nextElementSibling?.matches('[data-um-clique]')) {
    el.insertAdjacentHTML('afterend', chaveUmCliqueHtml());
    el.nextElementSibling!.querySelector('input')!.addEventListener('change', (e) => guardarUmClique((e.target as HTMLInputElement).checked));
  }

  // ---- ponteiros: toque/clique marca; arrasto move; dois dedos = pinça
  const ptrs = new Map<number, { x: number; y: number }>();
  let inicio: { x: number; y: number; tx: number; ty: number } | null = null;
  let moveu = false;
  let pinca: { d: number; z: number } | null = null;

  const local = (x: number, y: number) => {
    const r = el.getBoundingClientRect();
    return { x: x - r.left, y: y - r.top };
  };

  function down(e: PointerEvent) {
    if ((e.target as HTMLElement).closest('[data-ctrl]')) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* ponteiro já sumiu */
    }
    if (ptrs.size === 1) {
      inicio = { x: e.clientX, y: e.clientY, tx, ty };
      moveu = false;
      pinca = null;
    } else if (ptrs.size === 2) {
      const [a, b] = [...ptrs.values()];
      pinca = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, z };
      moveu = true;
    }
  }
  function move(e: PointerEvent) {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinca && ptrs.size >= 2) {
      e.preventDefault();
      const [a, b] = [...ptrs.values()];
      const c = local((a.x + b.x) / 2, (a.y + b.y) / 2);
      zoomEm((pinca.z * Math.hypot(a.x - b.x, a.y - b.y)) / pinca.d, c.x, c.y);
      return;
    }
    if (!inicio) return;
    const dx = e.clientX - inicio.x;
    const dy = e.clientY - inicio.y;
    if (!moveu && Math.hypot(dx, dy) > ARRASTO_PX) moveu = true;
    if (moveu && z > 1) {
      e.preventDefault();
      tx = inicio.tx + dx;
      ty = inicio.ty + dy;
      aplicar();
    }
  }
  function up(e: PointerEvent) {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.delete(e.pointerId);
    if (ptrs.size === 0) {
      if (inicio && !moveu && !pinca) marcar(e.clientX, e.clientY);
      inicio = null;
      pinca = null;
    } else if (ptrs.size === 1) {
      // Soltou um dos dedos da pinça: o que ficou passa a arrastar (sem marcar ao soltar).
      const [p] = [...ptrs.values()];
      inicio = { x: p.x, y: p.y, tx, ty };
      pinca = null;
    }
  }
  function cancel(e: PointerEvent) {
    ptrs.delete(e.pointerId);
    if (!ptrs.size) {
      inicio = null;
      pinca = null;
    }
  }
  function wheel(e: WheelEvent) {
    e.preventDefault();
    const c = local(e.clientX, e.clientY);
    zoomEm(z * (e.deltaY < 0 ? 1.25 : 0.8), c.x, c.y);
  }
  function key(e: KeyboardEvent) {
    if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      zoomEm(z * 1.5, W() / 2, H() / 2);
      return;
    }
    if (e.key === '-' || e.key === '_') {
      e.preventDefault();
      zoomEm(z / 1.5, W() / 2, H() / 2);
      return;
    }
    if (travado) return;
    const passo = e.shiftKey ? 0.05 : 0.01;
    const mov: Record<string, [number, number]> = { ArrowLeft: [-passo, 0], ArrowRight: [passo, 0], ArrowUp: [0, -passo], ArrowDown: [0, passo] };
    if (mov[e.key] && opts.onPalpite) {
      e.preventDefault();
      const p = palpite ?? { x: 0.5, y: 0.5 };
      const clamp = (n: number) => Math.min(1, Math.max(0, n));
      palpite = { x: clamp(p.x + mov[e.key][0]), y: clamp(p.y + mov[e.key][1]) };
      desenharPalpite();
      opts.onPalpite(palpite);
    } else if ((e.key === 'Enter' || e.key === ' ') && palpite) {
      e.preventDefault();
      opts.onConfirmar?.();
    }
  }
  const ctrl = (e: Event) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-z]');
    if (!b) return;
    zoomEm(b.dataset.z === '+' ? z * 1.6 : z / 1.6, W() / 2, H() / 2);
  };
  const onResize = () => aplicar();

  el.addEventListener('pointerdown', down);
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', cancel);
  el.addEventListener('wheel', wheel, { passive: false });
  el.addEventListener('keydown', key);
  el.querySelector('[data-ctrl]')!.addEventListener('click', ctrl);
  window.addEventListener('resize', onResize);
  aplicar();
  if (opts.fixas?.length) desenharPalpite();

  return {
    setPalpite(p) {
      palpite = p;
      desenharPalpite();
    },
    revelar(certo, ps) {
      travado = true;
      el.classList.add('mp-travado');
      z = 1;
      tx = ty = 0;
      aplicar();
      linhas.innerHTML = ps
        .map((m) => `<line class="mp-l-${m.tipo}" x1="${m.p.x}" y1="${m.p.y}" x2="${certo.x}" y2="${certo.y}" />`)
        .join('');
      marcas.innerHTML = ps.map(pin).join('') + pin({ p: certo, tipo: 'certo' });
    },
    travar(sim) {
      travado = sim;
      el.classList.toggle('mp-travado', sim);
    },
    resetZoom() {
      z = 1;
      tx = ty = 0;
      aplicar();
    },
    destroy() {
      window.removeEventListener('resize', onResize);
    },
  };
}
