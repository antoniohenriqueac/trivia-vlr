/**
 * Cartaz "Rankeds em breve": só anúncio (o modo ranked ainda não existe). Aparece no início e no ranking.
 * As ligas são chips coloridos em CSS — sem imagens da Riot.
 */
export const LIGAS = ['Ferro', 'Bronze', 'Prata', 'Ouro', 'Platina', 'Diamante', 'Ascendente', 'Imortal', 'Radiante'] as const;

const slug = (s: string) => s.toLowerCase();

export function rankedTeaserHtml(): string {
  return `<aside class="ranked-teaser" aria-label="Novidade: modo ranked em breve">
      <p class="ranked-selo">Em breve</p>
      <p class="ranked-titulo">Rankeds em breve!</p>
      <p class="ranked-frase">A chance é agora de sair do morango, <b>TCKU</b>! 🍓</p>
      <ul class="ranked-ligas" aria-label="Ligas">${LIGAS.map((l) => `<li class="liga-${slug(l)}">${l}</li>`).join('')}</ul>
    </aside>`;
}
