import { formatPoints } from '../game/scoring';
import { getAccount, onlineEnabled } from '../online/api';
import { LIGAS, avatarHtml, classeLiga, emblemaHtml, hrefPerfil, fmtAteVirada, getLeagueBoard, ligaGuardada, nomeLiga, slugLiga, type LeagueBoard } from '../online/ranked';
import { esc } from './html';
import { TEMPORADA_ATUAL, FIM_TEMPORADA, diaMesBR, faltaTemporada, temporadaEncerrada } from '../game/temporada';
import { degrauDe } from '../game/skins';
import { contaRatingHtml, faixaDaLiga, faixaDoDegrau } from './ranked-elo';

/** "Temporada 1 · termina em 01/03 (faltam 81 dias)". */
export function temporadaHtml(agora = Date.now()): string {
  return temporadaEncerrada(agora)
    ? `Temporada ${TEMPORADA_ATUAL} encerrada em ${diaMesBR(FIM_TEMPORADA)}: o elo final ficou gravado no perfil.`
    : `<b>Temporada ${TEMPORADA_ATUAL}</b> · termina em ${diaMesBR(FIM_TEMPORADA)} (faltam ${faltaTemporada(agora)}) · o elo final fica gravado no perfil`;
}

/**
 * Ranking de cada liga (#/ranked/ligas/<liga>): quem está em cada elo, do maior rating para o menor.
 * Só leitura: funciona sem conta e sem Discord. Sem liga na rota, abre a do jogador (ou a mais alta com gente).
 */
