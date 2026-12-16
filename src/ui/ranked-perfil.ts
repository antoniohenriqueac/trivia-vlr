import { maestriaHtml } from './ranked-maestria';
import { codigoPixel, lerPixel } from '../game/avatar-pixel';
import { bonecoDe } from '../game/avatar';
import { pixelGiroHtml } from './avatar-pixel';
import { editarMeuPixel } from './editar-pixel';
import { formatPoints } from '../game/scoring';
import { getAccount, onlineEnabled } from '../online/api';
import { acceptFriend, addFriend, estadoAmizade, getFriends, removeFriend } from '../online/friends';
import { confirmar } from './confirmar';
import { avatarHtml, classeLiga, emblemaHtml, fmtQuando, getRankedProfile, hrefPartidaDe, hrefPerfil, nomeLiga, type DailyPeriodPoints, type RankedOutcome, type RankedProfile, LIGAS, EMOJI_MEDALHA } from '../online/ranked';
import { FUNDADOR_ATE, diaMesBR } from '../game/temporada';
import { esc } from './html';
import { withAccount } from './live';
import { buscaJogadorHtml, wireBuscaJogador } from './busca-jogador';
import { hrefAdminUser } from '../online/admin';
import { isOwner } from './numeros';

/**
 * Perfil público de um jogador no competitivo (#/perfil/<apelido>): foto, liga, números, a curva do
 * rating (de quem já terminou a colocação) e as últimas partidas. Só leitura; funciona sem conta.
 */

const LETRA: Record<RankedOutcome, string> = { win: 'V', loss: 'D', draw: 'E' };
const NOME: Record<RankedOutcome, string> = { win: 'Vitória', loss: 'Derrota', draw: 'Empate' };
const resHtml = (r: RankedOutcome) => `<i class="rk-res rk-res-${r}" title="${NOME[r]}">${LETRA[r]}</i>`;

/**
 * Gráfico de linha do rating (o primeiro ponto é o de partida; o último, o rating de agora).
 * Sem eixos: o menor e o maior valor aparecem escritos ao lado.
 */
/** Selos do competitivo: Fundador, "1º a chegar", o elo final de cada temporada e as medalhas da semana. */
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
  for (const m of ['ouro', 'prata', 'bronze'] as const) {
    const n = b.medalhas?.[m] ?? 0;
    if (n > 0)
      itens.push(`<li class="rk-selo rk-selo-medalha" title="${n} ${n === 1 ? 'vez' : 'vezes'} em ${m === 'ouro' ? '1º' : m === 'prata' ? '2º' : '3º'} no grupo da semana">${EMOJI_MEDALHA[m]} <span>${n === 1 ? `Medalha de ${m}` : `${n}× medalha de ${m}`}</span></li>`);
  }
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
  return `<section class="pf-bloco pf-diarias"><h2 class="rk-perfil-h2">Diárias</h2>
      ${
        nada
          ? '<p class="muted">Ainda não fez pontos nas diárias.</p>'
          : `<div class="pf-stats">
        ${per(d.day, 'Hoje', 'hoje')}
        ${per(d.week, 'Semana', 'semana')}
        ${per(d.all, 'Desde sempre', 'sempre')}
        ${`<div class="stat"><b>${formatPoints(d.all.days)}</b><span>Dia${d.all.days === 1 ? '' : 's'} jogado${d.all.days === 1 ? '' : 's'}</span></div>`}
      </div>`
      }</section>`;
}

/**
 * As últimas partidas do perfil: resultado, adversário, quantas rodadas e o replay (de quem tem a partida
 * gravada). No próprio perfil o replay abre a tela de sempre, com "Você" e a denúncia.
 */
