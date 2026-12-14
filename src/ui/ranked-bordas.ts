import { codigoPessoa, lerPessoa, pessoaDoNick } from '../game/avatar';
import { codigoPixel, lerPixel } from '../game/avatar-pixel';
import { BORDAS_DE_LIGA, SEM_SKIN, degrauDe } from '../game/skins';
import { LIGAS, avatarHtml, classeLiga, type RankedMe } from '../online/ranked';
import { esc } from './html';

/**
 * A vitrine das bordas no competitivo: o avatar do jogador com a borda de cada divisão, para ele ver o que
 * ganha ao subir. A borda em si é uma skin (aba ✨ Skins do editor do avatar); aqui é só a vitrine.
 */

/**
 * O avatar do jogador usando a borda `i`: o avatar pixel ou a foto dele, quando usa um desses; senão, o boneco
 * desenhado (sem as outras skins, para a borda aparecer limpa).
 */
function comBorda(m: RankedMe, nick: string, i: number, cls: string): string {
  const px = lerPixel(m.avatar);
  if (px) return avatarHtml(codigoPixel({ ...px, borda: i }), nick, cls);
  const foto = /^https:\/\/[^#]+/.exec(m.avatar ?? '')?.[0];
  if (foto) return avatarHtml(`${foto}#borda=${i}`, nick, cls);
  const pessoa = lerPessoa(m.avatar) ?? pessoaDoNick(nick);
  return avatarHtml(codigoPessoa(pessoa, { ...SEM_SKIN, borda: i }), nick, cls);
}

export type EstadoBorda = 'tem' | 'atual' | 'proxima' | 'falta';
/** O estado de cada borda para quem está no degrau `meu` (-1 = sem liga). */
export const estadoBorda = (degrau: number, meu: number): EstadoBorda => (degrau === meu ? 'atual' : degrau < meu ? 'tem' : degrau === meu + 1 ? 'proxima' : 'falta');

const ROTULO: Record<EstadoBorda, string> = { tem: '✓ liberada', atual: 'você está aqui', proxima: 'próxima', falta: '' };

/** Chamada no painel do jogador: a próxima borda, com o atalho para a aba das bordas. */
export function proximaBordaHtml(m: RankedMe, nick: string): string {
  const meu = degrauDe(m.league, m.division);
  const prox = BORDAS_DE_LIGA.find((b) => b.degrau === meu + 1);
  const mostra = prox ?? BORDAS_DE_LIGA[BORDAS_DE_LIGA.length - 1];
  const texto = !prox
    ? '<b>Borda máxima liberada</b><small>ver todas as bordas</small>'
    : m.league === null
      ? `<b>Sua liga libera uma borda</b><small>a primeira é a ${esc(prox.nome)} · ver todas</small>`
      : `<span>Próxima borda</span><b>${esc(prox.nome)}</b><small>ver todas as bordas</small>`;
  return `<button type="button" class="rk-prox-borda" data-rk-tab="bordas"><span class="rk-prox-borda-av">${comBorda(m, nick, mostra.i, 'rk-prox-av')}</span><span class="rk-prox-borda-txt">${texto}</span></button>`;
}

/** A aba "Bordas": todas as ligas, cada uma com as suas divisões. */
export function bordasHtml(m: RankedMe, nick: string): string {
  const meu = degrauDe(m.league, m.division);
  const ligas = LIGAS.map((nome, liga) => {
    const itens = BORDAS_DE_LIGA.filter((b) => Math.min(8, Math.floor(b.degrau / 3)) === liga);
    return `<li class="rkb-liga ${classeLiga(liga)}${itens.some((b) => b.degrau === meu) ? ' rkb-liga-atual' : ''}">
        <h3>${esc(nome)}</h3>
        <div class="rkb-divs">${itens
          .map((b) => {
            const e = estadoBorda(b.degrau, meu);
            return `<figure class="rkb-div rkb-${e}">${comBorda(m, nick, b.i, 'rkb-av')}<figcaption>${esc(b.nome)}${ROTULO[e] ? `<small>${ROTULO[e]}</small>` : ''}</figcaption></figure>`;
          })
          .join('')}</div>
      </li>`;
  }).join('');
  return `<div class="rkb">
      <p class="rkb-intro"><b>Cada divisão que você alcança libera uma borda para o seu avatar.</b> Ela aparece no chat, nos rankings, no perfil e nas partidas, e continua sua mesmo se você cair depois. Para vestir: <a href="#/conta">Conta</a> → editar avatar → ✨ Skins.</p>
      <ol class="rkb-ligas">${ligas}</ol>
    </div>`;
}
