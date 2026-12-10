import { APRESSA_MS, RODADA_DUELO_MS, contaDuelo, fmtMult } from '../game/duelo';
import { duplaDe, parceiroDe, type DuplasPalpite, type DuplasRodada, type DuplasView } from '../game/duplas';
import { REGRAS_DUELO, nomeExibido, type Ponto } from '../game/mapas';
import { formatPoints } from '../game/scoring';
import { API_URL, api, forgetAccount } from '../online/api';
import { getFriends, inviteFriend, type Friend } from '../online/friends';
import { RoomSocket, getTicket, isRoomCode, joinRoom, liveEnabled, normalizeCode, saveTicket, wsUrl, type ConnStatus, type RoomTicket, type RoomView } from '../online/live';
import { avatarHtml } from '../online/ranked';
import { setEstadoPresenca } from './amigos-barra';
import { copyLinkRow, esc, offlineHtml, wireCopyLink } from './html';
import { withAccount } from './live';
import { MAPAS, mapaDe, pistaHtml, pistaInteira, urlAsset } from './mapas';
import { minimapaHtml, montarMinimapa, type Marca, type Minimapa } from './minimapa';

/**
 * Duplas (2v2 do Duelo de Mapas): #/duplas cria a sala; #/duplas/<código> é a sala.
 * Quem cria e o primeiro que entra são a dupla A; os dois seguintes, a dupla B. Cada dupla tem
 * uma vida só e vale o melhor palpite. O servidor manda a `DuplasView`; aqui só se desenha.
 */

type Vista = RoomView<DuplasView> & { teams?: true; out?: number[] };
type Msg = Vista | { t: 'reply'; id?: number } | { t: 'error'; id?: number; error: string };

export const duplasUrl = (code: string, href = location.href) => `${href.split('#')[0]}#/duplas/${code}`;
/** Cria uma sala de duplas (quem cria já fica sentado na dupla A). */
export async function createDuplasRoom() {
  const r = await api<RoomTicket>('/api/live/rooms', { method: 'POST', body: { mode: 'duplas', kind: 'live' } });
  if (r.ok) saveTicket(r.data.code, r.data.ticket);
  return r;
}

const NOME_DUPLA = ['Dupla A', 'Dupla B'];
const distTexto = (r: DuplasPalpite) => (r.mapaErrado ? `mapa errado (${esc(mapaDe(r.mapaErrado).nome)})` : r.dist === null ? 'sem palpite' : `a ${r.dist} px`);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** O placar: a vida de cada dupla e, embaixo, os dois jogadores com o que cada um fez. */
export function placarDuplasHtml(v: Vista, g: DuplasView, ultima: DuplasRodada | null): string {
  const minha = duplaDe(v.you);
  const lado = (t: number) => {
    const frac = g.vidaMax > 0 ? g.vida[t] / g.vidaMax : 0;
    const nivel = frac <= 0.25 ? ' du-baixa' : frac <= 0.5 ? ' du-media' : '';
    const golpe = ultima && ultima.alvo === t ? ultima.dano : 0;
    const jogadores = [0, 1, 2, 3]
      .filter((s) => duplaDe(s) === t)
      .map((s) => {
        const p = v.players[s];
        const fora = g.fora.includes(s) || v.out?.includes(s);
        const st = fora
          ? 'saiu'
          : ultima
            ? `${formatPoints(ultima.palpites[s]?.pontos ?? 0)} pts${ultima.melhor[t] === s ? ' ★' : ''}`
            : g.atual?.palpitou[s]
              ? '✓ palpitou'
              : 'pensando…';
        return `<li class="dp-jog${fora ? ' dp-fora' : ''}${s === v.you ? ' dp-eu' : ''}"><span class="du-dot${p?.connected === false ? ' du-off' : ''}"></span>
          <span class="dp-nick">${esc(p?.nickname ?? '…')}</span>${s === v.you ? '<small class="dp-vc">(você)</small>' : ''}<span class="dp-st" data-dp-st="${s}">${st}</span></li>`;
      })
      .join('');
    return `<div class="du-vida dp-lado ${t === minha ? 'du-me' : 'du-opp'}${g.vida[t] <= 0 ? ' du-zerou' : ''}${golpe ? ' du-golpe' : ''}${nivel}">
        <span class="du-vida-nome"><span class="du-vida-nick">${NOME_DUPLA[t]}${t === minha ? ' <small>(a sua)</small>' : ''}</span>${g.sequencia[t] > 1 ? ` <span class="du-seq" title="Rodadas seguidas vencidas">🔥 ${g.sequencia[t]}</span>` : ''}</span>
        <b class="du-vida-num">${golpe ? `<small class="du-dano">−${formatPoints(golpe)}</small> ` : ''}<span>${formatPoints(g.vida[t])}</span></b>
        <span class="du-vida-barra" role="meter" aria-valuemin="0" aria-valuemax="${g.vidaMax}" aria-valuenow="${g.vida[t]}" aria-label="Vida da ${NOME_DUPLA[t]}"><span style="width:${Math.max(0, Math.min(100, frac * 100))}%"></span></span>
        <ul class="dp-jogs">${jogadores}</ul>
      </div>`;
  };
  return `<div class="du-placar dp-placar">${lado(0)}<span class="du-vs" aria-hidden="true">VS</span>${lado(1)}</div>
    <p class="mp-status"><span>Rodada <b>${g.round + 1}</b></span>
      <span class="du-mult" title="Dano = diferença entre o melhor palpite de cada dupla × multiplicador.">${ultima ? 'Próxima rodada · se' : 'Se'} a sua dupla vencer: <b>${fmtMult(g.mult[minha])}</b> · se a outra vencer: <b>${fmtMult(g.mult[1 - minha])}</b></span></p>`;
}