export function partidasPerfilHtml(p: Pick<RankedProfile, 'nickname' | 'matches'>, meu: boolean): string {
  if (!p.matches.length) return '<p class="muted">Nenhuma partida competitiva ainda.</p>';
  const linha = (m: RankedProfile['matches'][number]) => {
    const rodadas = m.rounds ?? 0;
    const replay =
      m.matchId && rodadas
        ? `<a class="btn small pf-replay" href="${meu ? `#/ranked/partida/${encodeURIComponent(m.matchId)}/replay` : hrefPartidaDe(p.nickname, m.matchId, true)}" aria-label="Replay da partida contra ${esc(m.opponent)}">▶<span class="pf-so-pc"> Replay</span></a>`
        : '';
    return `<li>${resHtml(m.outcome)}<span class="pf-adv"><span class="pf-so-pc">contra </span>${avatarHtml(m.opponentAvatar ?? null, m.opponent, 'rk-mini-foto')}<a href="${hrefPerfil(m.opponent)}">${esc(m.opponent)}</a></span><span class="pf-quando muted">${
      rodadas ? `<span class="pf-rodadas">${rodadas} rodada${rodadas === 1 ? '' : 's'} · </span>` : ''
    }${esc(fmtQuando(m.at))}</span>${replay}</li>`;
  };
  return `<ul class="rk-perfil-partidas">${p.matches.map(linha).join('')}</ul>`;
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
        : `${esc(nomeLiga(p.league, p.division))}${p.rating ? ` <span class="rk-perfil-rating" title="Rating: é ele que decide o elo"><b>${formatPoints(p.rating.value)}</b> de rating</span>` : ''}`;
    const meu = getAccount()?.nickname === p.nickname;
    // Avatar pixel: o boneco inteiro girando, à direita do topo do perfil (o último montado, mesmo se agora usa foto).
    // Sem um avatar pixel montado, o sorteado pelo apelido: todo perfil tem o seu boneco.
    const bonecoPx = lerPixel(p.pixel) ?? bonecoDe(p.avatar, p.nickname);
    const pixel = codigoPixel(bonecoPx);
    const diarias = p.daily ? diariasPerfilHtml(p.daily) : '';
    // Com competitivo: os números à esquerda (competitivo em cima, diárias embaixo) e as partidas à direita.
    const corpo = r.games
      ? `<div class="pf-grade">${competitivoHtml(p)}
          <section class="pf-bloco pf-partidas"><h2 class="rk-perfil-h2">Últimas partidas</h2>${partidasPerfilHtml(p, meu)}</section>
          ${diarias}</div>`
      : diarias;
    pintar(`<div class="rk-perfil-topo ${p.league === null ? '' : classeLiga(p.league)}">
        <div class="rk-retrato">${avatarHtml(p.avatar, p.nickname, 'rk-retrato-foto')}${emblemaHtml(p.league, 'rk-retrato-brasao', p.division)}</div>
        <div><h1>${esc(p.nickname)}</h1><p class="rk-perfil-liga">${liga}</p>
          ${p.form.length ? `<p class="rk-forma" aria-label="Últimos resultados, do mais antigo para o mais novo">${p.form.map(resHtml).join('')}</p>` : ''}
          <p class="rk-perfil-amigo" data-perfil-amigo></p>
          ${isOwner() ? `<p class="rk-perfil-amigo"><a class="btn small" href="${hrefAdminUser(p.nickname)}">🛠 Administrar a conta</a></p>` : ''}</div>
        ${
          !bonecoPx
            ? ''
            : meu
              ? `<button type="button" class="pf-boneco pf-boneco-editar" data-pf-editar title="Editar avatar" aria-label="Editar avatar">${pixelGiroHtml(bonecoPx, 'pf-boneco-giro', `Avatar de ${p.nickname}`)}</button>`
              : `<div class="pf-boneco">${pixelGiroHtml(bonecoPx, 'pf-boneco-giro', `Avatar de ${p.nickname}`)}</div>`
        }
      </div>
      ${selosHtml(p)}
      ${corpo}
      ${p.mastery && p.mastery.rounds > 0 ? `<section class="pf-bloco pf-maestria"><h2 class="rk-perfil-h2">Maestria nos mapas</h2>${maestriaHtml(p.mastery, meu)}</section>` : ''}`);
    // O próprio boneco: clicar abre o editor pixel; salvo, o perfil se redesenha com o avatar novo.
    main.querySelector<HTMLButtonElement>('[data-pf-editar]')?.addEventListener('click', async (e) => {
      const novo = await editarMeuPixel(e.currentTarget as HTMLButtonElement, pixel);
      if (novo && alive) draw({ ...p, avatar: novo, pixel: novo });
    });
    void amizade(p.nickname);
  }

  /** Os números do competitivo (só de quem já jogou: o bloco todo zerado não diz nada). */
  function competitivoHtml(p: RankedProfile): string {
    const r = p.record;
    const taxa = r.games ? Math.round((100 * r.wins) / r.games) : 0;
    const stat = (v: string, rot: string) => `<div class="stat"><b>${v}</b><span>${rot}</span></div>`;
    const placar = `${r.wins}V · ${r.losses}D${r.draws ? ` · ${r.draws}E` : ''}`;
    // A barra de vitórias, empates e derrotas repete o que o placar ao lado já diz em texto.
    const barra = `<span class="pf-barra" aria-hidden="true"><i class="pf-barra-v" style="flex-grow:${r.wins}"></i><i class="pf-barra-e" style="flex-grow:${r.draws}"></i><i class="pf-barra-d" style="flex-grow:${r.losses}"></i></span>`;
    return `<section class="pf-bloco pf-comp"><h2 class="rk-perfil-h2">Competitivo</h2>
      <div class="pf-stats">
        <div class="stat"><b>${taxa}%</b><span>Taxa de vitória</span>${barra}</div>
        ${stat(formatPoints(r.games), `Partida${r.games === 1 ? '' : 's'} · <strong>${placar}</strong>`)}
        ${stat(String(p.streak.current), 'Sequência de vitórias')}
        ${stat(String(p.streak.best), 'Melhor sequência')}
      </div>
      ${p.rating ? `<div class="rk-rating"><div class="rk-rating-num"><b>${formatPoints(p.rating.value)}</b><span>Rating</span><small>pico ${formatPoints(p.rating.peak)}</small></div>${graficoRating(p.rating.series)}</div>` : ''}</section>`;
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
