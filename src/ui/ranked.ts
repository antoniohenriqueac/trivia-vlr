import { isOwner } from './numeros';
import { APRESSA_MS, CAOS_NO_COMPETITIVO, VIDA_INICIAL } from '../game/duelo';
import { formatPoints } from '../game/scoring';
import { getAccount, onlineEnabled } from '../online/api';
import {
  LIGAS,
  classeLiga,
  fmtAteVirada,
  fmtQuando,
  getLeagueBoard,
  getRankedHistory,
  getRankedMastery,
  type RankedMastery,
  getRankedMe,
  getRankedTop,
  avatarHtml,
  hrefPerfil,
  type RankedTop,
  avisarVoltaDiscord,
  codigoDeLogin,
  discordLogin,
  discordPending,
  emblemaHtml,
  mensagemDiscord,
  type LeagueBoard,
  type LoginPendente,
  nomeLiga,
  ATRASO_FILA_MAX_MS,
  ATRASO_FILA_MIN_MS,
  atrasoDaFilaMs,
  modoLive,
  queueBeat,
  setModoLive,
  queueLeave,
  type RankedHistoryMatch,
  type RankedMe,
  type RankedOutcome,
  slugLiga,
} from '../online/ranked';
import { buscaJogadorHtml, wireBuscaJogador } from './busca-jogador';
import { esc } from './html';
import { withAccount } from './live';
import { confirmar } from './confirmar';
import { mostrarColocacao, mostrarVirada, pipsColocacaoHtml } from './ranked-fx';
import { abrirTrocaBorda } from './trocar-borda';
import { graficoRating } from './ranked-perfil';
import { bordasHtml, proximaBordaHtml } from './ranked-bordas';
import { setEstadoPresenca } from './amigos-barra';
import { rotacaoHtml } from './ranked-rotacao';
import { maestriaHtml } from './ranked-maestria';
import { MAPAS_NA_ROTACAO, TROCAS_POR_SEMANA } from '../game/rotacao';
import { PONTOS_CRAVADO } from '../game/maestria';
import { FIM_TEMPORADA, FUNDADOR_ATE, TEMPORADA_ATUAL, diaMesBR } from '../game/temporada';

/**
 * Telas do ranked:
 *   #/ranked                    painel do jogador (liga, pontos, forma recente), a fila e as abas
 *                               Grupo, Ranking, Histórico e Números
 *   #/ranked/discord/<motivo>   volta do login com Discord (mostra o resultado e vai para #/ranked)
 *
 * A partida em si é uma sala 1x1 (#/1x1/<código>) criada pela fila.
 */

const chips = (atual: number | null = null) =>
  `<ul class="ranked-ligas" aria-label="Ligas">${LIGAS.map((l, i) => `<li class="${classeLiga(i)}${i === atual ? ' liga-atual' : ''}">${emblemaHtml(i)}${l}</li>`).join('')}</ul>`;

type Aba = 'grupo' | 'bordas' | 'melhores' | 'historico' | 'numeros' | 'mapas';
const ABAS: [Aba, string][] = [
  ['grupo', 'Grupo'],
  ['melhores', 'Ranking'],
  ['historico', 'Histórico'],
  ['mapas', 'Mapas'],
  ['numeros', 'Números'],
  ['bordas', 'Bordas'],
];
/** Quantos aparecem na aba Melhores (o ranking completo fica em #/ranked/ligas). */
const TOP_MELHORES = 10;

const LETRA: Record<RankedOutcome, string> = { win: 'V', loss: 'D', draw: 'E' };
const NOME_RESULTADO: Record<RankedOutcome, string> = { win: 'Vitória', loss: 'Derrota', draw: 'Empate' };
const resHtml = (r: RankedOutcome) => `<i class="rk-res rk-res-${r}" title="${NOME_RESULTADO[r]}">${LETRA[r]}</i>`;

/** Como a partida acabou, do ponto de vista de quem olha o histórico. */
function motivoPartida(m: RankedHistoryMatch): string {
  switch (m.reason) {
    case 'vida':
      return m.outcome === 'win' ? 'Você zerou a vida do adversário.' : 'O adversário zerou a sua vida.';
    case 'pontos':
    case 'tempo':
      return 'As rodadas acabaram: venceu quem tinha mais vida.';
    case 'abandono':
      return m.outcome === 'win' ? 'O adversário saiu da partida.' : 'Você saiu da partida.';
    case 'desistencia':
      return m.outcome === 'win' ? 'O adversário desistiu.' : 'Você desistiu.';
    case 'abandono_duplo':
    case 'desistencia_dupla':
      return 'Os dois saíram da partida.';
    case 'empate':
      return 'Empate.';
    default:
      return '';
  }
}

const sinal = (n: number) => (n > 0 ? `+${formatPoints(n)}` : `−${formatPoints(-n)}`);

const ligasLink = () => `<p class="rk-ligas-link"><a class="btn" href="#/ranked/ligas">🏆 Ranking de cada liga →</a></p>`;