/** Sala antes da partida: as duas duplas, quem falta e o convite. */
export function salaHtml(v: Vista, o: { amigos: Friend[]; convidados: string[]; url: string }): string {
  const cheia = v.players.length >= 4;
  const dupla = (t: number) => {
    const vagas = [t * 2, t * 2 + 1]
      .map((s) => {
        const p = v.players[s];
        if (!p) return `<li class="dp-vaga dp-vazia"><span class="dp-nick muted">Vaga aberta</span></li>`;
        return `<li class="dp-vaga${s === v.you ? ' dp-eu' : ''}"><span class="du-dot${p.connected ? '' : ' du-off'}"></span><span class="dp-nick">${esc(p.nickname)}</span>${s === v.you ? '<small class="dp-vc">(você)</small>' : ''}
          <span class="dp-st${p.ready ? ' du-st-ok' : ''}">${v.phase === 'ready' ? 'pronto' : !cheia ? '' : p.ready ? '✓ pronto' : p.connected ? 'na sala' : 'fora da sala'}</span></li>`;
      })
      .join('');
    return `<div class="dp-time ${t === duplaDe(v.you) ? 'dp-time-meu' : ''}"><h2>${NOME_DUPLA[t]}${t === duplaDe(v.you) ? ' <small>(a sua)</small>' : ''}</h2><ul class="dp-jogs">${vagas}</ul></div>`;
  };
  const eu = v.players[v.you];
  const online = o.amigos.filter((f) => f.online && !v.players.some((p) => p.nickname === f.nickname));
  const convites =
    !cheia && online.length
      ? `<div class="dp-convidar"><h3>Chamar amigos online</h3><ul>${online
          .map(
            (f) => `<li>${avatarHtml(f.avatar, f.nickname)}<span class="dp-nick">${esc(f.nickname)}</span>
            <button type="button" class="btn small" data-dp-convidar="${esc(f.nickname)}"${o.convidados.includes(f.nickname) ? ' disabled' : ''}>${o.convidados.includes(f.nickname) ? 'Convidado ✓' : 'Convidar'}</button></li>`,
          )
          .join('')}</ul></div>`
      : '';
  const acao =
    v.phase === 'ready'
      ? '<p class="live-pulse dp-larga">Todos prontos! Largada em <b data-dp-larga></b>…</p>'
      : cheia
        ? `<button type="button" class="btn primary big" data-dp-pronto="${eu?.ready ? '0' : '1'}">${eu?.ready ? 'Cancelar o pronto' : 'Estou pronto'}</button>
           <p class="muted">A partida larga quando os quatro confirmarem.</p>`
        : `<p class="muted">Faltam <b>${4 - v.players.length}</b> jogador${4 - v.players.length === 1 ? '' : 'es'}. Quem entra primeiro completa a dupla A; os dois seguintes formam a dupla B.</p>
           ${copyLinkRow(o.url, 'Link da sala de duplas')}<p class="feedback" role="status" data-dp-fb></p>${convites}`;
  return `<h1>👥 Duplas <small>2v2 do Duelo de Mapas</small></h1>
    <p class="lead">Cada dupla tem uma vida só. Os quatro veem o mesmo lugar e vale o <b>melhor palpite</b> de cada dupla. Você vê onde o seu parceiro marcou.</p>
    <div class="dp-times">${dupla(0)}<span class="du-vs" aria-hidden="true">VS</span>${dupla(1)}</div>
    <div class="dp-acao">${acao}</div>`;
}

