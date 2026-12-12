import { formatPoints } from '../game/scoring';
import { getAccount, onlineEnabled } from '../online/api';
import { acceptFriend, addFriend, estadoAmizade, getFriends, removeFriend } from '../online/friends';
import { confirmar } from './confirmar';
import { avatarHtml, classeLiga, emblemaHtml, fmtQuando, getRankedProfile, hrefPerfil, nomeLiga, type DailyPeriodPoints, type RankedOutcome, type RankedProfile, LIGAS } from '../online/ranked';
import { FUNDADOR_ATE, diaMesBR } from '../game/temporada';
import { esc } from './html';
import { withAccount } from './live';
import { buscaJogadorHtml, wireBuscaJogador } from './busca-jogador';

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
/** Selos do competitivo: Fundador, "1º a chegar" e o elo final de cada temporada. */
export function selosHtml(p: Pick<RankedProfile, 'badges'>): string {
  const b = p.badges;
  if (!b) return '';
  const itens: string[] = [];
  if (b.fundador)
    itens.push(`<li class="rk-selo rk-selo-fundador" title="Terminou a MD3 antes de ${diaMesBR(FUNDADOR_ATE)}/2027, nas primeiras semanas do competitivo">🛡️ <span>Fundador</span></li>`);
  for (const l of [...b.primeiros].sort((x, y) => y - x))
    itens.push(`<li class="rk-selo rk-selo-primeiro ${classeLiga(l)}" title="O primeiro jogador a chegar ao ${esc(LIGAS[l] ?? '')}">${emblemaHtml(l)}<span>1º ${esc(LIGAS[l] ?? '')} do Trivia VLR</span></li>`);
  for (const t of b.temporadas)
    itens.push(`<li class="rk-selo rk-selo-temporada ${classeLiga(t.league)}" title="Elo no fim da Temporada ${t.season}">${emblemaHtml(t.league, '', t.division)}<span>Temporada ${t.season}: ${esc(nomeLiga(t.league, t.division))}</span></li>`);
  return itens.length ? `<ul class="rk-selos" aria-label="Selos">${itens.join('')}</ul>` : '';
}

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