const regrasLista = () => `
  <ul>
    <li><b>A partida</b> é um Duelo de Mapas: cada um começa com ${formatPoints(VIDA_INICIAL)} de vida. Os dois veem o mesmo lugar e marcam no minimapa;
      quem chega mais perto tira vida do outro: a diferença de pontos — ou a de distância, quando os dois ficam longe — × o multiplicador.
      Quem não palpita conta como o mais longe possível. <b>Mesmos pontos é empate:</b> ninguém perde vida (1.000 × 1.000 não vira dano por 1 px).</li>
    <li><b>Pressa:</b> quem palpita primeiro deixa só ${APRESSA_MS / 1000} s para o outro.</li>
    <li><b>Multiplicador:</b> cresce a cada rodada seguida que você vence e nas rodadas finais. A partida só acaba quando a vida de alguém zera.</li>
    ${!CAOS_NO_COMPETITIVO ? '' : `<li><b>🛒 Loja de poderes (em toda partida, em qualquer liga):</b> cada rodada rende créditos (quem perde a rodada ganha um bônus). Entre as rodadas abre a
      <b>fase de compra</b>, com contador: dá para comprar uma <b>vantagem</b> para você (Escudo: metade do dano se perder; Crítico: dano ×1,5 se vencer; Radar: um círculo no minimapa com o lugar certo dentro;
      Limpeza: anula a sacanagem) e uma <b>sacanagem</b> para a foto do adversário (preto e branco, espelhada, de ponta-cabeça, borrão, smoke, flash, piscada ou paranoia).
      Ninguém vê a compra do outro até a rodada abrir, e ela vale só para aquela rodada. O Radar não é vendido nas rodadas de mapa escondido.</li>`}
    <li><b>Mapas da semana:</b> as partidas da fila sorteiam fotos de ${MAPAS_NA_ROTACAO} mapas por semana. Toda virada saem ${TROCAS_POR_SEMANA} e entram ${TROCAS_POR_SEMANA}; o painel mostra quais. No mapa escondido (rodada 10 em diante) pode cair qualquer mapa.</li>
    <li><b>Maestria:</b> acertar em cheio (${formatPoints(PONTOS_CRAVADO)} pontos) numa rodada de uma partida da fila <b>crava</b> aquele lugar. A aba Mapas conta quantos lugares de cada mapa você já cravou.</li>
    <li><b>Colocação:</b> as 3 primeiras partidas definem a sua liga inicial (de Ferro I a Ouro I).</li>
    <li><b>Semana:</b> cada liga é dividida em grupos de até 20 (as três divisões da liga jogam juntas). Vitória vale 25 pontos (+5 por liga que o adversário estiver acima), derrota tira 10.
      Só as 3 primeiras partidas da semana contra o mesmo adversário valem pontos.</li>
    <li><b>Divisões:</b> cada liga tem os níveis I, II e III (Ouro I, Ouro II, Ouro III). Depois do III vem o I da liga de cima. O Radiante é um nível só.</li>
    <li><b>Virada (domingo para segunda, 00h00 de Brasília):</b> em cada grupo, os 2 primeiros sobem <b>duas divisões</b>, o 3º, o 4º e o 5º sobem uma
      (com pelo menos 5 partidas na semana) e os 2 últimos caem uma. Grupos pequenos têm menos vagas. Quem não joga nenhuma partida competitiva na semana cai uma divisão.</li>
    <li><b>Rating:</b> a partir do Ouro você vê o seu rating (a medida do seu nível, que sobe e desce a cada partida) e entra no ranking global do competitivo.</li>
    <li><b>Temporada ${TEMPORADA_ATUAL}:</b> termina em ${diaMesBR(FIM_TEMPORADA)}/2027. O elo que você tiver nessa hora fica gravado no perfil.</li>
    <li><b>Selos:</b> quem terminar a colocação até ${diaMesBR(FUNDADOR_ATE)}/2027 ganha o selo <b>Fundador</b>. O primeiro jogador a chegar a cada liga, da Platina ao Radiante, ganha o selo “1º da liga” para sempre.</li>
    <li>Sair da partida (mais de 2 min fora) ou desistir conta como derrota. Enquanto estiver fora, cada rodada sem palpite tira vida.</li>
  </ul>`;
/** O aviso da novidade, no topo da tela do competitivo: toda partida agora tem a loja de poderes. */
export function avisoCaosHtml(_liga?: number | null): string {
  if (!CAOS_NO_COMPETITIVO) return '';
  return `<p class="rk-aviso rk-aviso-caos" role="note">🛒 <b>Novo: o competitivo agora tem loja de poderes, em qualquer liga.</b>
    Cada rodada rende créditos e, entre as rodadas, você compra uma vantagem para você e uma sacanagem para a foto do adversário.
    Dá para treinar no <a href="#/1x1/novo/mapas">Duelo caótico com um amigo</a>.</p>`;
}

const regrasHtml = () => `<details class="rk-regras"><summary>Como funciona o competitivo</summary>${regrasLista()}</details>`;

/** "Jogar de novo" no fim de uma partida competitiva (live.ts grava este aviso): a tela do competitivo já abre procurando adversário. */
const CHAVE_DE_NOVO = 'triviavlr:rk-de-novo';
const pediuFila = () => {
  try {
    const sim = sessionStorage.getItem(CHAVE_DE_NOVO) === '1';
    sessionStorage.removeItem(CHAVE_DE_NOVO);
    return sim;
  } catch {
    return false;
  }
};

