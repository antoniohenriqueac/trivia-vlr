import { formatPoints } from '../game/scoring';
import { getAccount, onlineEnabled } from '../online/api';
import { LIGAS, avatarHtml, classeLiga, emblemaHtml, hrefPerfil, fmtAteVirada, getLeagueBoard, ligaGuardada, nomeLiga, slugLiga, type LeagueBoard } from '../online/ranked';
import { rankingTipoHtml } from './ranking';
import { esc } from './html';

/**
 * Ranking de cada liga (#/ranked/ligas/<liga>): a liga inteira na semana, todos os grupos juntos.
 * Só leitura: funciona sem conta e sem Discord. Sem liga na rota, abre a do jogador (ou a mais alta com gente).
 */
export function mountRankedLigas(main: HTMLElement, slug?: string): () => void {
  let alive = true;
  let relogio: number | undefined;
  const pedida = slug ? LIGAS.findIndex((_, i) => slugLiga(i) === slug) : -1;

  const casca = (corpo: string) => `<section class="card ranked rk-ligas-pg">
      <p class="eyebrow">Ranking do competitivo</p>
      <h1>🏆 Ranking</h1>
      <p class="lead rk-lead">Quem está em cada elo do Competitivo (Duelo de Mapas valendo liga).</p>
      ${rankingTipoHtml('competitivo')}
      ${corpo}
      <div class="hero-actions"><a class="btn primary" href="#/ranked">Jogar competitivo</a></div>
    </section>`;

  if (!onlineEnabled()) {
    main.innerHTML = casca('<p class="lead">O ranking não está ativo nesta versão do site.</p>');
    return () => {};
  }

  /** A escada das ligas numa linha só (de Ferro a Radiante): emblema, nome e quantos jogadores. */
  function chips(b: LeagueBoard) {
    return `<nav class="rk-escada" aria-label="Ligas">${LIGAS.map(
      (l, i) =>
        `<a class="rk-degrau ${classeLiga(i)}${i === b.league ? ' liga-atual' : ''}${b.counts[i] ? '' : ' rk-degrau-vazio'}" href="#/ranked/ligas/${slugLiga(i)}"${i === b.league ? ' aria-current="page"' : ''} aria-label="${l}: ${b.counts[i]} ${b.counts[i] === 1 ? 'jogador' : 'jogadores'}">${emblemaHtml(i)}<span class="rk-degrau-nome">${l}</span><b>${formatPoints(b.counts[i])}</b></a>`,
    ).join('')}</nav>`;
  }

  /** Quantos em cada divisão da liga, da mais alta para a mais baixa (Ouro III · Ouro II · Ouro I). */
  function divisoes(b: LeagueBoard) {
    if (!b.divCounts || b.divCounts.length < 2) return '';
    return `<p class="rk-divs">${b.divCounts
      .map((n, d) => ({ n, d: d + 1 }))
      .reverse()
      .map(({ n, d }) => `<span>${emblemaHtml(b.league, '', d)}${esc(nomeLiga(b.league, d))} <b>${formatPoints(n)}</b></span>`)
      .join('')}</p>`;
  }

  function draw(b: LeagueBoard) {
    const eu = getAccount()?.nickname;
    const linhas = b.rows
      .map(
        (r) => `<tr class="${r.nickname === eu ? 'rk-eu' : ''}">
          <td class="rk-pos">${r.rank}º</td>
          <td class="rk-nick"><a class="rk-jog" href="${hrefPerfil(r.nickname)}">${avatarHtml(r.avatar, r.nickname)}<span>${esc(r.nickname)}</span></a>${r.nickname === eu ? ' <span class="you">você</span>' : ''}</td>
          <td class="rk-liga-col"><span class="rk-nivel">${emblemaHtml(b.league, '', r.division ?? 1)}<span>${esc(nomeLiga(b.league, r.division ?? 1))}</span></span></td>
          <td class="rk-num">${r.wins}/${r.games}</td>
          <td class="rk-num"><b>${formatPoints(r.points)}</b></td></tr>`,
      )
      .join('');
    const tabela = b.rows.length
      ? `<div class="rk-tabela-wrap"><table class="rk-tabela"><thead><tr><th>#</th><th>Jogador</th><th title="Divisão de cada um">Nível</th><th class="rk-num" title="Vitórias / partidas na semana">V/P</th><th class="rk-num">Pontos</th></tr></thead>
          <tbody>${linhas}</tbody></table></div>
        ${b.total > b.rows.length ? `<p class="fine">Mostrando os ${b.rows.length} primeiros de ${formatPoints(b.total)}.</p>` : ''}`
      : `<p class="muted rk-vazia">Ninguém no ${esc(nomeLiga(b.league))} ainda. ${b.league === 8 ? 'Quem vai ser o primeiro Radiante?' : ''}</p>`;
    main.innerHTML = casca(`${chips(b)}
      <div class="rk-liga rk-liga-com ${classeLiga(b.league)}">
        ${emblemaHtml(b.league, 'rk-emblema')}
        <div><p class="rk-liga-rot">Liga</p>
        <p class="rk-liga-nome">${esc(nomeLiga(b.league))}</p>
        <p class="muted"><b>${formatPoints(b.total)}</b> ${b.total === 1 ? 'jogador' : 'jogadores'} · pontos desta semana · vira em <b data-rk-virada>${fmtAteVirada(b.endsAt - Date.now())}</b></p>
        ${divisoes(b)}</div>
      </div>
      ${tabela}
      <p class="fine">Todos os grupos da liga juntos. Quem sobe ou cai é decidido dentro de cada grupo de até 20 (o seu está em <a href="#/ranked">Competitivo</a>).</p>`);
    // No celular a escada rola para o lado: deixa a liga escolhida à vista.
    const atual = main.querySelector<HTMLElement>('.rk-degrau.liga-atual');
    const escada = atual?.parentElement;
    if (atual && escada && escada.scrollWidth > escada.clientWidth) escada.scrollLeft = atual.offsetLeft - (escada.clientWidth - atual.offsetWidth) / 2;
    window.clearInterval(relogio);
    relogio = window.setInterval(() => {
      const el = main.querySelector<HTMLElement>('[data-rk-virada]');
      if (el) el.textContent = fmtAteVirada(b.endsAt - Date.now());
    }, 30_000);
  }

  async function load(league: number, inicial: boolean) {
    main.innerHTML = casca('<p class="muted">Carregando…</p>');
    const r = await getLeagueBoard(league);
    if (!alive) return;
    if (!r.ok) {
      main.innerHTML = casca(`<p class="muted">${esc(r.status === 0 ? 'Sem conexão com o servidor agora.' : r.error)}</p>
        <button class="btn" data-act="rk-retry">Tentar de novo</button>`);
      main.querySelector('[data-act="rk-retry"]')!.addEventListener('click', () => void load(league, inicial));
      return;
    }
    // Sem liga na rota e sem liga própria: abre a mais alta que tem gente.
    if (inicial && r.data.total === 0) {
      const alta = r.data.counts.reduce((acc, n, i) => (n > 0 ? i : acc), -1);
      if (alta >= 0 && alta !== league) return void load(alta, false);
    }
    draw(r.data);
  }

  const minha = ligaGuardada();
  if (pedida >= 0) void load(pedida, false);
  else if (typeof minha === 'number') void load(minha, false);
  else void load(LIGAS.length - 1, true);

  return () => {
    alive = false;
    window.clearInterval(relogio);
  };
}