/** Os pontos das diárias (ranking Geral): hoje, na semana e desde sempre, com a posição em cada um. */
export function diariasPerfilHtml(d: NonNullable<RankedProfile['daily']>): string {
  const per = (p: DailyPeriodPoints, rot: string, slug: string) =>
    `<a class="stat rkp-diaria" href="#/ranking/geral/${slug}"><b>${p.rank === null ? '—' : formatPoints(p.score)}</b><span>${rot}${
      p.rank === null ? '' : ` · <strong>#${p.rank}</strong> de ${formatPoints(p.totalPlayers)}`
    }</span></a>`;
  const nada = d.all.rank === null;
  return `<h2 class="rk-perfil-h2">Diárias</h2>
      ${
        nada
          ? '<p class="muted">Ainda não fez pontos nas diárias.</p>'
          : `<div class="stat-grid rk-numeros rkp-diarias">
        ${per(d.day, 'Hoje', 'hoje')}
        ${per(d.week, 'Semana', 'semana')}
        ${per(d.all, 'Desde sempre', 'sempre')}
        ${`<div class="stat"><b>${formatPoints(d.all.days)}</b><span>Dia${d.all.days === 1 ? '' : 's'} jogado${d.all.days === 1 ? '' : 's'}</span></div>`}
      </div>`
      }`;
}

export function mountRankedPerfil(main: HTMLElement, nick: string): () => void {
  let alive = true;
  const cascaHtml = (corpo: string) => `<section class="card ranked rk-perfil-pg"><div class="rk-perfil-cab"><p class="eyebrow">Perfil</p>${onlineEnabled() ? buscaJogadorHtml() : ''}</div>${corpo}
      <p class="rkp-voltar"><a class="btn" href="#/ranked">← Competitivo</a><span data-perfil-convidar></span></p></section>`;
  /** A busca é redesenhada junto com a tela: desliga a anterior e liga a nova. */
  let soltarBusca = () => {};
  const pintar = (corpo: string) => {
    soltarBusca();
    main.innerHTML = cascaHtml(corpo);
    soltarBusca = wireBuscaJogador(main);
  };

  if (!onlineEnabled()) {
    pintar('<h1>Perfil</h1><p class="muted">Os perfis não estão ativos nesta versão do site.</p>');
    return () => {};
  }

  function draw(p: RankedProfile) {
    const r = p.record;
    const liga =
      p.league === null
        ? r.games
          ? `Em colocação <small>${p.placement.played} de ${p.placement.total}</small>`
          : 'Ainda não jogou o competitivo'
        : `${esc(nomeLiga(p.league, p.division))}${p.rating ? ` <small title="Rating">${formatPoints(p.rating.value)}</small>` : ''}`;
    const partidas = p.matches.length
      ? `<ul class="rk-perfil-partidas">${p.matches
          .map((m) => `<li>${resHtml(m.outcome)}<span>contra ${avatarHtml(m.opponentAvatar ?? null, m.opponent, 'rk-mini-foto')}<a href="${hrefPerfil(m.opponent)}">${esc(m.opponent)}</a></span><span class="muted">${esc(fmtQuando(m.at))}</span></li>`)
          .join('')}</ul>`
      : '<p class="muted">Nenhuma partida competitiva ainda.</p>';
    pintar(`<div class="rk-perfil-topo ${p.league === null ? '' : classeLiga(p.league)}">
        <div class="rk-retrato">${avatarHtml(p.avatar, p.nickname, 'rk-retrato-foto')}${emblemaHtml(p.league, 'rk-retrato-brasao', p.division)}</div>
        <div><h1>${esc(p.nickname)}</h1><p class="rk-perfil-liga">${liga}</p>
          ${p.form.length ? `<p class="rk-forma" aria-label="Últimos resultados, do mais antigo para o mais novo">${p.form.map(resHtml).join('')}</p>` : ''}
          <p class="rk-perfil-amigo" data-perfil-amigo></p></div>
      </div>
      ${selosHtml(p)}
      ${p.daily ? diariasPerfilHtml(p.daily) : ''}
      ${r.games ? competitivoHtml(p, partidas, !!p.daily) : ''}`);
    void amizade(p.nickname);
  }

  /** Os números do competitivo (só de quem já jogou: o bloco todo zerado não diz nada). */
  function competitivoHtml(p: RankedProfile, partidas: string, comTitulo: boolean): string {
    const r = p.record;
    const taxa = r.games ? Math.round((100 * r.wins) / r.games) : 0;
    const stat = (v: string, rot: string) => `<div class="stat"><b>${v}</b><span>${rot}</span></div>`;
    return `${comTitulo ? '<h2 class="rk-perfil-h2">Competitivo</h2>' : ''}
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
      ${partidas}`;
  }

  /**
   * Botão de amizade. No próprio perfil: o atalho para a tela de indicação, no fim da página. No de outra pessoa: adicionar
   * (quem ainda não tem conta cria o apelido aqui mesmo e o pedido já sai).
   */
  async function amizade(nick: string) {
    const eu = getAccount();
    const el = main.querySelector<HTMLElement>('[data-perfil-amigo]');
    if (!el) return;
    if (eu && eu.nickname === nick) {
      // No próprio perfil o convite fica no fim da página, longe do nome, do elo e dos selos.
      el.remove();
      const fim = main.querySelector<HTMLElement>('[data-perfil-convidar]');
      if (fim) fim.innerHTML = '<a class="btn" href="#/indique">🎁 Convidar amigo</a>';
      return;
    }
    if (!eu) {
      el.innerHTML = '<button type="button" class="btn small primary" data-criar>Criar conta para adicionar</button>';
      el.querySelector('[data-criar]')!.addEventListener('click', () =>
        withAccount(el, `<p class="rk-title">Crie sua conta para adicionar <b>${esc(nick)}</b>.</p>`, 'Criar conta e adicionar', async () => {
          el.innerHTML = '';
          await addFriend(nick);
          if (alive) void amizade(nick);
        }),
      );
      return;
    }
    const r = await getFriends();
    if (!alive || !r.ok) return;
    const estado = estadoAmizade(r.data, nick);
    el.innerHTML =
      estado === 'amigo'
        ? '<span class="muted">✓ Vocês são amigos</span> <button type="button" class="btn small ghost" data-remover>Remover amizade</button>'
        : estado === 'enviado'
          ? '<span class="muted">Pedido de amizade enviado</span> <button type="button" class="btn small ghost" data-remover>Cancelar pedido</button>'
          : `<button type="button" class="btn small primary" data-amigo>${estado === 'recebido' ? 'Aceitar o pedido de amizade' : 'Adicionar amigo'}</button>`;
    // Desfazer a amizade (com confirmação) ou cancelar o pedido enviado, daqui mesmo.
    el.querySelector<HTMLButtonElement>('[data-remover]')?.addEventListener('click', async (e) => {
      const b = e.currentTarget as HTMLButtonElement;
      if (estado === 'amigo' && !(await confirmar(`Desfazer a amizade com “${nick}”?`, { ok: 'Desfazer', perigo: true }))) return;
      if (!alive) return;
      b.disabled = true;
      const x = await removeFriend(nick);
      if (!alive) return;
      if (x.ok) void amizade(nick);
      else {
        b.disabled = false;
        el.insertAdjacentHTML('beforeend', ` <span class="bad">${esc(x.status === 0 ? 'Sem conexão agora.' : x.error)}</span>`);
      }
    });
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
    pintar('<h1>Perfil</h1><p class="muted">Carregando…</p>');
    const r = await getRankedProfile(nick);
    if (!alive) return;
    if (!r.ok) {
      pintar(`<h1>Perfil</h1><p class="muted">${esc(r.status === 404 ? 'Não achamos nenhum jogador com esse apelido.' : r.status === 0 ? 'Sem conexão com o servidor agora.' : r.error)}</p>`);
      return;
    }
    draw(r.data);
  }

  void load();
  return () => {
    alive = false;
    soltarBusca();
  };
}
