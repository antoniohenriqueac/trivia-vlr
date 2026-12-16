import { mostrarVitoria } from './vitoria';
import { criarContagem } from './contagem';
import { limparJogoRolando, marcarJogoRolando } from './jogo-rolando';
import { APRESSA_MS, RODADA_DUELO_MS, fmtMult } from '../game/duelo';
import { CONTA_EMPATE_HTML, avisoOcultoHtml, caosAttrHtml, cartasCaosHtml, contaDanoHtml, criarLojaUi, criarParanoia, lojaSecaoHtml, lutadoresHtml, meioPlacarHtml, multPlacarHtml, painelPlacarHtml, radarNoMinimapa, relogio } from './duelo';
import type { CaosVisto } from '../game/duelo';
import { duplaDe, parceiroDe, rivalDe, type DuplasPalpite, type DuplasRodada, type DuplasView } from '../game/duplas';
import { REGRAS_DUELO, nomeExibido, type Ponto } from '../game/mapas';
import { formatPoints } from '../game/scoring';
import { API_URL, api, forgetAccount, getAccount } from '../online/api';
import { getFriends, inviteFriend, ordemDaBarra, type Friend } from '../online/friends';
import { RoomSocket, getTicket, isRoomCode, joinRoom, liveEnabled, normalizeCode, saveTicket, wsUrl, type ConnStatus, type RoomTicket, type RoomView } from '../online/live';
import { avatarHtml, duoQueueBeat, duoQueueLeave, getDuplasMe, getDuplasTop, type DuoQueueStatus, type DuplasMe, type DuplasTop } from '../online/ranked';
import { setEstadoPresenca } from './amigos-barra';
import { copyLinkRow, esc, offlineHtml, wireCopyLink } from './html';
import { withAccount } from './live';
import { MAPAS, botaoReporteHtml, chamadaReporteHtml, mapaDe, pistaHtml, pistaInteira, urlAsset } from './mapas';
import { minimapaHtml, montarMinimapa, rascunhoAdiado, type Marca, type Minimapa } from './minimapa';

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

/**
 * O placar, o mesmo do duelo: um painel por dupla (a cor é a vida), a rodada e o relógio no meio e,
 * embaixo de cada painel, o multiplicador atual da dupla e os dois jogadores com o que cada um fez.
 */
/**
 * O resultado da rodada logo abaixo do placar (como no 1x1): que dupla venceu e quanto de vida saiu.
 * A cor é a do painel da dupla que venceu; `minha` = a dupla de quem está olhando.
 */
/** Com loja: as compras da rodada, de cada um dos quatro (a sua dupla primeiro). Vazio quando ninguém comprou nada. */
export function comprasDuplasHtml(caos: CaosVisto[] | null | undefined, nomes: string[], eu: number, compacto = false): string {
  if (!caos || !caos.some((c) => c.buff || c.debuff)) return '';
  const minha = duplaDe(eu);
  const lado = (t: number) =>
    `<div class="du-sorteio-lado du-sorteio-${t === minha ? 'me' : 'opp'} dp-compras-lado">${[t * 2, t * 2 + 1]
      .map((seat) => `<span class="dp-compras-um"><span class="du-sorteio-quem">${seat === eu ? 'Você' : nomes[seat]}</span>${cartasCaosHtml(caos[seat] ?? { buff: null, debuff: null }, compacto)}</span>`)
      .join('')}</div>`;
  return `<div class="du-sorteio dp-compras${compacto ? ' du-sorteio-compacto' : ''}" role="status"><span class="du-sorteio-tit">🛒 Compras da rodada</span>${lado(minha)}${lado(1 - minha)}</div>`;
}

export function resultadoDuplasHtml(r: DuplasRodada, minha: number): string {
  if (r.alvo === null) return '<p class="sb-res" role="status">🤝 <b>Empate na rodada</b> · ninguém perde vida</p>';
  const venceu = 1 - r.alvo;
  return `<p class="sb-res sb-res-${venceu === 0 ? 'me' : 'opp'}" role="status"><b>${venceu === minha ? 'Vocês venceram' : `A ${NOME_DUPLA[venceu]} venceu`} a rodada</b> · <span class="sb-res-dano">−${formatPoints(r.dano)}</span> ${
    r.alvo === minha ? 'na vida de vocês' : `na vida da ${NOME_DUPLA[r.alvo]}`
  }</p>`;
}

