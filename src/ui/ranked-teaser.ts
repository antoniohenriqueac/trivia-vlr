import { emblemaHtml, rankedOpen } from '../online/ranked';

/**
 * Cartaz "Rankeds em breve": anúncio no início e no ranking. Quando o ranked abre no servidor
 * (`ativarCartazRanked`), o mesmo cartaz vira o convite para jogar.
 * As ligas são chips com o emblema de cada uma.
 */
export const LIGAS = ['Ferro', 'Bronze', 'Prata', 'Ouro', 'Platina', 'Diamante', 'Ascendente', 'Imortal', 'Radiante'] as const;

const slug = (s: string) => s.toLowerCase();

export function rankedTeaserHtml(): string {
  return `<aside class="ranked-teaser" aria-label="Novidade: modo competitivo em breve">
      <p class="ranked-selo">Em breve</p>
      <p class="ranked-titulo">Competitivo em breve!</p>
      <p class="ranked-frase">Duelo de Mapas valendo liga: de Ferro ao Radiante.</p>
      <ul class="ranked-ligas" aria-label="Ligas">${LIGAS.map((l, i) => `<li class="liga-${slug(l)}">${emblemaHtml(i)}${l}</li>`).join('')}</ul>
    </aside>`;
}

/** Cartaz do início: "em breve" vira o convite quando o ranked abre neste servidor. */
export async function ativarCartazRanked(root: ParentNode) {
  const el = root.querySelector<HTMLElement>('.ranked-teaser');
  if (!el || !(await rankedOpen()) || !el.isConnected) return;
  el.querySelector('.ranked-selo')!.textContent = 'Novo';
  el.querySelector('.ranked-titulo')!.textContent = 'O competitivo chegou!!';
    el.insertAdjacentHTML('beforeend', '<p class="ranked-cta"><a class="btn primary big" href="#/ranked">Jogar competitivo</a></p>');
}
