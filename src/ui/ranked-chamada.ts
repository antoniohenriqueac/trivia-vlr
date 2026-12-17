import { ligaDoDegrau, proximoDegrau } from '../game/elo';
import { formatPoints } from '../game/scoring';
import { degrauDe } from '../game/skins';
import { FUNDADOR_ATE, diaMesBR } from '../game/temporada';
import { LIGAS, classeLiga, emblemaHtml, nomeLiga, slugLiga, type RankedMe } from '../online/ranked';
import { pipsColocacaoHtml } from './ranked-fx';
import { esc } from './html';

/**
 * Chamada no topo do Competitivo (acima das abas), para dar vontade de jogar:
 * - na colocação, "Ganhe o seu elo em 3 partidas", com as partidas que faltam e o selo Fundador;
 * - com elo, a escada de Ferro a Radiante com "você está aqui" e quanto falta para subir.
 * O botão não é uma segunda fila: quem liga é o `ranked.ts`, que aperta o "Jogar competitivo" do painel.
 */

const ordinal = (n: number) => `${n}ª`;

/**
 * A escada das ligas: as de baixo já passadas, a atual em destaque, as de cima ainda fechadas. Sem liga: todas iguais.
 * Cada degrau leva ao ranking daquela liga (#/ranked/ligas/<liga>).
 */
function escadaHtml(liga: number | null, divisao: number | null | undefined): string {
  return `<ol class="rkch-escada" aria-label="Ligas, de Ferro a Radiante">${LIGAS.map((nome, i) => {
    const estado = liga === null ? 'livre' : i < liga ? 'passou' : i === liga ? 'atual' : 'acima';
    const rotulo = estado === 'atual' ? `<b>${esc(nomeLiga(i, divisao))}</b><small>você está aqui</small>` : `<span>${esc(nome)}</span>`;
    return `<li class="rkch-degrau rkch-${estado} ${classeLiga(i)}"${estado === 'atual' ? ' aria-current="step"' : ''}><a class="rkch-ir" href="#/ranked/ligas/${slugLiga(i)}" title="Ranking de ${esc(nome)}">${emblemaHtml(i, '', estado === 'atual' ? divisao : 1)}${rotulo}</a></li>`;
  }).join('')}</ol>`;
}

const botaoHtml = (texto: string, buscando: boolean) =>
  buscando
    ? '<p class="rkch-buscando" role="status"><span class="rk-spin" aria-hidden="true"></span> Procurando adversário…</p>'
    : `<button type="button" class="btn primary big rkch-jogar" data-rk-chamar>${esc(texto)}</button>`;

export function chamadaHtml(m: RankedMe, o: { buscando: boolean; agora: number }): string {
  if (m.league === null) {
    const { played, total } = m.placement;
    const falta = total - played;
    const titulo = played === 0 ? `Ganhe o seu elo em ${total} partidas` : falta === 1 ? 'Falta 1 partida para o seu elo' : `Faltam ${falta} partidas para o seu elo`;
    const fundador =
      o.agora < FUNDADOR_ATE
        ? `<p class="rkch-fundador">🏅 Termine a colocação até <b>${diaMesBR(FUNDADOR_ATE)}</b> e ganhe o selo <b>Fundador</b> para sempre.</p>`
        : '';
    return `<section class="rkch rkch-colocacao" aria-label="Partidas de colocação">
        <div class="rkch-topo">
          <div class="rkch-txt">
            <p class="rkch-selo">Colocação</p>
            <h2 class="rkch-titulo">${esc(titulo)}</h2>
            <p class="rkch-sub">Duelo de Mapas valendo liga. As primeiras partidas valem mais e decidem onde você começa.</p>
            ${pipsColocacaoHtml(m)}
          </div>
          ${botaoHtml(`Jogar a ${ordinal(played + 1)} partida`, o.buscando)}
        </div>
        <p class="rkch-pergunta">Onde você vai cair?</p>
        ${escadaHtml(null, null)}
        ${fundador}
      </section>`;
  }
  const degrau = degrauDe(m.league, m.division);
  const prox = m.rating ? proximoDegrau(degrau, m.rating.value) : null;
  const alvo = prox ? ligaDoDegrau(prox.degrau) : null;
  const falta = prox && alvo ? `Faltam <b>${formatPoints(prox.falta)}</b> de rating para o <b>${esc(nomeLiga(alvo.league, alvo.division))}</b>` : m.rating ? 'Você está no topo da escada.' : '';
  return `<section class="rkch rkch-elo ${classeLiga(m.league)}" aria-label="Sua escada no competitivo">
      <div class="rkch-topo">
        <div class="rkch-txt">
          <p class="rkch-selo">Temporada</p>
          <h2 class="rkch-titulo">Suba de ${esc(nomeLiga(m.league, m.division))} ao Radiante</h2>
          ${falta ? `<p class="rkch-sub">${falta}. Cada vitória vale rating; a liga muda na hora.</p>` : ''}
        </div>
        ${botaoHtml('Buscar partida', o.buscando)}
      </div>
      ${escadaHtml(m.league, m.division)}
    </section>`;
}
