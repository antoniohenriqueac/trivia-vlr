import { DEGRAU_TOPO, ESCALA_ELO, K_COLOCACAO, K_NORMAL, MARGEM_QUEDA, PARTIDAS_COLOCACAO, PISOS, RATING_INICIAL, deltaRating, ligaDoDegrau, proximoDegrau } from '../game/elo';
import { formatPoints } from '../game/scoring';
import { degrauDe } from '../game/skins';
import { LIGAS, classeLiga, emblemaHtml, nomeLiga } from '../online/ranked';
import { esc } from './html';

/**
 * O rating e as faixas de elo, do lado do site: a barra "faltam N para o Ouro II" e a explicação
 * de como a conta é feita (com a tabela das faixas).
 */

const sinal = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');

/** A faixa de rating de um degrau: "1.090 a 1.119", "até 849" (Ferro I) ou "1.630 ou mais" (Radiante). */
export function faixaDoDegrau(degrau: number): string {
  if (degrau >= DEGRAU_TOPO) return `${formatPoints(PISOS[DEGRAU_TOPO])} ou mais`;
  if (degrau <= 0) return `até ${formatPoints(PISOS[1] - 1)}`;
  return `${formatPoints(PISOS[degrau])} a ${formatPoints(PISOS[degrau + 1] - 1)}`;
}

/** A faixa de rating de uma liga inteira (da divisão I à III). */
export function faixaDaLiga(league: number): string {
  if (league >= LIGAS.length - 1) return faixaDoDegrau(DEGRAU_TOPO);
  const fim = formatPoints(PISOS[degrauDe(league, 3) + 1] - 1);
  return league <= 0 ? `até ${fim}` : `${formatPoints(PISOS[degrauDe(league, 1)])} a ${fim}`;
}

/** O rating em destaque com a barra até o degrau de cima. Sem liga (colocação), nada. */
export function ratingProgressoHtml(league: number | null, division: number | null | undefined, rating: number | null | undefined): string {
  if (league === null || rating == null) return '';
  const degrau = degrauDe(league, division);
  const prox = proximoDegrau(degrau, rating);
  const num = `<p class="rk-rt-num"><b>${formatPoints(rating)}</b><span>de rating</span></p>`;
  if (!prox) return `<div class="rk-rt">${num}<p class="rk-rt-falta">Você está no topo da escada.</p></div>`;
  const alvo = ligaDoDegrau(prox.degrau);
  const nome = esc(nomeLiga(alvo.league, alvo.division));
  // Abaixo do piso do próprio degrau: está segurando o elo dentro da margem de queda.
  const segurando = degrau > 0 && rating < PISOS[degrau];
  const pct = Math.round(prox.progresso * 100);
  return `<div class="rk-rt">${num}
      <div class="rk-rt-barra" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="Caminho até o ${nome}"><i style="width:${pct}%"></i></div>
      <p class="rk-rt-falta">Faltam <b>${formatPoints(prox.falta)}</b> para o ${nome} <small>(${formatPoints(prox.piso)})</small></p>
      ${segurando ? `<p class="rk-rt-risco">Abaixo de ${formatPoints(PISOS[degrau] - MARGEM_QUEDA)} você cai de divisão.</p>` : ''}
    </div>`;
}

/** A tabela das faixas: uma linha por liga, com o rating de cada divisão. */
export function faixasHtml(minhaLiga: number | null = null): string {
  const linhas = LIGAS.map((l, i) => {
    const topo = i === LIGAS.length - 1;
    const celulas = topo
      ? `<td class="rk-num" colspan="3">${faixaDoDegrau(DEGRAU_TOPO)}</td>`
      : [1, 2, 3].map((d) => `<td class="rk-num">${faixaDoDegrau(degrauDe(i, d))}</td>`).join('');
    return `<tr class="${classeLiga(i)}${i === minhaLiga ? ' rk-eu' : ''}"><th scope="row">${emblemaHtml(i)} ${esc(l)}</th>${celulas}</tr>`;
  }).join('');
  return `<div class="rk-tabela-wrap"><table class="rk-tabela rk-faixas"><caption class="sr-only">Rating de cada elo</caption>
      <thead><tr><th>Liga</th><th class="rk-num">I</th><th class="rk-num">II</th><th class="rk-num">III</th></tr></thead>
      <tbody>${linhas}</tbody></table></div>`;
}

/** "Como é feita a conta do rating": a fórmula em palavras, exemplos com o rating do jogador e as faixas. */
export function contaRatingHtml(rating: number | null = null, minhaLiga: number | null = null, aberto = false): string {
  const r = rating ?? RATING_INICIAL;
  // Partidas já fora da colocação.
  const ex = (dif: number) => `<b class="rk-dano-bom">${sinal(deltaRating(r, 99, r + dif, 1))}</b> se vencer, <b class="rk-dano-ruim">${sinal(deltaRating(r, 99, r + dif, 0))}</b> se perder`;
  return `<details class="rk-regras rk-conta-rating"${aberto ? ' open' : ''}><summary>Como é feita a conta do rating</summary>
      <ul>
        <li><b>Todo mundo começa em ${formatPoints(RATING_INICIAL)}.</b> O rating é a medida do seu nível e muda no fim de cada partida competitiva.</li>
        <li><b>A conta:</b> rating novo = rating atual + K × (resultado − chance de vitória). O resultado vale 1 na vitória, 0,5 no empate e 0 na derrota.
          A chance de vitória sai da diferença entre o seu rating e o do adversário: ratings iguais dão 50%; ${ESCALA_ELO} pontos a mais dão cerca de 91%.</li>
        <li><b>K</b> é o peso da partida: ${K_COLOCACAO} nas ${PARTIDAS_COLOCACAO} partidas de colocação e ${K_NORMAL} depois. Por isso uma partida nunca muda mais que ${K_NORMAL} pontos fora da colocação.</li>
        <li><b>Na prática${rating === null ? '' : `, com o seu rating de ${formatPoints(r)}`}:</b>
          contra alguém do mesmo rating, ${ex(0)};
          contra alguém 100 acima, ${ex(100)};
          contra alguém 100 abaixo, ${ex(-100)}.
          Vencer quem é mais forte vale mais; perder de quem é mais fraco custa mais.</li>
        <li><b>Mesmo adversário:</b> a partir da 4ª partida da semana contra a mesma pessoa, o rating da partida vale metade.</li>
        <li><b>O elo sai do rating:</b> cada divisão tem uma faixa (tabela abaixo). Você sobe na hora em que o rating chega à faixa de cima,
          e só cai se ficar ${MARGEM_QUEDA} pontos abaixo do começo da sua faixa.</li>
        <li><b>Os pontos da semana são outra coisa:</b> valem só para a disputa do grupo (a medalha da semana) e não mexem no elo.</li>
      </ul>
      ${faixasHtml(minhaLiga)}
    </details>`;
}