export function fimHtml(v: Vista, g: DuplasView | null, pediu: boolean): string {
  const w = v.result?.winner ?? null;
  const minha = duplaDe(v.you);
  const titulo = w === null ? 'Empate' : w === minha ? 'Vitória da sua dupla! 🏆' : 'Derrota';
  const motivo: Record<string, string> = { vida: 'A outra dupla ficou sem vida.', pontos: 'Decidido nos pontos.', tempo: 'Decidido no tempo.', desistencia: 'A outra dupla desistiu.', abandono: 'A outra dupla saiu da partida.', empate: 'Ninguém levou a melhor.' };
  const txtMotivo = w === minha || w === null ? (motivo[v.result?.reason ?? ''] ?? '') : v.result?.reason === 'vida' ? 'A sua dupla ficou sem vida.' : v.result?.reason === 'desistencia' || v.result?.reason === 'abandono' ? 'A sua dupla saiu da partida.' : (motivo[v.result?.reason ?? ''] ?? '');
  const nomes = (t: number) => [t * 2, t * 2 + 1].map((s) => esc(v.players[s]?.nickname ?? '?')).join(' e ');
  const linhas = (g?.rodadas ?? [])
    .map((r, i) => {
      const dupla = (t: number) =>
        `<div class="duel-line${r.pontos[t] > r.pontos[1 - t] ? ' won' : ''}"><span class="duel-who">${NOME_DUPLA[t]} <small class="muted">(${esc(v.players[r.melhor[t]]?.nickname ?? '?')})</small></span>
          <span class="duel-ans">${distTexto(r.palpites[r.melhor[t]])}</span><span class="res-pts">${formatPoints(r.pontos[t])}</span></div>`;
      return `<li class="res-row"><div class="res-top"><span class="res-n">${i + 1}</span><span class="res-q">${esc(nomeExibido(r))} <span class="muted">· ${esc(mapaDe(r.mapa).nome)}</span></span></div>
        ${dupla(0)}${dupla(1)}<p class="fine du-res-dano">${r.alvo === null ? 'empate' : `${NOME_DUPLA[1 - r.alvo]} tirou ${formatPoints(r.dano)} (${fmtMult(r.mult)})`}</p></li>`;
    })
    .join('');
  return `<h1 class="dp-fim-tit ${w === null ? '' : w === minha ? 'dp-ganhou' : 'dp-perdeu'}">${titulo}</h1>
    <p class="lead">${esc(txtMotivo)}</p>
    <div class="dp-final"><p><b>${NOME_DUPLA[0]}</b> · ${nomes(0)} · <b>${formatPoints(g?.vida[0] ?? 0)}</b> de vida</p><p><b>${NOME_DUPLA[1]}</b> · ${nomes(1)} · <b>${formatPoints(g?.vida[1] ?? 0)}</b> de vida</p></div>
    <div class="hero-actions"><button type="button" class="btn primary" data-dp-revanche${pediu ? ' disabled' : ''}>${pediu ? `Revanche pedida (${v.rematch.length}/4)` : `Revanche${v.rematch.length ? ` (${v.rematch.length}/4)` : ''}`}</button>
      <a class="btn" href="#/duplas">Nova sala de duplas</a><a class="btn" href="#/ranked">Competitivo</a></div>
    ${linhas ? `<h2>Rodada a rodada</h2><ol class="res-list">${linhas}</ol>` : ''}`;
}