/**
 * A caixa da revelação do Duo, no formato da do 1x1: as duas duplas (a de quem olha primeiro), uma linha
 * por jogador com a barra de pontos, e a conta do dano em passos. Em cada dupla só o melhor palpite vale:
 * ele leva a etiqueta "melhor" e o do parceiro fica esmaecido.
 */
export function revelaDuplasHtml(lugar: string, mapa: string, r: DuplasRodada, nomes: string[], eu: number): string {
  const minha = duplaDe(eu);
  const venceu = r.alvo === null ? null : 1 - r.alvo;
  const linha = (seat: number) => {
    const t = duplaDe(seat);
    const p = r.palpites[seat];
    const melhor = r.melhor[t] === seat;
    return `<li class="du-rv du-rv-${t === 0 ? 'me' : 'opp'}${melhor ? '' : ' du-rv-perdeu'}">
        <span class="du-rv-nome"><span>${nomes[seat]}${seat === eu ? ' (você)' : ''}</span>${melhor ? '<small class="du-rv-tag">melhor</small>' : ''}</span>
        <span class="du-rv-dist">${distTexto(p)}</span>
        <span class="du-rv-pts">${formatPoints(p.pontos)} <small>pts</small></span>
        <span class="du-rv-barra" aria-hidden="true"><span style="width:${Math.max(0, Math.min(100, p.pontos / 10))}%"></span></span>
      </li>`;
  };
  const dupla = (t: number) =>
    `<li class="dp-rv-dupla">${NOME_DUPLA[t]}${t === minha ? ' <small>(a sua)</small>' : ''}${venceu === t ? '<small class="du-rv-tag">venceu</small>' : ''}</li>${linha(t * 2)}${linha(t * 2 + 1)}`;
  const conta =
    venceu === null || r.alvo === null
      ? CONTA_EMPATE_HTML
      : contaDanoHtml({
          ganhou: r.pontos[venceu],
          perdeu: r.pontos[r.alvo],
          dano: r.dano,
          mult: r.mult,
          onde: r.alvo === minha ? 'da vida de vocês' : `de vida da ${NOME_DUPLA[r.alvo]}`,
          ruim: r.alvo === minha,
        });
  return `<div class="mp-revela du-revela">
      <p class="mp-revela-nome">${lugar} <span class="muted">· ${mapa}</span></p>
      <ul class="du-rvs">${dupla(minha)}${dupla(1 - minha)}</ul>
      ${conta}
    </div>`;
}