export function mountRanked(main: HTMLElement, motivoDiscord?: string): () => void {
  let alive = true;
  let poll: number | undefined;
  let relogio: number | undefined;
  let buscando = false;
  /** Desliga a caixa "Procurar jogador" da tela anterior (ela é redesenhada junto). */
  let soltarBusca = () => {};
  let me: RankedMe | null = null;
  let aba: Aba = 'grupo';
  /** Histórico e ranking da liga: carregados só quando a aba abre. `'erro'` = falhou (a aba oferece tentar de novo). */
  let historico: RankedHistoryMatch[] | 'erro' | null = null;
  let board: LeagueBoard | 'erro' | null = null;
  /** Maestria por mapa (aba Mapas). */
  let maestria: RankedMastery | 'erro' | null = null;
  /** Ranking global por rating (aba Melhores); vazio = ninguém com rating visível ainda (a aba mostra a liga). */
  let top: RankedTop | null = null;
  /** O Discord já era de outra conta: código para entrar nela (e, se quiser, juntar o histórico). */
  let entrar = codigoDeLogin(motivoDiscord);
  let pendente: LoginPendente | null = null;
  let aviso = motivoDiscord && !entrar ? mensagemDiscord(motivoDiscord) : null;
  // A volta do Discord não fica no endereço (recarregar não repete o aviso).
  if (motivoDiscord) history.replaceState(null, '', '#/ranked');

  const sairDaFila = () => {
    window.clearTimeout(poll);
    if (buscando) {
      void queueLeave();
      setEstadoPresenca('online');
    }
    buscando = false;
  };

  const casca = (corpo: string) => `<section class="card ranked">
      <p class="eyebrow">Competitivo · Duelo de Mapas</p>
      ${aviso ? `<p class="rk-aviso ${aviso.ok ? 'rk-aviso-ok' : 'rk-aviso-erro'}" role="status">${esc(aviso.text)}</p>` : ''}
      ${corpo}
    </section>`;

  const emBreve = () =>
    casca(`<h1>🏅 Competitivo em breve</h1>
      <p class="lead">O competitivo está quase pronto: Duelo de Mapas valendo liga, com virada toda semana.</p>
      ${chips()}${regrasHtml()}
      <div class="hero-actions"><a class="btn primary" href="#/1x1/novo/duelo">Treinar o Duelo no 1x1</a><a class="btn" href="#/">Jogos</a></div>`);

  if (!onlineEnabled()) {
    main.innerHTML = emBreve();
    return () => {};
  }

  /** Com foto: a foto grande com o brasão da liga no canto. Sem foto: só o brasão. */
  /** O retrato do painel; o lápis no canto abre a troca de borda sem ir até "Minha conta". */
  const retratoHtml = (m: RankedMe, nick: string) =>
    m.avatar
      ? `<div class="rk-retrato">${avatarHtml(m.avatar, nick, 'rk-retrato-foto')}${emblemaHtml(m.league, 'rk-retrato-brasao', m.division)}<button type="button" class="conta-lapis rk-retrato-lapis" data-rk-trocar-borda aria-haspopup="dialog" aria-label="Trocar a borda" title="Trocar a borda"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" /></svg></button></div>`
      : emblemaHtml(m.league, 'rk-brasao', m.division);

  /** Jogador numa tabela: foto pequena (ou inicial) e o apelido, com link para o perfil. */
  const jogadorHtml = (nick: string, avatar: string | null | undefined, eu: boolean) =>
    `<a class="rk-jog" href="${hrefPerfil(nick)}">${avatarHtml(avatar, nick)}<span>${esc(nick)}</span></a>${eu ? ' <span class="you">você</span>' : ''}`;

  /** Painel do jogador: brasão, apelido, liga (ou a colocação), pontos da semana e posição no grupo. */
  function perfilHtml(m: RankedMe, nick: string): string {
    if (m.league === null) {
      const falta = m.placement.total - m.placement.played;
      return `<div class="rk-perfil rk-colocacao">
          ${retratoHtml(m, nick)}
          <p class="rk-perfil-nick"><a href="${hrefPerfil(nick)}">${esc(nick)}</a></p>
          <p class="rk-perfil-liga">Colocação <small>${m.placement.played} de ${m.placement.total}</small></p>
          ${pipsColocacaoHtml(m)}
          <p class="rk-perfil-sub">${falta === 1 ? 'Falta 1 partida' : `Faltam ${falta} partidas`} para descobrir a sua liga.</p>
          <p class="rk-perfil-semana">Semana termina em <b data-rk-virada>${fmtAteVirada(m.week.endsAt - Date.now())}</b></p>
          ${proximaBordaHtml(m, nick)}
        </div>`;
    }
    const eu = m.group?.rows.find((r) => r.me);
    return `<div class="rk-perfil ${classeLiga(m.league)}">
        ${retratoHtml(m, nick)}
        <p class="rk-perfil-nick"><a href="${hrefPerfil(nick)}">${esc(nick)}</a></p>
        <p class="rk-perfil-liga">${esc(nomeLiga(m.league, m.division))}${m.rating ? ` <small title="Rating">${formatPoints(m.rating.value)}</small>` : ''}</p>
        ${
          m.entry
            ? `<p class="rk-perfil-sub">Esta semana: <b>${formatPoints(m.entry.points)} pts</b>${eu && m.group ? ` · <b>${eu.rank}º</b> de ${m.group.rows.length}` : ''}</p>`
            : isOwner()
              ? '<p class="rk-perfil-sub">Conta do dono do site: joga o competitivo, mas fica fora dos grupos e dos rankings.</p>'
              : '<p class="rk-perfil-sub">Jogue uma partida para entrar num grupo desta semana.</p>'
        }
        <p class="rk-perfil-semana">Semana termina em <b data-rk-virada>${fmtAteVirada(m.week.endsAt - Date.now())}</b></p>
        ${proximaBordaHtml(m, nick)}
      </div>`;
  }

  /** Tira com os últimos resultados (o mais novo à direita). */
  const formaHtml = (m: RankedMe) =>
    m.form.length ? `<p class="rk-forma" aria-label="Últimos resultados, do mais antigo para o mais novo">${m.form.map(resHtml).join('')}</p>` : '';

  /** "Neste grupo de 3: sobe 1 (uma divisão) e ninguém cai": as vagas mudam com o tamanho do grupo. */
  function vagasHtml(n: number, v?: { up: number; up2: number; down: number }): string {
    if (!v) return '';
    const s = (k: number) => (k === 1 ? '' : 'm');
    const uma = v.up - v.up2;
    const sobe = v.up2
      ? `${v.up2 === 1 ? 'o 1º sobe' : `os ${v.up2} primeiros sobem`} <b>duas divisões</b>${uma ? ` e ${uma === 1 ? 'o seguinte sobe' : `os ${uma} seguintes sobem`} uma` : ''}`
      : `${v.up === 1 ? 'só o 1º sobe' : `os ${v.up} primeiros sobem`} uma divisão`;
    const cai = v.down ? `${v.down === 1 ? 'o último cai' : `os ${v.down} últimos cae${s(v.down)}`} uma` : 'ninguém cai';
    return `<p class="fine rk-vagas">Neste grupo de <b>${n}</b>: ${sobe}; ${cai}. As vagas aumentam conforme o grupo enche (até 20).</p>`;
  }

  function grupoHtml(m: RankedMe): string {
    if (!m.group)
      return `<p class="muted rk-vazia">${
        m.league === null
          ? 'Os grupos da semana começam depois das partidas de colocação.'
          : isOwner()
            ? 'A conta do dono do site não entra em grupo nem aparece nos rankings do competitivo. As suas partidas valem normalmente para os adversários.'
            : 'Você ainda não está num grupo nesta semana. Jogue uma partida competitiva para entrar.'
      }</p>
      <p class="fine rk-vazia-oque">O competitivo roda por semana, de segunda a domingo: o grupo é a sua disputa da semana, você e até 19 jogadores da mesma liga somando pontos. Na virada (domingo para segunda, 00h00 de Brasília), os primeiros sobem de divisão, os últimos caem e os grupos recomeçam.</p>`;
    const g = m.group;
    const ultimoSobe = g.rows.reduce((acc, r, i) => (r.zone === 'sobe' ? i : acc), -1);
    const ultimoDupla = g.rows.reduce((acc, r, i) => (r.zone === 'sobe2' ? i : acc), -1);
    const primeiroCai = g.rows.findIndex((r) => r.zone === 'cai');
    const faixa = (cls: string, txt: string) => `<tr class="rk-faixa ${cls}"><td colspan="5"><span>${txt}</span></td></tr>`;
    const linhas = g.rows
      .map(
        (r, i) => `${i === primeiroCai ? faixa('rk-faixa-cai', '▼ Caem uma divisão') : ''}<tr class="${r.me ? 'rk-eu ' : ''}${r.zone ? `rk-zona-${r.zone === 'sobe2' ? 'sobe rk-zona-sobe2' : r.zone}` : ''}">
          <td class="rk-pos">${r.rank}</td>
          <td class="rk-nick">${jogadorHtml(r.nickname, r.avatar, r.me)}</td>
          <td class="rk-num rk-liga-col">${emblemaHtml(g.league, '', r.division ?? 1)}</td>
          <td class="rk-num rk-col-partidas">${r.games}</td>
          <td class="rk-num"><b>${formatPoints(r.points)}</b></td></tr>${i === ultimoDupla ? faixa('rk-faixa-sobe rk-faixa-sobe2', '▲▲ Sobem duas divisões') : ''}${
            i === ultimoSobe ? faixa('rk-faixa-sobe', '▲ Sobem uma divisão') : ''
          }`,
      )
      .join('');
    return `<div class="rk-aba-topo"><h2>${emblemaHtml(g.league)} Grupo ${esc(nomeLiga(g.league))}</h2>
        <span>Termina em <b data-rk-virada>${fmtAteVirada(m.week.endsAt - Date.now())}</b></span></div>
      <div class="rk-tabela-wrap rk-rolagem"><table class="rk-tabela"><thead><tr><th>#</th><th>Jogador</th><th class="rk-num" title="Divisão de cada um">Nível</th><th class="rk-num rk-col-partidas">Partidas</th><th class="rk-num">Pontos</th></tr></thead>
        <tbody>${linhas}</tbody></table></div>
      ${vagasHtml(g.rows.length, g.slots)}
      <p class="fine">Para subir é preciso ter ${m.week.minGamesToPromote} partidas na semana. Da divisão 3, quem sobe vai para a liga de cima.</p>`;
  }

  function melhoresHtml(_m: RankedMe): string {
    if (board === null && top === null) return '<p class="muted">Carregando o ranking…</p>';
    if (board === 'erro') return `<p class="muted">Não deu para carregar o ranking agora.</p><button class="btn" data-act="rk-aba-retry">Tentar de novo</button>`;
    const eu = getAccount()?.nickname;
    // Ranking global: por rating, entre quem já tem o rating visível.
    if (top?.rows.length) {
      const linhas = top.rows
        .map(
          (r) => `<tr class="${r.nickname === eu ? 'rk-eu' : ''}">
          <td class="rk-pos">${r.rank}º</td>
          <td class="rk-nick">${jogadorHtml(r.nickname, r.avatar, r.nickname === eu)}</td>
          <td class="rk-num rk-liga-col">${emblemaHtml(r.league, '', r.division)}</td>
          <td class="rk-num"><b>${formatPoints(r.rating)}</b></td></tr>`,
        )
        .join('');
      return `<div class="rk-aba-topo rk-ligas-topo"><h2>Melhores do competitivo</h2><a class="btn small" href="#/ranked/ligas">🏅 Ranking completo, liga por liga →</a></div>
        <p class="muted rk-aba-sub">Por rating, de ${esc(nomeLiga(top.visibleFrom))} para cima.</p>
        <div class="rk-tabela-wrap rk-rolagem"><table class="rk-tabela"><thead><tr><th>#</th><th>Jogador</th><th class="rk-num">Liga</th><th class="rk-num">Rating</th></tr></thead>
          <tbody>${linhas}</tbody></table></div>`;
    }
    // Ninguém com rating visível ainda: todas as ligas juntas, da mais alta para a mais baixa.
    if (top?.all?.length) {
      const linhas = top.all
        .map(
          (r) => `<tr class="${r.nickname === eu ? 'rk-eu' : ''}">
          <td class="rk-pos">${r.rank}º</td>
          <td class="rk-nick">${jogadorHtml(r.nickname, r.avatar, r.nickname === eu)}</td>
          <td class="rk-num rk-liga-col" title="${esc(nomeLiga(r.league))}">${emblemaHtml(r.league, '', r.division)}</td>
          <td class="rk-num rk-col-partidas">${r.wins}/${r.games}</td>
          <td class="rk-num"><b>${formatPoints(r.points)}</b></td></tr>`,
        )
        .join('');
      return `<div class="rk-aba-topo rk-ligas-topo"><h2>Ranking geral</h2><a class="btn small" href="#/ranked/ligas">🏅 Ranking completo, liga por liga →</a></div>
        <p class="muted rk-aba-sub">Todas as ligas juntas: primeiro quem está na liga mais alta e, na mesma divisão, quem fez mais pontos nesta semana.</p>
        <div class="rk-tabela-wrap rk-rolagem"><table class="rk-tabela"><thead><tr><th>#</th><th>Jogador</th><th class="rk-num">Liga</th><th class="rk-num rk-col-partidas">Vitórias / Partidas</th><th class="rk-num">Pontos</th></tr></thead>
          <tbody>${linhas}</tbody></table></div>
        <p class="fine">Quando houver jogadores de ${esc(nomeLiga(top.visibleFrom))} para cima, este ranking passa a ser por rating, só entre eles.</p>`;
    }
    if (board === null) return '<p class="muted">Carregando o ranking…</p>';
    const b = board;
    const linhas = b.rows
      .slice(0, TOP_MELHORES)
      .map(
        (r) => `<tr class="${r.nickname === eu ? 'rk-eu' : ''}">
          <td class="rk-pos">${r.rank}º</td>
          <td class="rk-nick">${jogadorHtml(r.nickname, r.avatar, r.nickname === eu)}</td>
          <td class="rk-num">${r.wins}/${r.games}</td>
          <td class="rk-num"><b>${formatPoints(r.points)}</b></td></tr>`,
      )
      .join('');
    return `<div class="rk-aba-topo rk-ligas-topo"><h2>${emblemaHtml(b.league)} Melhores do ${esc(nomeLiga(b.league))}</h2>
        <a class="btn small" href="#/ranked/ligas/${slugLiga(b.league)}">🏅 Ranking completo, liga por liga →</a></div>
      ${
        b.rows.length
          ? `<div class="rk-tabela-wrap"><table class="rk-tabela"><thead><tr><th>#</th><th>Jogador</th><th class="rk-num" title="Vitórias / partidas na semana">V/P</th><th class="rk-num">Pontos</th></tr></thead>
              <tbody>${linhas}</tbody></table></div>`
          : '<p class="muted rk-vazia">Ninguém nesta liga ainda.</p>'
      }
      <p class="fine">O ranking global por rating aparece quando houver jogadores de ${esc(nomeLiga(top?.visibleFrom ?? 3))} para cima.</p>`;
  }

  function partidaHtml(p: RankedHistoryMatch): string {
    const rodadas = p.rounds
      .map((r, i) => {
        const selo = r.kind === 'nome' ? 'só o nome' : r.hidden ? 'mapa oculto' : r.zoom ? 'detalhe' : '';
        const lugar = r.place ? `${r.map ? `${esc(r.map)} · ` : ''}${esc(r.place)}` : 'Lugar fora do jogo';
        const dano =
          r.target === null
            ? '<span class="muted">—</span>'
            : `<span class="${r.target === 'opp' ? 'rk-dano-bom' : 'rk-dano-ruim'}">−${formatPoints(r.damage)} ${r.target === 'opp' ? 'nele' : 'em você'}</span>`;
        return `<tr><td class="rk-pos">${i + 1}</td>
          <td class="rk-nick">${lugar}${selo ? ` <small class="rk-selo">${selo}</small>` : ''}</td>
          <td class="rk-num${r.me > r.opp ? ' rk-melhor' : ''}">${formatPoints(r.me)}</td>
          <td class="rk-num${r.opp > r.me ? ' rk-melhor' : ''}">${formatPoints(r.opp)}</td>
          <td class="rk-num">${dano}</td></tr>`;
      })
      .join('');
    const vida = p.life ? `Vida final: você <b>${formatPoints(p.life.me)}</b> · ${esc(p.opponent)} <b>${formatPoints(p.life.opp)}</b>.` : '';
    return `<details class="rk-partida">
        <summary>${resHtml(p.outcome)}
          <span class="rk-partida-adv">contra ${avatarHtml(p.opponentAvatar ?? null, p.opponent, 'rk-mini-foto')}<b>${esc(p.opponent)}</b></span>
          ${p.points ? `<span class="rk-partida-pts ${p.points > 0 ? 'rk-dano-bom' : 'rk-dano-ruim'}">${sinal(p.points)} pts</span>` : ''}
          ${p.delta ? `<span class="rk-partida-pts rk-partida-rating ${p.delta > 0 ? 'rk-dano-bom' : 'rk-dano-ruim'}" title="Variação do rating">${sinal(p.delta)} rating</span>` : ''}
          <span class="rk-partida-quando">${esc(fmtQuando(p.at))}</span></summary>
        <p class="muted">${[motivoPartida(p), vida].filter(Boolean).join(' ')}</p>
        ${
          rodadas
            ? `<div class="rk-tabela-wrap"><table class="rk-tabela rk-rodadas"><thead><tr><th>#</th><th>Lugar</th><th class="rk-num">Você</th><th class="rk-num">Adv.</th><th class="rk-num">Dano</th></tr></thead>
                <tbody>${rodadas}</tbody></table></div>`
            : '<p class="muted">Nenhuma rodada foi jogada.</p>'
        }
        ${p.rounds.length ? `<p class="rk-partida-ver"><a class="btn small" href="#/ranked/partida/${encodeURIComponent(p.matchId)}">Ver a partida no mapa</a><a class="btn small primary" href="#/ranked/partida/${encodeURIComponent(p.matchId)}/replay">▶ Replay</a></p>` : ''}
      </details>`;
  }

  function historicoHtml(): string {
    if (historico === null) return '<p class="muted">Carregando as suas partidas…</p>';
    if (historico === 'erro') return `<p class="muted">Não deu para carregar o histórico agora.</p><button class="btn" data-act="rk-aba-retry">Tentar de novo</button>`;
    if (!historico.length) return '<p class="muted rk-vazia">As suas partidas competitivas vão aparecer aqui.</p>';
    return `<div class="rk-partidas rk-rolagem">${historico.map(partidaHtml).join('')}</div><p class="fine">Toque numa partida para ver rodada a rodada, rever no mapa ou assistir ao replay.</p>`;
  }

  function numerosHtml(m: RankedMe): string {
    const r = m.record;
    const taxa = r.games ? Math.round((100 * r.wins) / r.games) : 0;
    const stat = (v: string, rot: string) => `<div class="stat"><b>${v}</b><span>${rot}</span></div>`;
    return `<div class="stat-grid rk-numeros">
        ${stat(formatPoints(r.games), 'Partidas')}
        ${stat(`${taxa}%`, 'Taxa de vitória')}
        ${stat(r.draws ? `${r.wins} / ${r.losses} / ${r.draws}` : `${r.wins} / ${r.losses}`, r.draws ? 'V / D / E' : 'V / D')}
        ${stat(m.entry ? formatPoints(m.entry.points) : '–', 'Pontos nesta semana')}
        ${stat(String(m.streak.current), 'Sequência de vitórias')}
        ${stat(String(m.streak.best), 'Melhor sequência')}
      </div>
      ${
        m.rating
          ? `<div class="rk-rating"><div class="rk-rating-num"><b>${formatPoints(m.rating.value)}</b><span>Rating</span><small>pico ${formatPoints(m.rating.peak)}</small></div>${graficoRating(m.rating.series)}</div>`
          : `<p class="fine rk-rating-aviso">O seu rating e o gráfico das últimas partidas aparecem a partir do ${esc(nomeLiga(m.ratingVisibleFrom ?? 3))}.</p>`
      }`;
  }

  const abasHtml = () =>
    `<nav class="rk-seletor" aria-label="Seções do competitivo">${ABAS.map(
      ([id, rot]) => `<button type="button" data-rk-tab="${id}"${id === aba ? ' aria-current="page"' : ''}>${rot}</button>`,
    ).join('')}</nav>`;

  /** Aba Mapas: a maestria em cada mapa. */
  function mapasHtml(): string {
    if (maestria === null) return '<p class="muted">Carregando a sua maestria…</p>';
    if (maestria === 'erro') return `<p class="muted">Não deu para carregar a maestria agora.</p><button class="btn" data-act="rk-aba-retry">Tentar de novo</button>`;
    return `<div class="rk-aba-topo"><h2>🗺️ Maestria nos mapas</h2></div>${maestriaHtml(maestria)}`;
  }

  const abaHtml = (m: RankedMe) =>
    aba === 'grupo'
      ? grupoHtml(m)
      : aba === 'bordas'
        ? bordasHtml(m, getAccount()?.nickname ?? '')
      : aba === 'melhores'
        ? melhoresHtml(m)
        : aba === 'historico'
          ? historicoHtml()
          : aba === 'mapas'
            ? mapasHtml()
            : numerosHtml(m);

  /** Redesenha só o corpo da aba (a fila, acima, continua como está). */
  function drawAba() {
    const el = main.querySelector<HTMLElement>('[data-rk-aba]');
    if (!alive || !me || !el) return;
    main.querySelectorAll<HTMLElement>('[data-rk-tab]').forEach((b) => {
      if (b.dataset.rkTab === aba) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    el.innerHTML = abaHtml(me);
    el.querySelector('[data-act="rk-aba-retry"]')?.addEventListener('click', () => {
      if (aba === 'historico') historico = null;
      else if (aba === 'mapas') maestria = null;
      else {
        board = null;
        top = null;
      }
      drawAba();
      void carregarAba();
    });
  }

  /** Busca o que a aba aberta precisa e ainda não tem. */
  async function carregarAba() {
    if (!me) return;
    if (aba === 'historico' && historico === null) {
      const r = await getRankedHistory();
      if (!alive) return;
      historico = r.ok ? r.data.matches : 'erro';
      if (aba === 'historico') drawAba();
    } else if (aba === 'mapas' && maestria === null) {
      const r = await getRankedMastery();
      if (!alive) return;
      maestria = r.ok ? r.data : 'erro';
      if (aba === 'mapas') drawAba();
    } else if (aba === 'melhores' && board === null) {
      const t = await getRankedTop();
      if (!alive) return;
      top = t.ok ? t.data : { visibleFrom: me.ratingVisibleFrom ?? 3, rows: [] };
      if (top.rows.length || top.all?.length) {
        if (aba === 'melhores') drawAba();
        return;
      }
      // Servidor antigo (sem o ranking de todas as ligas): o ranking da liga do jogador (na colocação, a mais alta que tem gente).
      let r = await getLeagueBoard(me.league ?? LIGAS.length - 1);
      if (r.ok && me.league === null && r.data.total === 0) {
        const alta = r.data.counts.reduce((acc, n, i) => (n > 0 ? i : acc), -1);
        if (alta >= 0) r = await getLeagueBoard(alta);
      }
      if (!alive) return;
      board = r.ok ? r.data : 'erro';
      if (aba === 'melhores') drawAba();
    }
  }

  function wireAbas() {
    main.querySelector<HTMLButtonElement>('[data-rk-trocar-borda]')?.addEventListener('click', async () => {
      const acc = getAccount();
      // Trocou: busca o perfil de novo, para a foto do painel (e das tabelas) já vir com a borda nova.
      if (acc && (await abrirTrocaBorda(acc.nickname)) && alive) void load();
    });
    main.querySelectorAll<HTMLButtonElement>('[data-rk-tab]').forEach((b) =>
      b.addEventListener('click', () => {
        aba = b.dataset.rkTab as Aba;
        drawAba();
        void carregarAba();
      }),
    );
  }

  /** A conta só existe na chave deste navegador: limpar o navegador ou trocar de aparelho perde a liga. */
  const loginHtml = () => `<p class="rk-login-mini" role="note">Sua conta fica só neste navegador. <a href="#/conta">Vincule um login</a> para não perder a liga.</p>`;

  function filaHtml(): string {
    return buscando
      ? `<div class="rk-fila rk-fila-on" role="status" aria-live="polite">
          <p class="rk-fila-tit"><span class="rk-spin" aria-hidden="true"></span> Procurando adversário… <b data-rk-espera>0s</b></p>
          <p class="rk-fila-info" data-rk-fila-info>Deixe esta tela aberta: a partida abre sozinha.</p>
          <button class="btn" data-act="rk-cancelar">Cancelar</button>
        </div>`
      : `<div class="rk-fila"><button class="btn primary big" data-act="rk-buscar">Jogar competitivo</button>
          <div class="rk-fila-outros"><a class="btn small" href="#/1x1/novo/duelo">Treinar com amigo</a><a class="btn small" href="#/duplas">👥 Duo (2v2)</a></div>
          <label class="rk-modo-live" title="O adversário só vê o seu nome, a sua foto e a sua liga quando a partida começa, e você entra na fila com um delay sorteado de ${ATRASO_FILA_MIN_MS / 1000} a ${ATRASO_FILA_MAX_MS / 1000} s."><input type="checkbox" data-rk-modo-live${modoLive() ? ' checked' : ''} /> <span>🎥 <b>Estou em live</b> <small>esconde você do adversário e põe delay na fila</small></span></label>
          <p class="feedback" role="status" data-rk-fb></p></div>`;
  }

  function draw() {
    if (!alive) return;
    const acc = getAccount();
    if (!acc) {
      main.innerHTML = casca(`<h1>🏅 Competitivo</h1><p class="lead">Duelo de Mapas valendo liga, de Ferro a Radiante.</p>${avisoCaosHtml(null)}${chips()}<div data-rk-conta></div>${ligasLink()}${regrasHtml()}`);
      withAccount(main.querySelector<HTMLElement>('[data-rk-conta]')!, '', 'Criar conta', () => void load());
      return;
    }
    if (entrar && pendente) return drawEntrar(entrar, pendente);
    if (!me) {
      main.innerHTML = casca('<h1>🏅 Competitivo</h1><p class="muted">Carregando a sua situação…</p>');
      return;
    }
    if (!me.open) {
      main.innerHTML = emBreve();
      return;
    }
    // Duas colunas: o painel do jogador com o botão de jogar, e o cartão das abas.
    main.innerHTML = `<section class="ranked rk-tela" aria-label="Competitivo">
        ${aviso ? `<p class="rk-aviso ${aviso.ok ? 'rk-aviso-ok' : 'rk-aviso-erro'}" role="status">${esc(aviso.text)}</p>` : ''}
        ${me.suspendedUntil ? `<p class="rk-aviso rk-aviso-erro" role="status">⛔ Você está suspenso do competitivo até ${esc(new Date(me.suspendedUntil).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }))}, depois de uma denúncia revista pelo dono do site. O resto do site continua liberado.</p>` : ''}
        ${avisoCaosHtml(me.league)}
        <div class="rk-colunas">
          <aside class="card rk-lado">
            ${perfilHtml(me, acc.nickname)}
            <div data-rk-fila>${filaHtml()}</div>
            ${formaHtml(me)}
            ${rotacaoHtml(me.rotation)}
            ${me.hasLogin ? `` : `<div class="rk-lado-fim">${loginHtml()}</div>`}
          </aside>
          <div class="card rk-cartao">
            ${buscaJogadorHtml()}
            ${abasHtml()}
            <div class="rk-aba" data-rk-aba>${abaHtml(me)}</div>
          </div>
        </div>
        <details class="rk-regras"><summary>Como funciona o competitivo</summary>${chips(me.league)}${regrasLista()}</details>
      </section>`;
    wireFila();
    wireAbas();
    soltarBusca();
    soltarBusca = wireBuscaJogador(main);
    drawAba();
    void carregarAba();
    // Veio do "Jogar de novo": entra na fila sozinho (se o botão existe: sem suspensão, com Discord etc.).
    if (pediuFila() && !buscando) main.querySelector<HTMLButtonElement>('[data-act="rk-buscar"]')?.click();
  }

  /** Esse Discord já tem conta: entrar nela neste aparelho, levando ou não o histórico do apelido atual. */
  function drawEntrar(code: string, p: LoginPendente) {
    const tem = p.history > 0;
    main.innerHTML = casca(`<h1>🏅 Esse Discord já tem conta</h1>
      <p class="lead">O seu Discord está vinculado à conta <b>${esc(p.nickname)}</b>. Neste aparelho você está como <b>${esc(p.current)}</b>${
        tem ? `, com ${p.history} resultado${p.history === 1 ? '' : 's'} no ranking` : ''
      }.</p>
      <div class="rk-fila">
        ${tem ? `<button class="btn primary big" data-entrar="juntar">Entrar e juntar o histórico</button>` : ''}
        <button class="btn ${tem ? '' : 'primary big'}" data-entrar="so">${tem ? 'Só entrar' : `Entrar como ${esc(p.nickname)}`}</button>
        <button class="btn" data-entrar="nao">Agora não</button>
        <p class="feedback" role="status" data-rk-fb></p></div>
      ${
        tem
          ? `<p class="fine"><b>Juntar</b>: as diárias e os 1x1 de <b>${esc(p.current)}</b> passam para <b>${esc(p.nickname)}</b> e o apelido ${esc(p.current)} deixa de existir
              (não dá para desfazer). Onde as duas contas jogaram a mesma diária, vale a de ${esc(p.nickname)}.
              <b>Só entrar</b>: ${esc(p.current)} fica como está, mas sai deste aparelho — para voltar a ela, só com a chave de acesso (em <a href="#/conta">Conta</a>).
              Se este aparelho ou a conta ${esc(p.current)} não são seus, não junte.</p>`
          : ''
      }`);
    const fb = main.querySelector<HTMLElement>('[data-rk-fb]')!;
    main.querySelectorAll<HTMLButtonElement>('[data-entrar]').forEach((b) =>
      b.addEventListener('click', async () => {
        const modo = b.dataset.entrar;
        if (modo === 'nao') {
          entrar = pendente = null;
          return void load();
        }
        if (modo === 'juntar' && !(await confirmar(`Juntar o histórico de “${p.current}” em “${p.nickname}”? Não dá para desfazer.`, { ok: 'Juntar', perigo: true }))) return;
        if (!alive) return;
        main.querySelectorAll<HTMLButtonElement>('[data-entrar]').forEach((x) => (x.disabled = true));
        const r = await discordLogin(code, modo === 'juntar');
        if (!alive) return;
        if (!r.ok) {
          main.querySelectorAll<HTMLButtonElement>('[data-entrar]').forEach((x) => (x.disabled = false));
          fb.innerHTML = `<span class="bad">${esc(r.status === 0 ? 'Sem conexão com o servidor agora.' : r.error)}</span>`;
          return;
        }
        entrar = pendente = null;
        me = null;
        aviso = { ok: true, text: r.data.merged ? `Pronto: você entrou como ${r.data.nickname} e o histórico foi juntado.` : `Pronto: você entrou como ${r.data.nickname}.` };
        void load();
      }),
    );
  }

  function wireFila() {
    main.querySelector<HTMLInputElement>('[data-rk-modo-live]')?.addEventListener('change', (e) => setModoLive((e.currentTarget as HTMLInputElement).checked));
    main.querySelector('[data-act="rk-buscar"]')?.addEventListener('click', () => {
      buscando = true;
      aviso = null;
      setEstadoPresenca('fila');
      const desde = Date.now();
      main.querySelector<HTMLElement>('[data-rk-fila]')!.innerHTML = filaHtml();
      wireFila();
      const bater = async () => {
        if (!alive || !buscando) return;
        const r = await queueBeat();
        if (!alive || !buscando) return;
        if (!r.ok) {
          // 401/403 não se resolvem tentando de novo; o resto (rede, 429, 503) espera e tenta.
          if (r.status === 401 || r.status === 403) {
            buscando = false;
            main.querySelector<HTMLElement>('[data-rk-fila]')!.innerHTML = filaHtml();
            wireFila();
            main.querySelector<HTMLElement>('[data-rk-fb]')!.innerHTML = `<span class="bad">${esc(r.error)}</span>`;
            return;
          }
          poll = window.setTimeout(bater, 4000);
          return;
        }
        if (r.data.status === 'matched') {
          buscando = false; // a sala já existe: não sair da fila ao deixar esta tela
          location.hash = `#/1x1/${r.data.code}`;
          return;
        }
        const info = main.querySelector<HTMLElement>('[data-rk-fila-info]');
        if (info) info.textContent = r.data.inQueue > 1 ? 'Tem gente na fila: procurando um adversário do seu nível…' : 'Você é o único na fila agora. Deixe esta tela aberta: a partida abre sozinha.';
        poll = window.setTimeout(bater, r.data.pollMs);
      };
      window.clearInterval(relogio);
      relogio = window.setInterval(() => {
        const el = main.querySelector<HTMLElement>('[data-rk-espera]');
        if (el) el.textContent = `${Math.floor((Date.now() - desde) / 1000)}s`;
      }, 1000);
      // Em live: a busca de verdade começa depois de um atraso sorteado, para quem entra na fila junto com a
      // transmissão não cair contra o streamer. A tela já mostra "procurando" desde o clique.
      if (modoLive()) poll = window.setTimeout(bater, atrasoDaFilaMs());
      else void bater();
    });
    main.querySelector('[data-act="rk-cancelar"]')?.addEventListener('click', () => {
      sairDaFila();
      main.querySelector<HTMLElement>('[data-rk-fila]')!.innerHTML = filaHtml();
      wireFila();
    });
  }

  /** Esta é a aba que o Discord abriu: se a aba do Trivia ainda espera, ela trata o resultado e esta fecha. */
  async function voltaDoDiscord(motivo: string) {
    main.innerHTML = casca('<h1>🏅 Competitivo</h1><p class="muted">Voltando para o Trivia VLR…</p>');
    const outra = await avisarVoltaDiscord(motivo);
    if (!alive) return;
    if (!outra) return void load();
    window.close();
    // Se o navegador não deixou fechar:
    main.innerHTML = casca(`<h1>✅ Pronto!</h1>
      <p class="lead">Pode fechar esta aba: a outra aba do Trivia VLR já foi atualizada.</p>
      <button class="btn" data-act="rk-continuar">Continuar nesta aba</button>`);
    main.querySelector('[data-act="rk-continuar"]')!.addEventListener('click', () => void load());
  }

  async function load() {
    draw();
    if (!getAccount()) return;
    if (entrar && !pendente) {
      const p = await discordPending(entrar);
      if (!alive) return;
      if (p.ok) pendente = p.data;
      else {
        entrar = null;
        aviso = p.status === 0 ? mensagemDiscord('erro') : mensagemDiscord('expirou');
      }
    }
    const r = await getRankedMe();
    if (!alive) return;
    if (!r.ok) {
      main.innerHTML = casca(`<h1>🏅 Competitivo</h1><p class="muted">${esc(r.status === 0 ? 'Sem conexão com o servidor agora.' : r.error)}</p>
        <button class="btn primary" data-act="rk-retry">Tentar de novo</button>`);
      main.querySelector('[data-act="rk-retry"]')!.addEventListener('click', () => void load());
      return;
    }
    me = r.data;
    draw();
    // Primeira entrada depois da virada da semana: o brasão grande com o resultado.
    // Acabou a colocação e este aparelho ainda não mostrou a liga (fechou a partida antes): mostra agora.
    if (me.open && !buscando && !mostrarColocacao(me)) mostrarVirada(me);
  }

  if (motivoDiscord) void voltaDoDiscord(motivoDiscord);
  else void load();
  return () => {
    alive = false;
    soltarBusca();
    window.clearInterval(relogio);
    sairDaFila();
  };
}