/** #/duplas: cria a sala e leva para ela. */
export function mountDuplasNova(main: HTMLElement): () => void {
  if (!liveEnabled()) {
    main.innerHTML = offlineHtml();
    return () => {};
  }
  let alive = true;
  main.innerHTML = `<section class="card live-lobby"><p class="eyebrow">Competitivo · Duplas</p><h1>👥 Nova sala de duplas (2v2)</h1>
    <p class="lead">Chame um amigo para ser a sua dupla e outra dupla para enfrentar. Cada dupla tem uma vida só e vale o melhor palpite.</p><div data-box></div></section>`;
  const box = main.querySelector<HTMLElement>('[data-box]')!;
  const criar = async () => {
    box.innerHTML = '<p class="muted">Criando a sala…</p>';
    const r = await createDuplasRoom();
    if (!alive) return;
    if (r.ok) return location.replace(`#/duplas/${r.data.code}`);
    if (r.status === 401) {
      forgetAccount();
      return withAccount(box, '', 'Criar sala', () => void criar());
    }
    box.innerHTML = `<p class="muted">${esc(r.status === 0 ? 'Sem conexão com o servidor agora.' : cap(r.error) + '.')}</p><button class="btn primary" data-retry>Tentar de novo</button>`;
    box.querySelector('[data-retry]')!.addEventListener('click', () => void criar());
  };
  withAccount(box, '', 'Criar sala', () => void criar());
  return () => {
    alive = false;
  };
}

