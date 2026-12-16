import { avatarHtml, emblemaHtml, getRankedDestaques, hrefPerfil, nomeLiga, rankedOpen, type RankedDestaques } from '../online/ranked';
import { formatPoints } from '../game/scoring';
import { FUNDADOR_ATE, PRIMEIRA_LIGA_COM_SELO, TEMPORADA_ATUAL, diaMesBR, faltaTemporada } from '../game/temporada';
import { getAccount } from '../online/api';
import { esc } from './html';

/**
 * Cartaz "Rankeds em breve": anúncio no início e no ranking. Quando o ranked abre no servidor
 * (`ativarCartazRanked`), o mesmo cartaz vira o convite para jogar.
 * As ligas são chips com o emblema de cada uma.
 */
export const LIGAS = ['Ferro', 'Bronze', 'Prata', 'Ouro', 'Platina', 'Diamante', 'Ascendente', 'Imortal', 'Radiante'] as const;

const slug = (s: string) => s.toLowerCase();

/** Recado de zoeira no cartaz, só para a conta com este apelido (em minúsculas). */
const RECADOS: Record<string, string> = { tck: '🍓 Essa é a sua chance de pegar Radiante, TCKU!' };
const recadoHtml = () => {
  const r = RECADOS[getAccount()?.nickname.trim().toLowerCase() ?? ''];
  return r ? `<p class="ranked-recado">${esc(r)}</p>` : '';
};

export function rankedTeaserHtml(): string {
  return `<aside class="ranked-teaser" aria-label="Modo competitivo">${recadoHtml()}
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
  el.querySelector('.ranked-selo')!.textContent = 'Competitivo';
  el.querySelector('.ranked-titulo')!.textContent = 'Suba de liga no competitivo';
    el.insertAdjacentHTML('beforeend', '<p class="ranked-cta"><a class="btn primary big" href="#/ranked">Jogar competitivo</a></p>');
  const d = await getRankedDestaques();
  if (!d.ok || !el.isConnected) return;
  el.insertAdjacentHTML('beforeend', destaquesHtml(d.data));
}

/**
 * Destaques do competitivo no cartaz do início: a temporada, o top da semana, quem subiu de liga e
 * os "1º a chegar". Sem nada ainda, os convites (selo Fundador e o 1º de cada liga).
 */
export function destaquesHtml(d: RankedDestaques, agora = Date.now()): string {
  const jog = (nick: string, avatar: string | null) => `<a class="rd-jog" href="${hrefPerfil(nick)}">${avatarHtml(avatar, nick)}<span>${esc(nick)}</span></a>`;
  const blocos: string[] = [];
  if (d.top.length)
    blocos.push(`<div class="rd-bloco"><p class="rd-tit">🔥 Top da semana</p><ol class="rd-lista">${d.top
      .map((t, i) => `<li><b class="rd-pos">${i + 1}º</b>${jog(t.nickname, t.avatar)}${emblemaHtml(t.league, '', t.division)}<span class="rd-pts">${formatPoints(t.points)} pts</span></li>`)
      .join('')}</ol></div>`);
  if (d.promoted.rows.length)
    blocos.push(`<div class="rd-bloco"><p class="rd-tit">⬆️ Subiram de liga</p><ul class="rd-lista">${d.promoted.rows
      .map((p) => `<li>${jog(p.nickname, p.avatar)}<span class="rd-sobe">→ ${emblemaHtml(p.para, '', p.division)}${esc(nomeLiga(p.para, p.division))}</span></li>`)
      .join('')}</ul></div>`);
  if (d.firsts.length)
    blocos.push(`<div class="rd-bloco"><p class="rd-tit">🥇 Primeiros a chegar</p><ul class="rd-lista">${d.firsts
      .map((f) => `<li>${emblemaHtml(f.league)}<span class="rd-1o">1º ${esc(nomeLiga(f.league))}</span>${jog(f.nickname, f.avatar)}</li>`)
      .join('')}</ul></div>`);
  const convites: string[] = [];
  if (agora < d.founderUntil) convites.push(`🛡️ Termine a MD3 até ${diaMesBR(FUNDADOR_ATE)} e ganhe o selo <b>Fundador</b> no perfil.`);
  const livre = [PRIMEIRA_LIGA_COM_SELO, 5, 6, 7, 8].find((l) => !d.firsts.some((f) => f.league === l));
  if (livre !== undefined) convites.push(`🥇 O primeiro a chegar ao <b>${esc(nomeLiga(livre))}</b> ganha selo permanente.`);
  const temporada = d.season.ended
    ? `Temporada ${d.season.number} encerrada`
    : `Temporada ${TEMPORADA_ATUAL} · termina em ${diaMesBR(d.season.endsAt)} (faltam ${faltaTemporada(agora)}) · o elo final fica no perfil`;
  return `<div class="rd">
      <p class="rd-temporada">${temporada}</p>
      ${blocos.length ? `<div class="rd-blocos">${blocos.join('')}</div>` : ''}
      ${convites.length ? `<ul class="rd-convites">${convites.map((c) => `<li>${c}</li>`).join('')}</ul>` : ''}
    </div>`;
}