export function placarDuplasHtml(v: Vista, g: DuplasView, ultima: DuplasRodada | null): string {
  const minha = duplaDe(v.you);
  const lado = (t: number) =>
    painelPlacarHtml(t === 0 ? 'me' : 'opp', {
      nome: `${NOME_DUPLA[t]}${t === minha ? ' <small class="sb-sua">(a sua)</small>' : ''}`,
      rotulo: NOME_DUPLA[t],
      vida: g.vida[t],
      max: g.vidaMax,
      golpe: ultima && ultima.alvo === t ? ultima.dano : 0,
    });
  const pe = (t: number) => {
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
    const seq = g.sequencia[t];
    return `<div class="sb-pe sb-pe-${t === 0 ? 'me' : 'opp'}">${multPlacarHtml(g.mult[t], `Multiplicador do dano da ${NOME_DUPLA[t]} agora${seq > 1 ? ` (${seq} rodadas seguidas vencidas)` : ''}. Dano = diferença entre o melhor palpite de cada dupla × multiplicador.`)}
        <ul class="dp-jogs">${jogadores}</ul></div>`;
  };
  // Os bonecos pixel de cada dupla em cima do placar (a dupla A à esquerda, como os painéis).
  const av = (t: number) => [t * 2, t * 2 + 1].map((s) => ({ avatar: v.avatars?.[s] ?? null, pixel: v.pixels?.[s] ?? null, nick: v.players[s]?.nickname ?? '?' }));
  const venceu = ultima && ultima.alvo !== null ? (ultima.alvo === 0 ? 'opp' : 'me') : null;
  return `${lutadoresHtml(av(0), av(1), venceu)}<div class="sb">${lado(0)}${meioPlacarHtml(`Rodada ${g.round + 1}`, ultima ? '' : relogio(g.roundEnd - Date.now()))}${lado(1)}</div>
    <div class="sb-sub sb-sub-dp">${pe(0)}<span></span>${pe(1)}</div>`;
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
      : v.ranked
        ? '<p class="live-pulse">Partida encontrada! Esperando os quatro conectarem… a partida larga sozinha.</p>'
        : cheia
        ? `<button type="button" class="btn primary big" data-dp-pronto="${eu?.ready ? '0' : '1'}">${eu?.ready ? 'Cancelar o pronto' : 'Estou pronto'}</button>
           <p class="muted">A partida larga quando os quatro confirmarem.</p>`
        : `<p class="muted">Faltam <b>${4 - v.players.length}</b> jogador${4 - v.players.length === 1 ? '' : 'es'}. Quem entra primeiro completa a dupla A; os dois seguintes formam a dupla B.</p>
           ${copyLinkRow(o.url, 'Link da sala Duo')}<p class="feedback" role="status" data-dp-fb></p>${convites}`;
  return `<h1>👥 Duo <small>2v2 do Duelo de Mapas</small></h1>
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
      const reportar = r.foto && r.det ? botaoReporteHtml({ foto: r.foto, mapa: r.mapa, det: r.det, certo: [r.x, r.y] }) : '';
      return `<li class="res-row"><div class="res-top"><span class="res-n">${i + 1}</span><span class="res-q">${esc(nomeExibido(r))} <span class="muted">· ${esc(mapaDe(r.mapa).nome)}</span></span>${reportar}</div>
        ${dupla(0)}${dupla(1)}<p class="fine du-res-dano">${r.alvo === null ? 'empate' : `${NOME_DUPLA[1 - r.alvo]} tirou ${formatPoints(r.dano)} (${fmtMult(r.mult)})`}</p></li>`;
    })
    .join('');
  return `<h1 class="dp-fim-tit ${w === null ? '' : w === minha ? 'dp-ganhou' : 'dp-perdeu'}">${titulo}</h1>
    <p class="lead">${esc(txtMotivo)}</p>
    <div class="dp-final"><p><b>${NOME_DUPLA[0]}</b> · ${nomes(0)} · <b>${formatPoints(g?.vida[0] ?? 0)}</b> de vida</p><p><b>${NOME_DUPLA[1]}</b> · ${nomes(1)} · <b>${formatPoints(g?.vida[1] ?? 0)}</b> de vida</p></div>
    ${v.ranked ? '<p class="dp-delta" data-dp-delta role="status"></p>' : ''}
    <div class="hero-actions">${
      v.ranked
        ? '<a class="btn primary" href="#/duplas">Jogar de novo</a>'
        : `<button type="button" class="btn primary" data-dp-revanche${pediu ? ' disabled' : ''}>${pediu ? `Revanche pedida (${v.rematch.length}/4)` : `Revanche${v.rematch.length ? ` (${v.rematch.length}/4)` : ''}`}</button>
      <a class="btn" href="#/duplas">Nova sala Duo</a>`
    }<a class="btn" href="#/ranked">Competitivo</a></div>
    ${linhas ? `<h2>Rodada a rodada</h2>${(g?.rodadas ?? []).some((r) => r.foto && r.det) ? chamadaReporteHtml() : ''}<ol class="res-list">${linhas}</ol>` : ''}`;
}

const sinal = (n: number) => (n > 0 ? `+${n}` : String(n));

/** "+12 de rating no Duo · agora 1012 · 4º no ranking". */
export function deltaHtml(delta: number, me: Pick<DuplasMe, 'rating' | 'rank' | 'record' | 'minGames'>): string {
  const pos = me.rank ? ` · <b>${me.rank}º</b> no ranking` : ` · faltam ${Math.max(1, me.minGames - me.record.games)} para entrar no ranking`;
  return `<b class="${delta > 0 ? 'ok' : delta < 0 ? 'bad' : ''}">${sinal(delta)}</b> de rating no Duo · agora <b>${me.rating}</b>${pos}`;
}

export interface HubDuplas {
  me: DuplasMe | null;
  top: DuplasTop | null;
  amigos: Friend[];
  /** Procurando partida: com quem (apelido) ou sozinho (null), e a última resposta da fila. */
  fila: { parceiro: string | null; status: DuoQueueStatus | null } | null;
  meuNick: string;
}

/** O bloco da fila: os botões de entrar, ou a busca em andamento. */
export function filaDuplasHtml(o: HubDuplas): string {
  if (o.fila) {
    const st = o.fila.status?.status === 'waiting' ? o.fila.status : null;
    const tit = !o.fila.parceiro
      ? 'Procurando partida Duo…'
      : st?.partner === 'ok'
        ? `Dupla com <b>${esc(o.fila.parceiro)}</b> formada: procurando adversários…`
        : `Esperando <b>${esc(o.fila.parceiro)}</b> entrar na fila…`;
    const info = !st
      ? 'Deixe esta tela aberta: a partida abre sozinha.'
      : o.fila.parceiro && st.partner !== 'ok'
        ? 'O convite foi para a barra de amigos dele. Assim que ele aceitar, a busca começa.'
        : st.inQueue >= 4
          ? 'Tem gente na fila: montando uma partida equilibrada…'
          : `Na fila agora: ${st.inQueue} de 4. Deixe esta tela aberta: a partida abre sozinha.`;
    return `<div class="rk-fila rk-fila-on" role="status" aria-live="polite">
      <p class="rk-fila-tit"><span class="rk-spin" aria-hidden="true"></span> <span>${tit}</span> <b data-dp-espera>0s</b></p>
      <p class="rk-fila-info">${info}</p>
      <button type="button" class="btn small" data-dp-cancelar>Cancelar</button></div>`;
  }
  if (o.me?.suspendedUntil) return '<p class="muted">Você está suspenso do competitivo no momento.</p>';
  const online = ordemDaBarra(o.amigos).filter((f) => f.online);
  const amigos = online.length
    ? `<ul class="dp-fila-amigos">${online
        .map((f) => `<li>${avatarHtml(f.avatar, f.nickname)}<span class="dp-nick">${esc(f.nickname)}</span><button type="button" class="btn small" data-dp-com="${esc(f.nickname)}">Entrar em dupla</button></li>`)
        .join('')}</ul>`
    : '<p class="muted dp-sem-amigos">Nenhum amigo online agora. Dá para entrar sozinho: a fila acha um parceiro do seu nível.</p>';
  return `<div class="rk-fila"><button type="button" class="btn primary big" data-dp-solo>Procurar partida 2v2</button>
      <p class="rk-fila-info">Sozinho, a fila escolhe o seu parceiro. Ou entre com um amigo online:</p></div>${amigos}`;
}

/** #/duplas: o seu rating nas duplas, a fila e o ranking. */
export function hubDuplasHtml(o: HubDuplas): string {
  const me = o.me;
  const numeros = me
    ? `<div class="dp-meu"><p class="dp-meu-rating"><b>${me.rating}</b><small>rating no Duo</small></p>
        <p class="dp-meu-linha">${me.record.games ? `${me.record.wins} V · ${me.record.losses} D${me.record.draws ? ` · ${me.record.draws} E` : ''}` : 'Nenhuma partida ainda'}${
          me.rank ? ` · <b>${me.rank}º</b> no ranking` : me.record.games ? ` · faltam ${Math.max(1, me.minGames - me.record.games)} para entrar no ranking` : ''
        }</p></div>`
    : '';
  const ultimas = me?.matches.length
    ? `<h3>Últimas partidas</h3><ul class="dp-ultimas">${me.matches
        .slice(0, 5)
        .map(
          (m) => `<li class="dp-ult dp-ult-${m.outcome}"><b>${m.outcome === 'win' ? 'Vitória' : m.outcome === 'loss' ? 'Derrota' : 'Empate'}</b>
            <span>com ${esc(m.partner)} <small class="muted">contra ${m.opponents.map(esc).join(' e ')}</small></span><span class="rk-num ${m.delta > 0 ? 'ok' : m.delta < 0 ? 'bad' : ''}">${sinal(m.delta)}</span></li>`,
        )
        .join('')}</ul>`
    : '';
  const top = !o.top
    ? '<p class="muted">Carregando o ranking…</p>'
    : o.top.rows.length
      ? `<div class="rk-tabela-wrap rk-rolagem"><table class="rk-tabela"><thead><tr><th>#</th><th>Jogador</th><th class="rk-num" title="Vitórias / partidas">V/P</th><th class="rk-num">Rating</th></tr></thead><tbody>${o.top.rows
          .map(
            (r) => `<tr${r.nickname === o.meuNick ? ' class="rk-eu"' : ''}><td>${r.rank}</td><td><span class="rk-jog">${avatarHtml(r.avatar, r.nickname)}<a href="#/ranked/perfil/${encodeURIComponent(r.nickname)}">${esc(r.nickname)}</a></span></td>
              <td class="rk-num">${r.wins}/${r.games}</td><td class="rk-num"><b>${r.rating}</b></td></tr>`,
          )
          .join('')}</tbody></table></div>`
      : `<p class="muted">Ninguém no ranking ainda. Entra quem jogar ${o.top.minGames} partidas na fila Duo.</p>`;
  return `<div class="dp-hub"><div class="dp-hub-lado">${numeros}<div data-dp-fila>${filaDuplasHtml(o)}</div><p class="feedback" role="status" data-dp-fb></p>
      <details class="dp-regras"><summary>Como funciona</summary><p>Cada dupla tem uma vida só e vale o <b>melhor palpite</b> da dupla em cada rodada. O rating do Duo é separado do x1: os dois da dupla ganham ou perdem juntos.</p>
        <p><b>🛒 Com loja de poderes,</b> como no competitivo: cada um tem a sua carteira. A vantagem é de quem comprou (o Crítico vale se a dupla vencer a rodada; o Escudo, se perder) e a sacanagem vai para o adversário da frente.</p></details>
      <p class="dp-amistoso"><button type="button" class="btn small" data-dp-sala>Criar sala com amigos</button> <small class="muted">amistoso, não vale rating</small></p></div>
    <div class="dp-hub-corpo"><h2>Ranking Duo</h2>${top}${ultimas}</div></div>`;
}

/** #/duplas (e #/duplas/fila/<apelido>, de quem aceitou o convite de um amigo): a fila e o ranking das duplas. */
export function mountDuplasNova(main: HTMLElement, comAmigo?: string): () => void {
  if (!liveEnabled()) {
    main.innerHTML = offlineHtml();
    return () => {};
  }
  let alive = true;
  let poll: number | undefined;
  let relogio: number | undefined;
  const o: HubDuplas = { me: null, top: null, amigos: [], fila: null, meuNick: '' };
  main.innerHTML = `<section class="card dp-pagina"><p class="eyebrow">Competitivo · Duo</p><h1>👥 Duo (2v2)</h1>
    <p class="lead">Entre na fila sozinho ou com um amigo. O Duo tem rating e ranking próprios.</p><div data-box></div></section>`;
  const box = main.querySelector<HTMLElement>('[data-box]')!;
  const fb = (html: string) => {
    const el = box.querySelector<HTMLElement>('[data-dp-fb]');
    if (el) el.innerHTML = html;
  };
  const parar = () => {
    window.clearTimeout(poll);
    window.clearInterval(relogio);
    if (o.fila) {
      o.fila = null;
      void duoQueueLeave();
      setEstadoPresenca('online');
    }
  };
  const desenhaFila = () => {
    const el = box.querySelector<HTMLElement>('[data-dp-fila]');
    if (!el) return;
    const espera = el.querySelector<HTMLElement>('[data-dp-espera]')?.textContent;
    el.innerHTML = filaDuplasHtml(o);
    const novo = el.querySelector<HTMLElement>('[data-dp-espera]');
    if (novo && espera) novo.textContent = espera;
    wire();
  };
  const buscar = (parceiro: string | null) => {
    o.fila = { parceiro, status: null };
    setEstadoPresenca('fila');
    fb('');
    desenhaFila();
    const desde = Date.now();
    const bater = async () => {
      if (!alive || !o.fila) return;
      const r = await duoQueueBeat(parceiro);
      if (!alive || !o.fila) return;
      if (!r.ok) {
        // 401/403/404 não se resolvem tentando de novo; o resto (rede, 429, 503) espera e tenta.
        if (r.status === 401 || r.status === 403 || r.status === 404) {
          parar();
          desenhaFila();
          return fb(`<span class="bad">${esc(cap(r.error))}.</span>`);
        }
        poll = window.setTimeout(bater, 4000);
        return;
      }
      if (r.data.status === 'matched') {
        o.fila = null; // a sala já existe: não sair da fila ao deixar esta tela
        window.clearInterval(relogio);
        location.hash = `#/duplas/${r.data.code}`;
        return;
      }
      const antes = o.fila.status;
      o.fila.status = r.data;
      if (!antes || antes.status !== 'waiting' || antes.partner !== r.data.partner || antes.inQueue !== r.data.inQueue) desenhaFila();
      poll = window.setTimeout(bater, r.data.pollMs);
    };
    window.clearInterval(relogio);
    relogio = window.setInterval(() => {
      const el = box.querySelector<HTMLElement>('[data-dp-espera]');
      if (el) el.textContent = `${Math.floor((Date.now() - desde) / 1000)}s`;
    }, 1000);
    void bater();
  };
  const criarSala = async () => {
    fb('Criando a sala…');
    const r = await createDuplasRoom();
    if (!alive) return;
    if (r.ok) return void (location.hash = `#/duplas/${r.data.code}`);
    fb(`<span class="bad">${esc(r.status === 0 ? 'Sem conexão com o servidor agora.' : cap(r.error) + '.')}</span>`);
  };
  function wire() {
    box.querySelector('[data-dp-solo]')?.addEventListener('click', () => buscar(null));
    box.querySelector('[data-dp-cancelar]')?.addEventListener('click', () => {
      parar();
      desenhaFila();
    });
    box.querySelectorAll<HTMLButtonElement>('[data-dp-com]').forEach((b) =>
      b.addEventListener('click', async () => {
        const nick = b.dataset.dpCom!;
        b.disabled = true;
        // O amigo recebe o convite na barra de amigos; ao aceitar, ele entra na fila apontando para você.
        const c = await inviteFriend(nick, '', 'fila2v2');
        if (!alive) return;
        if (!c.ok) {
          b.disabled = false;
          return fb(`<span class="bad">${esc(cap(c.error))}.</span>`);
        }
        buscar(nick);
      }),
    );
    box.querySelector('[data-dp-sala]')?.addEventListener('click', () => void criarSala());
  }
  const abrir = async () => {
    o.meuNick = getAccount()?.nickname ?? '';
    box.innerHTML = hubDuplasHtml(o);
    wire();
    if (comAmigo) buscar(comAmigo);
    const [me, top, amigos] = await Promise.all([getDuplasMe(), getDuplasTop(), getFriends()]);
    if (!alive) return;
    if (me.status === 401) {
      forgetAccount();
      parar();
      return withAccount(box, '', 'Entrar', () => void abrir());
    }
    o.me = me.ok ? me.data : null;
    o.top = top.ok ? top.data : { minGames: 3, rows: [] };
    o.amigos = amigos.ok ? amigos.data.friends : [];
    const espera = box.querySelector<HTMLElement>('[data-dp-espera]')?.textContent;
    box.innerHTML = hubDuplasHtml(o);
    const novo = box.querySelector<HTMLElement>('[data-dp-espera]');
    if (novo && espera) novo.textContent = espera;
    wire();
  };
  withAccount(box, '', 'Entrar', () => void abrir());
  return () => {
    alive = false;
    parar();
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

  main.innerHTML = `<section class="card live dp"><div class="live-top"><p class="eyebrow">Competitivo · Duo (2v2)</p><span class="live-code">Sala <b>${esc(code)}</b></span><span class="live-conn" data-conn></span></div>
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
  // Loja de poderes: o mesmo modal do Duelo; a sacanagem de cada um vai para o adversário da frente.
  const paranoia = criarParanoia(() => el);
  /** Contagem grande ("3", "2", "1", "GO!") antes de cada rodada, como no Duelo. */
  const cd = criarContagem(() => el);
  const loja = criarLojaUi({ root: () => el, move: (m) => send({ t: 'move', m }), oppNome: () => v?.players[rivalDe(v.you)]?.nickname ?? 'adversário', duo: true });
  const key = (s: Vista) => {
    const g = s.game;
    const base = `${s.phase}|${s.matchNo}|${s.players.map((p) => `${p.nickname}${p.ready ? 1 : 0}${p.connected ? 1 : 0}`).join()}|${s.rematch.join()}|${(s.out ?? []).join()}|${desistindo}|${convidados.join()}|${amigos.filter((f) => f.online).length}`;
    return g && s.phase === 'playing' ? `${base}|${g.round}|${g.revealUntil !== null}|${g.atual?.palpitou[s.you] ? 1 : 0}|${g.atual?.parceiro ? 1 : 0}|${mapaEscolhido}|${g.fora.join()}` : base;
  };

  function jogoHtml(s: Vista, g: DuplasView): string {
    if (rodada !== g.round) {
      // Rodada nova na tela (não ao reabrir a página no meio de uma): "GO!".
      if (g.atual && g.revealUntil === null && (rodada !== -1 || g.round === 0)) cd.mostrar('GO!');
      rodada = g.round;
      loja.novaRodada();
      paranoia.zerar();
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
      const nomes = [0, 1, 2, 3].map((seat) => esc(s.players[seat]?.nickname ?? '?'));
      const fim = g.vida[0] <= 0 || g.vida[1] <= 0;
      return `<div class="mapas live-mapas duelo">${placarDuplasHtml(s, g, r)}${resultadoDuplasHtml(r, minha)}${g.loja && !fim && !fora ? lojaSecaoHtml() : ''}${comprasDuplasHtml(r.caos, nomes, eu, true)}${avisoOcultoHtml(g, g.vida[0] <= 0 || g.vida[1] <= 0)}
        <div class="mp-jogo"><div class="mp-pista">${pistaHtml(r.foto ? { mapa: r.mapa, foto: r.foto, det: r.det, autor: r.autor } : { mapa: r.mapa, nome: r.nome, nomePt: r.nomePt })}</div>
          <div class="mp-lado"><p class="mp-mapa">Mapa: <b>${esc(mapa.nome)}</b></p>${minimapaHtml(mapa, urlAsset(mapa.minimapa))}
            <div class="mp-acoes">${revelaDuplasHtml(esc(nomeExibido(r)), esc(mapa.nome), r, nomes, eu)}</div>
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
          <div class="mp-acoes"><button class="btn primary big mp-confirmar" data-dp-pin disabled>Clique no minimapa</button></div>${
            g.rascunhos ? `<p class="fine mp-vale-marcado">Não precisa confirmar: se o tempo acabar, vale o ponto marcado. Quando os dois da dupla confirmam, a outra tem só ${APRESSA_MS / 1000} s.</p>` : ''
          }`;
    // A sacanagem que eu sofro nesta rodada: só CSS, no bloco da minha foto.
    const caosAttr = caosAttrHtml(g.caos?.[eu]?.debuff, g.roundStart - offset);
    return `<div class="mapas live-mapas duelo">${placarDuplasHtml(s, g, null)}${comprasDuplasHtml(g.caos, [0, 1, 2, 3].map((seat) => esc(s.players[seat]?.nickname ?? '?')), eu)}${avisoOcultoHtml(g)}
      <div class="mp-jogo"><div class="mp-pista"><div${caosAttr}>${pistaHtml(a, { ...REGRAS_DUELO, nome: 'Detalhe', zoom: a.zoom }, g.sal)}</div>
          <div class="mp-tempo"><span class="mp-tempo-barra"><span data-dp-bar></span></span></div>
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
    loja.wire(g);
    paranoia.aplicar();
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
    const fixas: Marca[] = par ? [{ p: { x: par[0], y: par[1] }, tipo: 'parceiro', rotulo: s.players[parceiroDe(s.you)]?.nickname ?? 'Parceiro' }] : [];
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
    // O ponto marcado vai para o servidor mesmo sem confirmar: se o tempo acabar, é ele que vale.
    const rascunho = rascunhoAdiado(() => {
      if (!g.rascunhos || !palpite || enviando || ja || (a.oculto && !mapaEscolhido)) return;
      send({ t: 'move', m: { t: 'pin', round: g.round, rascunho: true, p: a.oculto ? [palpite.x, palpite.y, mapaEscolhido] : [palpite.x, palpite.y] } });
    });
    mm = montarMinimapa(mmEl, {
      fixas,
      onPalpite: ja
        ? undefined
        : (p) => {
            palpite = p;
            rascunho();
            if (btn && !enviando) {
              btn.disabled = false;
              btn.textContent = 'Confirmar palpite';
            }
          },
      onConfirmar: enviar,
    });
    radarNoMinimapa(mmEl, a.regiao);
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
      // O boneco de quem venceu (os dois da dupla) bem grande na tela, uma vez por partida.
      if (v.result) {
        const w = v.result.winner;
        const dupla = (t: number) => [t * 2, t * 2 + 1].map((s) => ({ nick: v!.players[s]?.nickname ?? '?', avatar: v!.avatars?.[s] ?? null, pixel: v!.pixels?.[s] ?? null }));
        const minha = duplaDe(v.you);
        mostrarVitoria(`${v.code}:${v.matchNo}:${v.result.endedAt}`, {
          vencedores: w === null ? [] : dupla(w),
          empatados: [...dupla(minha), ...dupla(1 - minha)],
          voce: w === minha,
          perdeu: w !== null && w !== minha,
        });
      }
      el.querySelector('[data-dp-revanche]')?.addEventListener('click', () => send({ t: 'rematch' }));
      // Partida da fila: mostra quanto o rating das duplas mudou (o servidor grava logo depois do fim).
      const dEl = el.querySelector<HTMLElement>('[data-dp-delta]');
      const fim = v.result?.endedAt ?? 0;
      const buscar = async (tentativa: number) => {
        const r = await getDuplasMe();
        if (!alive || !dEl?.isConnected) return;
        const m = r.ok ? r.data.matches.find((x) => Math.abs(x.at - fim) < 5000) : undefined;
        if (r.ok && m) dEl.innerHTML = deltaHtml(m.delta, r.data);
        else if (tentativa < 4) window.setTimeout(() => void buscar(tentativa + 1), 1500);
      };
      if (dEl) void buscar(0);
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
    loja.atualizar(g, now);
    const next = el.querySelector<HTMLElement>('[data-dp-next]');
    if (next && g.revealUntil !== null) {
      next.textContent = `${Math.max(0, Math.ceil((g.revealUntil - now) / 1000))}s`;
      // No placar, o relógio (apagado) conta para a próxima rodada.
      const espera = el.querySelector<HTMLElement>('[data-du-rel]');
      if (espera) espera.textContent = relogio(g.revealUntil - now);
      espera?.closest('.sb-meio')?.classList.add('sb-meio-espera');
      // Últimos 3 s antes da próxima rodada (depois da loja, que fecha antes): 3, 2, 1 por cima da tela.
      const n = Math.ceil((g.revealUntil - now) / 1000);
      if (n >= 1 && n <= 3 && g.vida[0] > 0 && g.vida[1] > 0) cd.mostrar(String(n));
      if (g.revealUntil - now <= -1500) pedir();
    }
    const bar = el.querySelector<HTMLElement>('[data-dp-bar]');
    const rel = el.querySelector<HTMLElement>('[data-du-rel]');
    if (!bar || !rel || !g.atual || g.revealUntil !== null) return;
    const left = Math.max(0, g.roundEnd - now);
    bar.style.width = `${Math.min(100, (left / RODADA_DUELO_MS) * 100)}%`;
    rel.textContent = relogio(left);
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
    bar.closest('.mp-tempo')?.classList.toggle('mp-tempo-fim', left < APRESSA_MS || pressa);
    rel.closest('.sb-meio')?.classList.toggle('sb-meio-fim', left < APRESSA_MS || pressa);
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
    if (s === 'encerrada') limparJogoRolando(code);
    if (s === 'encerrada') fail(`<h1>Sala encerrada</h1><p class="lead">${esc(detail ?? 'A sala não está mais disponível.')}</p>`);
  }

  function onMessage(m: Msg) {
    if (m.t === 'state') {
      v = m;
      offset = m.serverNow - Date.now();
      setEstadoPresenca('partida', null, !!m.ranked);
      if (m.phase === 'playing' || m.phase === 'ready') marcarJogoRolando({ code, href: `#/duplas/${code}`, rotulo: m.ranked ? 'Duo competitivo' : 'Duo' });
      else if (m.phase === 'finished') limparJogoRolando(code);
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
          return withAccount(el, '<p class="rk-title">👥 Você foi chamado para uma partida <b>Duo (2v2)</b>!</p>', 'Entrar na sala', () => void start());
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

  withAccount(el, '<p class="rk-title">👥 Você foi chamado para uma partida <b>Duo (2v2)</b>!</p><p class="muted">Cada dupla tem uma vida só e vale o melhor palpite.</p>', 'Entrar na sala', () => void start());

  return () => {
    alive = false;
    window.clearInterval(timer);
    conn?.close();
    mm?.destroy();
    paranoia.destroy();
    cd.destroy();
  };
}