export function mountRankedLigas(main: HTMLElement, slug?: string): () => void {
  let alive = true;
  let relogio: number | undefined;
  const pedida = slug ? LIGAS.findIndex((_, i) => slugLiga(i) === slug) : -1;

  const casca = (corpo: string) => `<section class="card ranked rk-ligas-pg">
      <p class="rk-ligas-volta"><a class="btn small" href="#/ranked">← Competitivo</a></p>
      <p class="eyebrow">Competitivo</p>
      <h1>🏅 Ranking do competitivo</h1>
      <p class="lead rk-lead">Quem está em cada elo do Competitivo, por rating. O elo de cada um sai do rating dele.</p>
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

  /** Uma aba por divisão, da mais alta para a mais baixa (Ouro III · Ouro II · Ouro I), com quantos há em cada. */
  function abasDivisao(b: LeagueBoard) {
    if (!b.divCounts || b.divCounts.length < 2) return '';
    return `<div class="rk-divs" role="tablist" aria-label="Divisões do ${esc(LIGAS[b.league])}">${b.divCounts
      .map((n, d) => ({ n, d: d + 1 }))
      .reverse()
      .map(
        ({ n, d }) =>
          `<button type="button" role="tab" class="rk-div${d === b.division ? ' ativa' : ''}${n ? '' : ' rk-div-vazia'}" data-rk-div="${d}" aria-selected="${d === b.division}">${emblemaHtml(b.league, '', d)}<span>${esc(nomeLiga(b.league, d))}<small>${faixaDoDegrau(degrauDe(b.league, d))}</small></span><b>${formatPoints(n)}</b></button>`,
      )
      .join('')}</div>`;
  }

  /** "1º Platina do Trivia VLR": quem chegou primeiro, ou o convite para ser. */
  function primeiroHtml(b: LeagueBoard) {
    if (!b.firstBadge) return '';
    const liga = esc(LIGAS[b.league]);
    return b.first
      ? `<p class="rk-primeiro">🥇 <b>1º ${liga} do Trivia VLR:</b> <a href="${hrefPerfil(b.first.nickname)}">${esc(b.first.nickname)}</a></p>`
      : `<p class="rk-primeiro rk-primeiro-livre">🥇 Ninguém chegou ao ${liga} ainda. <b>O primeiro ganha o selo permanente “1º ${liga} do Trivia VLR”</b> no perfil.</p>`;
  }

  /** Liga sem ninguém: um convite em vez de só "vazio". */
  function vaziaHtml(b: LeagueBoard) {
    const liga = esc(LIGAS[b.league]);
    if (b.league === LIGAS.length - 1) return `<p class="rk-vazia rk-convite">👑 Ninguém no Radiante ainda. <b>O primeiro Radiante ganha selo permanente</b> no perfil e fica marcado aqui para sempre.</p>`;
    if (b.firstBadge) return `<p class="rk-vazia rk-convite">Ninguém no ${liga} ainda. <b>Quem chegar primeiro ganha selo permanente</b> no perfil.</p>`;
    return `<p class="rk-vazia rk-convite">Ninguém no ${liga} ainda. Jogue a MD3 do <a href="#/ranked">Competitivo</a> e apareça no ranking.</p>`;
  }

  function draw(b: LeagueBoard) {
    const eu = getAccount()?.nickname;
    const temDivs = !!b.divCounts && b.divCounts.length > 1;
    const linhas = b.rows
      .map(
        (r) => `<tr class="${r.nickname === eu ? 'rk-eu' : ''}">
          <td class="rk-pos">${r.rank}º</td>
          <td class="rk-nick"><a class="rk-jog" href="${hrefPerfil(r.nickname)}">${avatarHtml(r.avatar, r.nickname)}<span>${esc(r.nickname)}</span></a>${r.nickname === eu ? ' <span class="you">você</span>' : ''}</td>
          <td class="rk-num rk-col-partidas">${formatPoints(r.points)}</td>
          <td class="rk-num"><b>${r.rating == null ? '–' : formatPoints(r.rating)}</b></td></tr>`,
      )
      .join('');
    const nomeLista = esc(nomeLiga(b.league, b.division ?? undefined));
    const naLista = b.division && b.divCounts ? b.divCounts[b.division - 1] ?? b.rows.length : b.total;
    const tabela = b.rows.length
      ? `<div class="rk-tabela-wrap"><table class="rk-tabela"><caption class="sr-only">${nomeLista}</caption><thead><tr><th>#</th><th>Jogador</th><th class="rk-num rk-col-partidas" title="Pontos no grupo desta semana (valem a medalha, não o elo)">Pts da semana</th><th class="rk-num">Rating</th></tr></thead>
          <tbody>${linhas}</tbody></table></div>
        ${naLista > b.rows.length ? `<p class="fine">Mostrando os ${b.rows.length} primeiros de ${formatPoints(naLista)}.</p>` : ''}`
      : b.total
        ? `<p class="muted rk-vazia">Ninguém no ${nomeLista} agora. Veja as outras divisões acima.</p>`
        : vaziaHtml(b);
    main.innerHTML = casca(`${chips(b)}
      <div class="rk-liga rk-liga-com ${classeLiga(b.league)}">
        <span class="rk-emblema-box">${emblemaHtml(b.league, 'rk-emblema')}</span>
        <div><p class="rk-liga-rot">${b.league === LIGAS.length - 1 ? 'O topo · a última liga' : 'Liga'}</p>
        <p class="rk-liga-nome">${esc(nomeLiga(b.league))}</p>
        <p class="muted"><b>${formatPoints(b.total)}</b> ${b.total === 1 ? 'jogador' : 'jogadores'} · rating ${faixaDaLiga(b.league)} · a semana vira em <b data-rk-virada>${fmtAteVirada(b.endsAt - Date.now())}</b></p>
        <p class="muted rk-temporada">${temporadaHtml()}</p></div>
      </div>
      ${primeiroHtml(b)}
      ${b.total && temDivs ? abasDivisao(b) : ''}
      ${tabela}
      <p class="fine">${temDivs ? 'Cada divisão tem a sua lista. ' : ''}Quem passa do rating da faixa sobe na hora, no fim da partida. Os pontos da semana são do grupo (o seu está em <a href="#/ranked">Competitivo</a>) e valem a medalha, não o elo.</p>
      ${contaRatingHtml(null, b.league)}`);
    main.querySelectorAll<HTMLButtonElement>('[data-rk-div]').forEach((bt) =>
      bt.addEventListener('click', () => {
        const d = Number(bt.dataset.rkDiv);
        if (d !== b.division) void load(b.league, false, d);
      }),
    );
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

  /** A divisão a abrir: a pedida, se tiver gente; senão a mais alta que tem. */
  function divisaoComGente(counts: number[] | undefined, pedida: number | undefined): number | undefined {
    if (!counts || counts.length < 2) return undefined;
    if (pedida && counts[pedida - 1]) return pedida;
    for (let d = counts.length; d >= 1; d--) if (counts[d - 1]) return d;
    return pedida ?? counts.length;
  }

  async function load(league: number, inicial: boolean, division?: number) {
    if (!main.querySelector('.rk-tabela, .rk-vazia')) main.innerHTML = casca('<p class="muted">Carregando…</p>');
    const r = await getLeagueBoard(league, division);
    if (!alive) return;
    if (!r.ok) {
      main.innerHTML = casca(`<p class="muted">${esc(r.status === 0 ? 'Sem conexão com o servidor agora.' : r.error)}</p>
        <button class="btn" data-act="rk-retry">Tentar de novo</button>`);
      main.querySelector('[data-act="rk-retry"]')!.addEventListener('click', () => void load(league, inicial, division));
      return;
    }
    // Sem liga na rota e sem liga própria: abre a mais alta que tem gente.
    if (inicial && r.data.total === 0) {
      const alta = r.data.counts.reduce((acc, n, i) => (n > 0 ? i : acc), -1);
      if (alta >= 0 && alta !== league) return void load(alta, false);
    }
    // Cada divisão tem a sua lista: sem divisão escolhida (ou escolhida vazia), abre a mais alta com gente.
    const d = divisaoComGente(r.data.divCounts, division);
    if (d !== undefined && d !== division && r.data.total > 0) return void load(league, false, d);
    draw({ ...r.data, division: d ?? r.data.division ?? null });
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