/** #/duplas/<código>: a sala e a partida. */
export function mountDuplasRoom(main: HTMLElement, rawCode: string): () => void {
  const code = normalizeCode(rawCode);
  if (!liveEnabled()) {
    main.innerHTML = offlineHtml();
    return () => {};
  }
  let alive = true;
  let v: Vista | null = null;
  let conn: RoomSocket<Msg> | null = null;
  let offset = 0;
  let chave = '';
  let mm: Minimapa | null = null;
  let timer: number | undefined;
  let rodada = -1;
  let palpite: Ponto | null = null;
  let mapaEscolhido = '';
  let enviando = false;
  let desistindo = false;
  let amigos: Friend[] = [];
  const convidados: string[] = [];
  let lastSync = 0;
  let msgId = 0;

  main.innerHTML = `<section class="card live dp"><div class="live-top"><p class="eyebrow">Competitivo · Duplas (2v2)</p><span class="live-code">Sala <b>${esc(code)}</b></span><span class="live-conn" data-conn></span></div>
    <div data-main><p class="muted">Abrindo a sala…</p></div></section>`;
  const el = main.querySelector<HTMLElement>('[data-main]')!;
  const connEl = main.querySelector<HTMLElement>('[data-conn]')!;
  const fail = (html: string) => {
    el.innerHTML = `${html}<div class="hero-actions"><a class="btn primary" href="#/duplas">Criar outra sala</a><a class="btn" href="#/ranked">Competitivo</a></div>`;
  };
  if (!isRoomCode(code)) {
    fail('<h1>Código inválido</h1><p class="lead">O código da sala tem 6 letras e números. Confira o link.</p>');
    return () => {};
  }

  const send = (m: Record<string, unknown>) => conn?.send({ ...m, id: ++msgId }) ?? false;
  const key = (s: Vista) => {
    const g = s.game;
    const base = `${s.phase}|${s.matchNo}|${s.players.map((p) => `${p.nickname}${p.ready ? 1 : 0}${p.connected ? 1 : 0}`).join()}|${s.rematch.join()}|${(s.out ?? []).join()}|${desistindo}|${convidados.join()}|${amigos.filter((f) => f.online).length}`;
    return g && s.phase === 'playing' ? `${base}|${g.round}|${g.revealUntil !== null}|${g.atual?.palpitou[s.you] ? 1 : 0}|${g.atual?.parceiro ? 1 : 0}|${mapaEscolhido}|${g.fora.join()}` : base;
  };

  function jogoHtml(s: Vista, g: DuplasView): string {
    if (rodada !== g.round) {
      rodada = g.round;
      palpite = null;
      mapaEscolhido = '';
      enviando = false;
    }
    const eu = s.you;
    const fora = g.fora.includes(eu);
    const desistir = fora
      ? '<p class="muted dp-desistir">Você saiu desta partida. Seu parceiro segue jogando pela dupla.</p>'
      : desistindo
        ? `<p class="dp-desistir">Desistir mesmo? Seu parceiro continua sozinho. <button type="button" class="btn small" data-dp-desistir="sim">Sim, desistir</button> <button type="button" class="btn small ghost" data-dp-desistir="nao">Voltar</button></p>`
        : `<p class="dp-desistir"><button type="button" class="link-btn" data-dp-desistir="perguntar">Desistir</button></p>`;
    if (g.revealUntil !== null || !g.atual) {
      const r = g.rodadas[g.rodadas.length - 1];
      if (!r) return '<p class="muted">Carregando a rodada…</p>';
      const mapa = mapaDe(r.mapa);
      const minha = duplaDe(eu);
      const golpe = r.alvo === null ? 'Empate na rodada: ninguém perde vida.' : r.alvo === minha ? `A outra dupla tirou <b>${formatPoints(r.dano)}</b> da vida de vocês` : `Vocês tiraram <b>${formatPoints(r.dano)}</b> de vida da outra dupla`;
      const linha = (seat: number) =>
        `<p class="mp-revela-num${r.melhor[duplaDe(seat)] === seat ? ' dp-melhor' : ''}"><span>${esc(s.players[seat]?.nickname ?? '?')}${seat === eu ? ' (você)' : ''}: <b>${distTexto(r.palpites[seat])}</b></span><span class="mp-revela-pts">${formatPoints(r.palpites[seat].pontos)} pts</span></p>`;
      return `<div class="mapas live-mapas duelo">${placarDuplasHtml(s, g, r)}
        <div class="mp-jogo"><div class="mp-pista">${pistaHtml(r.foto ? { mapa: r.mapa, foto: r.foto } : { mapa: r.mapa, nome: r.nome, nomePt: r.nomePt })}</div>
          <div class="mp-lado"><p class="mp-mapa">Mapa: <b>${esc(mapa.nome)}</b></p>${minimapaHtml(mapa, urlAsset(mapa.minimapa))}
            <div class="mp-acoes"><div class="mp-revela du-revela" role="status">
              <p class="mp-revela-nome">${esc(nomeExibido(r))} <span class="muted">· ${esc(mapa.nome)}</span></p>
              ${[minha * 2, minha * 2 + 1, (1 - minha) * 2, (1 - minha) * 2 + 1].map(linha).join('')}
              <p class="du-golpe-txt${r.alvo === minha ? ' bad' : ''}">${golpe}${r.alvo === null ? '' : ` <small>(${contaDuelo(r.dano, r.mult, r.palpites[r.melhor[0]].pontos - r.palpites[r.melhor[1]].pontos)})</small>`}</p>
            </div></div>
            <p class="live-pulse">Próxima rodada em <b data-dp-next></b>…</p></div></div></div>${desistir}`;
    }
    const a = g.atual;
    const ja = a.palpitou[eu] || fora;
    const idMapa = a.oculto ? mapaEscolhido || (a.parceiro?.[2] ?? '') : a.mapa;
    const mapa = idMapa ? mapaDe(idMapa) : null;
    const lado = ja
      ? `<p class="mp-mapa">${mapa ? `Mapa: <b>${esc(mapa.nome)}</b>` : 'Mapa escondido'}</p>${mapa ? minimapaHtml(mapa, urlAsset(mapa.minimapa)) : ''}
          <div class="mp-acoes"><button class="btn big mp-confirmar" disabled>${fora ? 'Você saiu da partida' : 'Palpite enviado ✓'}</button></div>`
      : !mapa
        ? `<p class="mp-mapa">Mapa: <b>???</b></p><div class="mp-escolha-mapa" role="group" aria-label="Qual é o mapa?">
            <p class="mp-escolha-tit">Mapa escondido: qual é o mapa? <small>(mapa errado vale 0)</small></p>
            <div class="mp-mapas-grade">${MAPAS.map((m) => `<button type="button" class="btn mp-mapa-btn" data-dp-mapa="${esc(m.id)}">${esc(m.nome)}</button>`).join('')}</div></div>`
        : `<p class="mp-mapa">${a.oculto ? 'Seu palpite: ' : 'Mapa: '}<b>${esc(mapa.nome)}</b>${a.oculto ? ' <button type="button" class="btn small ghost mp-trocar" data-dp-trocar>Trocar mapa</button>' : ''}</p>${minimapaHtml(mapa, urlAsset(mapa.minimapa))}
          <div class="mp-acoes"><button class="btn primary big mp-confirmar" data-dp-pin disabled>Clique no minimapa</button></div>`;
    return `<div class="mapas live-mapas duelo">${placarDuplasHtml(s, g, null)}
      <div class="mp-jogo"><div class="mp-pista">${pistaHtml(a, { ...REGRAS_DUELO, nome: 'Detalhe', zoom: a.zoom }, g.sal)}
          <div class="mp-tempo"><span class="mp-tempo-barra"><span data-dp-bar></span></span><b data-dp-sec></b></div>
          <p class="du-aviso" role="status" aria-live="polite" data-dp-aviso></p></div>
        <div class="mp-lado">${lado}<p class="feedback" role="status" aria-live="polite" data-dp-fb></p></div></div></div>${desistir}`;
  }

  function wireJogo(s: Vista, g: DuplasView) {
    const mmEl = el.querySelector<HTMLElement>('[data-minimapa]');
    el.querySelectorAll<HTMLButtonElement>('[data-dp-desistir]').forEach((b) =>
      b.addEventListener('click', () => {
        if (b.dataset.dpDesistir === 'sim') send({ t: 'forfeit' });
        desistindo = b.dataset.dpDesistir === 'perguntar';
        draw(true);
      }),
    );
    if (g.revealUntil !== null || !g.atual) {
      const r = g.rodadas[g.rodadas.length - 1];
      if (!mmEl || !r) return;
      pistaInteira(el);
      mm = montarMinimapa(mmEl);
      const marcas: Marca[] = [];
      const minha = duplaDe(s.you);
      // Os adversários primeiro, a sua dupla por cima.
      for (const seat of [(1 - minha) * 2, (1 - minha) * 2 + 1, parceiroDe(s.you), s.you]) {
        const p = r.palpites[seat];
        if (p?.palpite && !p.mapaErrado) marcas.push({ p: { x: p.palpite[0], y: p.palpite[1] }, tipo: duplaDe(seat) === minha ? 'palpite' : 'outro', rotulo: seat === s.you ? 'Você' : (s.players[seat]?.nickname ?? '?') });
      }
      mm.revelar(r, marcas);
      return;
    }
    const a = g.atual;
    el.querySelectorAll<HTMLButtonElement>('[data-dp-mapa]').forEach((b) =>
      b.addEventListener('click', () => {
        mapaEscolhido = b.dataset.dpMapa!;
        palpite = null;
        draw(true);
      }),
    );
    el.querySelector('[data-dp-trocar]')?.addEventListener('click', () => {
      mapaEscolhido = '';
      palpite = null;
      draw(true);
    });
    if (!mmEl) return;
    const ja = a.palpitou[s.you] || g.fora.includes(s.you);
    const btn = el.querySelector<HTMLButtonElement>('[data-dp-pin]');
    const idMapa = a.oculto ? mapaEscolhido || (a.parceiro?.[2] ?? '') : a.mapa;
    // O palpite do parceiro aparece no mapa (se for no mapa que está na tela).
    const par = a.parceiro && (!a.oculto || a.parceiro[2] === idMapa) ? a.parceiro : null;
    const fixas: Marca[] = par ? [{ p: { x: par[0], y: par[1] }, tipo: 'outro', rotulo: s.players[parceiroDe(s.you)]?.nickname ?? 'Parceiro' }] : [];
    const enviar = () => {
      if (!palpite || enviando || ja) return;
      enviando = true;
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Enviando…';
      }
      const p = a.oculto ? [palpite.x, palpite.y, mapaEscolhido] : [palpite.x, palpite.y];
      if (!send({ t: 'move', m: { t: 'pin', round: g.round, p } })) enviando = false;
    };
    mm = montarMinimapa(mmEl, {
      fixas,
      onPalpite: ja
        ? undefined
        : (p) => {
            palpite = p;
            if (btn && !enviando) {
              btn.disabled = false;
              btn.textContent = 'Confirmar palpite';
            }
          },
      onConfirmar: enviar,
    });
    btn?.addEventListener('click', enviar);
    if (palpite && !ja) {
      mm.setPalpite(palpite);
      if (btn && !enviando) {
        btn.disabled = false;
        btn.textContent = 'Confirmar palpite';
      }
    }
    if (ja) mm.travar(true);
  }

  function draw(force = false) {
    if (!v) return;
    const k = key(v);
    if (!force && k === chave) return tick();
    chave = k;
    mm?.destroy();
    mm = null;
    const g = v.game;
    if (v.phase === 'finished') {
      el.innerHTML = fimHtml(v, g, v.rematch.includes(v.you));
      el.querySelector('[data-dp-revanche]')?.addEventListener('click', () => send({ t: 'rematch' }));
    } else if (v.phase === 'playing' && g) {
      el.innerHTML = jogoHtml(v, g);
      wireJogo(v, g);
    } else {
      el.innerHTML = salaHtml(v, { amigos, convidados, url: duplasUrl(code) });
      wireCopyLink(el, el.querySelector<HTMLElement>('[data-dp-fb]'));
      el.querySelector<HTMLButtonElement>('[data-dp-pronto]')?.addEventListener('click', (e) => send({ t: 'ready', ready: (e.currentTarget as HTMLElement).dataset.dpPronto === '1' }));
      el.querySelectorAll<HTMLButtonElement>('[data-dp-convidar]').forEach((b) =>
        b.addEventListener('click', async () => {
          b.disabled = true;
          const nick = b.dataset.dpConvidar!;
          const r = await inviteFriend(nick, code, 'duplas');
          if (r.ok) convidados.push(nick);
          draw(true);
        }),
      );
    }
    tick();
  }

  /** Relógio e avisos, pelo relógio do servidor (não redesenha a tela). */
  function tick() {
    if (!v) return;
    const now = Date.now() + offset;
    const larga = el.querySelector<HTMLElement>('[data-dp-larga]');
    if (larga && v.startsAt) larga.textContent = `${Math.max(0, Math.ceil((v.startsAt - now) / 1000))}s`;
    const g = v.game;
    if (!g || v.phase !== 'playing') return;
    const pedir = () => {
      if (Date.now() - lastSync < 1500) return;
      lastSync = Date.now();
      conn?.send({ t: 'sync' });
    };
    const next = el.querySelector<HTMLElement>('[data-dp-next]');
    if (next && g.revealUntil !== null) {
      next.textContent = `${Math.max(0, Math.ceil((g.revealUntil - now) / 1000))}s`;
      if (g.revealUntil - now <= -1500) pedir();
    }
    const bar = el.querySelector<HTMLElement>('[data-dp-bar]');
    const sec = el.querySelector<HTMLElement>('[data-dp-sec]');
    if (!bar || !sec || !g.atual) return;
    const left = Math.max(0, g.roundEnd - now);
    bar.style.width = `${Math.min(100, (left / RODADA_DUELO_MS) * 100)}%`;
    sec.textContent = `${Math.ceil(left / 1000)}s`;
    g.atual.palpitou.forEach((ja, seat) => {
      const st = el.querySelector<HTMLElement>(`[data-dp-st="${seat}"]`);
      if (!st || g.fora.includes(seat)) return;
      const txt = ja ? '✓ palpitou' : 'pensando…';
      if (st.textContent !== txt) st.textContent = txt;
      st.classList.toggle('du-st-ok', ja);
    });
    const minha = duplaDe(v.you);
    const pronta = (t: number) => [t * 2, t * 2 + 1].every((seat) => g.atual!.palpitou[seat] || g.fora.includes(seat));
    const pressa = pronta(1 - minha) && !pronta(minha);
    sec.closest('.mp-tempo')?.classList.toggle('mp-tempo-fim', left < APRESSA_MS || pressa);
    const aviso = el.querySelector<HTMLElement>('[data-dp-aviso]');
    if (aviso) {
      const txt = pressa
        ? `⚡ A outra dupla já palpitou! Vocês têm ${Math.ceil(left / 1000)} s.`
        : pronta(minha)
          ? `A sua dupla já palpitou: a outra tem só ${Math.ceil(left / 1000)} s.`
          : g.atual.parceiro
            ? 'Seu parceiro já marcou (em azul no mapa). Vale o melhor palpite dos dois.'
            : `Quando uma dupla inteira palpita, a outra tem só ${APRESSA_MS / 1000} s.`;
      if (aviso.textContent !== txt) aviso.textContent = txt;
      aviso.classList.toggle('du-aviso-pressa', pressa);
    }
    if (now >= g.roundEnd + 2500) pedir();
  }

  function onStatus(s: ConnStatus, detail?: string) {
    connEl.className = `live-conn live-conn-${s}`;
    connEl.textContent = s === 'online' ? 'ao vivo' : s === 'conectando' ? 'conectando…' : s === 'reconectando' ? 'reconectando…' : (detail ?? 'encerrada');
    if (s === 'encerrada') fail(`<h1>Sala encerrada</h1><p class="lead">${esc(detail ?? 'A sala não está mais disponível.')}</p>`);
  }

  function onMessage(m: Msg) {
    if (m.t === 'state') {
      v = m;
      offset = m.serverNow - Date.now();
      setEstadoPresenca('partida');
      draw();
    } else if (m.t === 'error') {
      enviando = false;
      const fb = el.querySelector<HTMLElement>('[data-dp-fb]');
      if (fb) fb.innerHTML = `<span class="bad">${esc(cap(m.error))}.</span>`;
      const b = el.querySelector<HTMLButtonElement>('[data-dp-pin]');
      if (b) {
        b.disabled = !palpite;
        b.textContent = palpite ? 'Confirmar palpite' : 'Clique no minimapa';
      }
    }
  }

  const start = async () => {
    if (!alive) return;
    let ticket = getTicket(code);
    if (!ticket) {
      el.innerHTML = '<p class="muted">Entrando na sala…</p>';
      const r = await joinRoom(code);
      if (!alive) return;
      if (!r.ok) {
        if (r.status === 401) {
          forgetAccount();
          return withAccount(el, '<p class="rk-title">👥 Você foi chamado para uma partida de <b>Duplas (2v2)</b>!</p>', 'Entrar na sala', () => void start());
        }
        if (r.status === 404) return fail('<h1>Sala não encontrada</h1><p class="lead">Ela não existe ou expirou: salas somem depois de 2 horas paradas.</p>');
        if (r.status === 409) return fail('<h1>Sala cheia</h1><p class="lead">Essa sala já tem os quatro jogadores. Peça um link novo ou crie a sua.</p>');
        el.innerHTML = `<p class="muted">${esc(r.status === 0 ? 'Sem conexão com o servidor agora.' : cap(r.error) + '.')}</p><button class="btn primary" data-retry>Tentar de novo</button>`;
        el.querySelector('[data-retry]')!.addEventListener('click', () => void start());
        return;
      }
      // O link de duplas só vale para sala de duplas.
      if ((r.data.mode as string) !== 'duplas') return location.replace(`#/1x1/${code}`);
      ticket = r.data.ticket;
    }
    const atual = ticket;
    conn = new RoomSocket<Msg>(atual, {
      url: (t) => wsUrl(API_URL, code, t),
      pingMs: 10_000,
      onMessage,
      onStatus,
      refresh: async () => {
        const r = await joinRoom(code);
        if (r.ok) return r.data.ticket;
        return r.status === 404 || r.status === 409 || r.status === 401 ? null : atual;
      },
    });
    timer = window.setInterval(tick, 200);
    void getFriends().then((r) => {
      if (!alive || !r.ok) return;
      amigos = r.data.friends;
      draw();
    });
  };

  withAccount(el, '<p class="rk-title">👥 Você foi chamado para uma partida de <b>Duplas (2v2)</b>!</p><p class="muted">Cada dupla tem uma vida só e vale o melhor palpite.</p>', 'Entrar na sala', () => void start());

  return () => {
    alive = false;
    window.clearInterval(timer);
    conn?.close();
    mm?.destroy();
  };
}
