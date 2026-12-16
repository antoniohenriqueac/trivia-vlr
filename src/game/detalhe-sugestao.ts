/**
 * Sugestão (beta) do lugar de um detalhe no minimapa, para a ferramenta #/admin/detalhes.
 *
 * Padrão medido nas marcações já feitas: a posição horizontal do ponto na foto dá o ângulo em
 * relação ao eixo da câmera (campo de visão de ~107°, igual em todas as fotos), e a altura do
 * ponto dá a distância (mais embaixo na foto = mais perto). O eixo da câmera sai das marcações
 * que a foto já tem; sem nenhuma, vale a direção câmera → callout. É só uma sugestão: quem
 * confirma é o dono.
 */
export interface Pt {
  x: number;
  y: number;
}
export interface MarcaRef extends Pt {
  fx: number;
  fy: number;
}
export interface SugestaoLugar {
  p: Pt;
  /** De onde saiu o eixo da câmera. */
  base: 'marcas' | 'callout';
}

/** 2·tan(FOV/2), ajustado nas marcações (FOV ≈ 107°). */
const K = 2.7;
/** Altura do horizonte na foto (0 = topo). */
const HORIZONTE = 0.2;
const LADO = 1024;
const MIN_REF = 12;
const MAX_DIST = 400;

const desvio = (fx: number) => Math.atan((fx - 0.5) * K);
const altura = (fy: number) => Math.max(fy - HORIZONTE, 0.03);
const mediana = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * `chao(x, y)` (em px do minimapa de 1024) diz se o ponto é área jogável; com ele, a sugestão
 * não passa da primeira parede naquela direção.
 */
export function sugerirLugar(o: { camera: Pt | null; callout: Pt | null; marcas: MarcaRef[]; mira: Pt; chao?: (x: number, y: number) => boolean }): SugestaoLugar | null {
  const cam = o.camera;
  if (!cam) return null;
  const refs = o.marcas
    .map((m) => ({ m, dx: (m.x - cam.x) * LADO, dy: (m.y - cam.y) * LADO }))
    .map((r) => ({ ...r, d: Math.hypot(r.dx, r.dy) }))
    .filter((r) => r.d >= MIN_REF);
  let eixo: number;
  let escala: number;
  let base: SugestaoLugar['base'];
  if (refs.length) {
    const hs = refs.map((r) => Math.atan2(r.dy, r.dx) - desvio(r.m.fx));
    eixo = Math.atan2(
      hs.reduce((t, h) => t + Math.sin(h), 0),
      hs.reduce((t, h) => t + Math.cos(h), 0),
    );
    escala = mediana(refs.map((r) => r.d * Math.cos(desvio(r.m.fx)) * altura(r.m.fy)));
    base = 'marcas';
  } else {
    if (!o.callout) return null;
    const dx = (o.callout.x - cam.x) * LADO;
    const dy = (o.callout.y - cam.y) * LADO;
    const d = Math.hypot(dx, dy);
    if (d < 15) return null;
    eixo = Math.atan2(dy, dx);
    // O callout é o que a foto mostra: vale como um ponto no centro dela.
    escala = d * altura(0.5);
    base = 'callout';
  }
  const dev = desvio(o.mira.x);
  const dir = eixo + dev;
  let dist = Math.min(escala / altura(o.mira.y) / Math.cos(dev), MAX_DIST);
  if (o.chao) dist = Math.min(dist, ateParede(cam, dir, o.chao));
  const lim = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 1e4) / 1e4;
  return { p: { x: lim(cam.x + (dist * Math.cos(dir)) / LADO), y: lim(cam.y + (dist * Math.sin(dir)) / LADO) }, base };
}

/**
 * Distância (px) da câmera até a primeira parede na direção `dir` (3 px seguidos fora da área jogável).
 * A câmera pode estar FORA da área jogável (foto tirada de cima de um muro, de fora do mapa): a parede só
 * conta depois de o raio entrar no chão. Antes disso a conta parava a 2 px da câmera e o detalhe era salvo
 * em cima dela. Se o raio nunca entra no chão, não há limite.
 */
function ateParede(cam: Pt, dir: number, chao: (x: number, y: number) => boolean): number {
  let fora = 0;
  let entrou = false;
  for (let t = 4; t < MAX_DIST + 50; t++) {
    const x = Math.floor(cam.x * LADO + t * Math.cos(dir));
    const y = Math.floor(cam.y * LADO + t * Math.sin(dir));
    if (x < 0 || y < 0 || x >= LADO || y >= LADO) return entrou ? t : MAX_DIST + 50;
    if (chao(x, y)) {
      entrou = true;
      fora = 0;
    } else if (entrou && ++fora >= 3) return t - 2;
  }
  return MAX_DIST + 50;
}
