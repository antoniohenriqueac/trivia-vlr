import { formatPoints } from '../game/scoring';
import { getAccount, onlineEnabled } from '../online/api';
import { acceptFriend, addFriend, estadoAmizade, getFriends } from '../online/friends';
import { avatarHtml, classeLiga, emblemaHtml, fmtQuando, getRankedProfile, hrefPerfil, nomeLiga, type RankedOutcome, type RankedProfile } from '../online/ranked';
import { esc } from './html';

/**
 * Perfil público de um jogador no competitivo (#/perfil/<apelido>): foto, liga, números, a curva do
 * rating (de quem já o tem visível) e as últimas partidas. Só leitura; funciona sem conta.
 */

const LETRA: Record<RankedOutcome, string> = { win: 'V', loss: 'D', draw: 'E' };
const NOME: Record<RankedOutcome, string> = { win: 'Vitória', loss: 'Derrota', draw: 'Empate' };
const resHtml = (r: RankedOutcome) => `<i class="rk-res rk-res-${r}" title="${NOME[r]}">${LETRA[r]}</i>`;

/**
 * Gráfico de linha do rating (o primeiro ponto é o de partida; o último, o rating de agora).
 * Sem eixos: o menor e o maior valor aparecem escritos ao lado.
 */
export function graficoRating(series: number[]): string {
  if (series.length < 2) return '<p class="fine rk-grafico-vazio">O gráfico aparece depois da próxima partida.</p>';
  const min = Math.min(...series);
  const max = Math.max(...series);
  const W = 300;
  const H = 80;
  const M = 6;
  const x = (i: number) => M + (i * (W - 2 * M)) / (series.length - 1);
  const y = (v: number) => (max === min ? H / 2 : H - M - ((v - min) * (H - 2 * M)) / (max - min));
  const pontos = series.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`);
  const ult = series.length - 1;
  const sobe = series[ult] >= series[0];
  return `<figure class="rk-grafico ${sobe ? 'rk-grafico-sobe' : 'rk-grafico-cai'}">
      <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Rating nas últimas ${ult} partidas: de ${series[0]} para ${series[ult]}, entre ${min} e ${max}">
        <polygon class="rk-grafico-area" points="${x(0).toFixed(1)},${H} ${pontos.join(' ')} ${x(ult).toFixed(1)},${H}" />
        <polyline class="rk-grafico-linha" points="${pontos.join(' ')}" />
      </svg>
      <figcaption><span>últimas ${ult} partida${ult === 1 ? '' : 's'}</span><span>mín. ${formatPoints(min)} · máx. ${formatPoints(max)}</span></figcaption>
    </figure>`;
}

export function mountRankedPerfil(main: HTMLElement, nick: string): () => void {
  let alive = true;
  const casca = (corpo: string) => `<section class="card ranked rk-perfil-pg"><p class="eyebrow">Competitivo · Perfil</p>${corpo}
      <p class="rkp-voltar"><a class="btn" href="#/ranked">← Competitivo</a></p></section>`;

  if (!onlineEnabled()) {
    main.innerHTML = casca('<h1>Perfil</h1><p class="muted">Os perfis não estão ativos nesta versão do site.</p>');
    return () => {};
  }

  function draw(p: RankedProfile) {
    const r = p.record;
    const taxa = r.games ? Math.round((100 * r.wins) / r.games) : 0;
    const stat = (v: string, rot: string) => `<div class="stat"><b>${v}</b><span>${rot}</span></div>`;
    const liga =
      p.league === null
        ? r.games
          ? `Em colocação <small>${p.placement.played} de ${p.placement.total}</small>`
          : 'Ainda não jogou o competitivo'
        : `${esc(nomeLiga(p.league, p.division))}${p.rating ? ` <small title="Rating">${formatPoints(p.rating.value)}</small>` : ''}`;
    const partidas = p.matches.length
      ? `<ul class="rk-perfil-partidas">${p.matches
          .map((m) => `<li>${resHtml(m.outcome)}<span>contra <a href="${hrefPerfil(m.opponent)}">${esc(m.opponent)}</a></span><span class="muted">${esc(fmtQuando(m.at))}</span></li>`)
          .join('')}</ul>`
      : '<p class="muted">Nenhuma partida competitiva ainda.</p>';
    main.innerHTML = casca(`<div class="rk-perfil-topo ${p.league === null ? '' : classeLiga(p.league)}">
        <div class="rk-retrato">${avatarHtml(p.avatar, p.nickname, 'rk-retrato-foto')}${emblemaHtml(p.league, 'rk-retrato-brasao', p.division)}</div>
        <div><h1>${esc(p.nickname)}</h1><p class="rk-perfil-liga">${liga}</p>
          ${p.form.length ? `<p class="rk-forma" aria-label="Últimos resultados, do mais antigo para o mais novo">${p.form.map(resHtml).join('')}</p>` : ''}
          <p class="rk-perfil-amigo" data-perfil-amigo></p></div>
      </div>
      <div class="stat-grid rk-numeros">
        ${stat(formatPoints(r.games), 'Partidas')}
        ${stat(`${taxa}%`, 'Taxa de vitória')}
        ${stat(r.draws ? `${r.wins} / ${r.losses} / ${r.draws}` : `${r.wins} / ${r.losses}`, r.draws ? 'V / D / E' : 'V / D')}
        ${stat(String(p.streak.current), 'Sequência de vitórias')}
        ${stat(String(p.streak.best), 'Melhor sequência')}
        ${p.rating ? stat(formatPoints(p.rating.peak), 'Pico de rating') : ''}
      </div>
      ${p.rating ? `<div class="rk-rating"><div class="rk-rating-num"><b>${formatPoints(p.rating.value)}</b><span>Rating</span></div>${graficoRating(p.rating.series)}</div>` : ''}
      <h2 class="rk-perfil-h2">Últimas partidas</h2>
      ${partidas}`);
    void amizade(p.nickname);
  }

  /** Botão de amizade (só para quem está numa conta e olha o perfil de outra pessoa). */
  async function amizade(nick: string) {
    const eu = getAccount();
    const el = main.querySelector<HTMLElement>('[data-perfil-amigo]');
    if (!eu || !el || eu.nickname === nick) return;
    const r = await getFriends();
    if (!alive || !r.ok) return;
    const estado = estadoAmizade(r.data, nick);
    el.innerHTML =
      estado === 'amigo'
        ? '<span class="muted">✓ Vocês são amigos</span>'
        : estado === 'enviado'
          ? '<span class="muted">Pedido de amizade enviado</span>'
          : `<button type="button" class="btn small primary" data-amigo>${estado === 'recebido' ? 'Aceitar o pedido de amizade' : 'Adicionar amigo'}</button>`;
    el.querySelector<HTMLButtonElement>('[data-amigo]')?.addEventListener('click', async (e) => {
      const b = e.currentTarget as HTMLButtonElement;
      b.disabled = true;
      const x = estado === 'recebido' ? await acceptFriend(nick) : await addFriend(nick);
      if (!alive) return;
      if (x.ok) void amizade(nick);
      else {
        b.disabled = false;
        el.insertAdjacentHTML('beforeend', ` <span class="bad">${esc(x.status === 0 ? 'Sem conexão agora.' : x.error)}</span>`);
      }
    });
  }

  async function load() {
    main.innerHTML = casca('<h1>Perfil</h1><p class="muted">Carregando…</p>');
    const r = await getRankedProfile(nick);
    if (!alive) return;
    if (!r.ok) {
      main.innerHTML = casca(`<h1>Perfil</h1><p class="muted">${esc(r.status === 404 ? 'Não achamos nenhum jogador com esse apelido.' : r.status === 0 ? 'Sem conexão com o servidor agora.' : r.error)}</p>`);
      return;
    }
    draw(r.data);
  }

  void load();
  return () => {
    alive = false;
  };
}
