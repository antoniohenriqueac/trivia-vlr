import { isOwner } from './numeros';
import { mostrarVitoria } from './vitoria';
import { MAX_TENTATIVAS } from '../game/top5';
import type { PlayerOption } from '../data/players';
import { EMOJI_COR, buscarJogadores, jogadorExato, type Celula } from '../game/jogador';
import { jogadorPlayers } from '../online/play';
import { HINT_MULTIPLIER, MISS_EMOJI, formatPoints, tierFor } from '../game/scoring';
import { forgetAccount, getAccount } from '../online/api';
import {
  LINK_DAYS,
  LIVE_MODES,
  LIVE_ONLY_MODES,
  LIVE_MODE_EMOJI,
  LIVE_MODE_LABEL,
  tempoAbandono,
  rotuloModo,
  LiveConnection,
  createRoom,
  fmtClock,
  fmtDuration,
  fmtLeft,
  getTicket,
  isRoomCode,
  joinRoom,
  linkInviteText,
  liveEnabled,
  liveInviteText,
  myRoomCodes,
  normalizeCode,
  reasonText,
  roomInfo,
  roomUrl,
  soloScoreText,
  type ConnStatus,
  type RoomInfo,
  type RoomKind,
  type Cor,
  type JogadorView,
  type LiveMode,
  type RoomView,
  type ServerMessage,
  type Top5View,
  type MapasLiveView,
  type TriviaSide,
  type TriviaView,
} from '../online/live';
import { escolhasDuelo, lerOpcoesDuelo, opcoesDuelo, opcoesMapas, type DueloView, type OpcoesSala } from '../game/duelo';
import { criarContagem } from './contagem';
import { limparJogoRolando, marcarJogoRolando } from './jogo-rolando';
import { pararMusica } from './som';
import { criarDuelo } from './duelo';
import { animarPista, escolhaMapaHtml, mapaDe, pistaHtml, pistaInteira, pontinhos, revelaHtml, urlAsset } from './mapas';
import { minimapaHtml, montarMinimapa, rascunhoAdiado } from './minimapa';
import { ESCOLHAS_MAPAS_1X1, lerOpcoesMapas1x1, nomeExibido, regras1x1, type Ponto, type RodadaRevelada } from '../game/mapas';
import { answersTable, copyLinkRow, esc, shareOrCopy, tierBadge, wireCopyLink } from './html';
import { bandeira, linhaHtml, resumoJogador } from './jogador';
import { nickForm, wireNickForm } from './ranking';
import { avatarHtml, emblemaHtml, getRankedMe, type RankedMe } from '../online/ranked';
import { setEstadoPresenca } from './amigos-barra';
import { montarSubida, mostrarColocacao, mostrarMudancaDeElo } from './ranked-fx';

/**
 * Telas do 1x1 (ao vivo e por link):
 *   #/1x1                    lobby (escolher o jogo e o tipo, entrar com código, "Meus desafios")
 *   #/1x1/novo/<modo>        cria a sala ao vivo e vai para ela
 *   #/1x1/novo/<modo>/link   cria o desafio por link (cada um joga quando puder)
 *   #/1x1/<CÓDIGO>           a sala (convite, prontos, partida, resultado e revanche)
 *
 * O servidor é a fonte da verdade: a tela só desenha o estado que chega pelo
 * WebSocket e manda as jogadas. Sem API configurada, as telas explicam e apontam
 * para o desafio por link (sem ser ao vivo).
 */

const HUE: Record<LiveMode, number> = { trivia: 352, jogador: 205, top5: 42, mapas: 182, duelo: 275 };
const RULE: Record<LiveMode, string> = {
  trivia: 'Mesmas 7 perguntas e o mesmo relógio para os dois. Mais pontos vence; empate, quem respondeu mais rápido.',
  jogador: 'O mesmo pro player secreto para os dois (nunca o da diária). Menos palpites vence; empate, o mais rápido.',
  top5: 'A mesma lista embaralhada para os dois. Menos tentativas vence; empate, o mais rápido.',
  mapas: 'As mesmas 5 fotos para os dois: marque no minimapa onde cada uma foi tirada (60 s por foto). Mais pontos vence; empate, o mais rápido.',
  duelo: 'Cada um começa com 6.000 de vida. O mesmo lugar para os dois: quem marca mais perto tira vida do outro, e o primeiro palpite deixa só 10 s para o oponente. Vencer rodadas seguidas aumenta o dano.',
};
/** A regra da sala: no Mapas com opções, o texto fala do que foi escolhido. */
function regraDe(mode: LiveMode, sala?: OpcoesSala | null): string {
  const d = mode === 'duelo' ? opcoesDuelo(sala) : null;
  if (d?.tipo === 'compra')
    return `${RULE.duelo} Com loja de poderes, igual ao competitivo. A cada rodada você ganha créditos (mais quando acerta perto; quem perde a rodada ganha um bônus) e, entre as rodadas, compra uma vantagem para você e uma sacanagem para a tela do outro. Ninguém vê a compra do outro até a rodada abrir.`;
  if (d) return `${RULE.duelo} Nesta sala: ${d.tipo === 'nome' ? 'só nomes dos lugares' : d.tipo === 'detalhe' ? 'só fotos com zoom de 3,5× (marque o lugar do que aparece no pedaço ampliado)' : 'só fotos inteiras'}.`;
  const opts = mode === 'mapas' ? opcoesMapas(sala) : null;
  if (!opts) return RULE[mode];
  const r = regras1x1(opts);
  const fim = 'Mais pontos vence; empate, o mais rápido.';
  if (opts.variante === 'nome') return `Os mesmos 5 lugares para os dois: aparece só o nome do lugar, marque no minimapa onde ele fica (${r.tempo} s por lugar). ${fim}`;
  const como = r.mapaOculto ? `mapa escondido e zoom de ${String(r.zoom).replace('.', ',')}×${r.pixel ? ', com a foto desfocada e depois pixelada' : ''}: descubra o mapa e o lugar` : r.zoom > 1 ? `zoom de ${String(r.zoom).replace('.', ',')}× num detalhe${r.blur ? ', que começa desfocado' : ''}` : 'foto inteira';
  return `As mesmas 5 fotos para os dois (${como}): marque no minimapa onde cada uma foi tirada (${r.tempo} s por foto). ${fim}`;
}

/** A escolha do 1x1 de Mapas: fotos ou callouts, e o nível (um clique). Os botões levam `data-mp-var` e `data-mp-dif`. */
export function escolhaMapas1x1Html(): string {
  const grupo = (v: 'foto' | 'nome', titulo: string) =>
    `<div class="live-mp-grupo"><p class="live-mp-tit">${titulo}</p><div class="live-mp-botoes">${ESCOLHAS_MAPAS_1X1.filter((e) => e.variante === v)
      .map((e) => `<button type="button" class="btn live-mp-btn" data-mp-var="${e.variante}" data-mp-dif="${e.dificuldade}"><b>${esc(e.nome)}</b><small>${esc(e.desc)}</small></button>`)
      .join('')}</div></div>`;
  return `<div class="live-mp-escolha">${grupo('foto', '📷 Fotos: de onde a foto foi tirada?')}${grupo('nome', '📍 Lugares: onde fica o lugar com esse nome?')}</div>`;
}

const HINT_PCT = Math.round((1 - HINT_MULTIPLIER) * 100);
const KIND_LABEL: Record<RoomKind, string> = { live: '1x1 ao vivo', link: '1x1 offline' };
const LINK_RULE = `Cada um joga quando puder (até ${LINK_DAYS} dias), com o próprio relógio. O resultado aparece quando o segundo terminar.`;

function offlineHtml(): string {
  return `<section class="card prose">
    <p class="eyebrow">1x1</p>
    <h1>⚔️ 1x1</h1>
    <p class="lead">O 1x1 (ao vivo e por link) precisa do servidor do Trivia VLR, que não está ativo nesta versão do site.</p>
    <a class="btn" href="#/">Voltar ao início</a>
  </section>`;
}

/** Convite para o 1x1 (ao vivo ou por link), para as telas de fim de jogo. Vazio se a API não estiver configurada. */
export function liveInviteBox(mode: LiveMode, title = 'Desafie alguém no 1x1'): string {
  if (!liveEnabled()) return '';
  return `<div class="live-cta" style="--hue:${HUE[mode]}">
    <p class="live-cta-title"><span aria-hidden="true">⚔️</span> ${esc(title)}</p>
    <p class="muted">${esc(RULE[mode])} <b>Ao vivo</b>: vocês largam juntos. <b>Offline</b>: cada um joga quando puder
      (até ${LINK_DAYS} dias) e o resultado aparece para os dois.</p>
    <div class="live-cta-actions">
      <a class="btn primary" href="#/1x1/novo/${mode}">⚔️ Ao vivo</a>
      <a class="btn" href="#/1x1/novo/${mode}/link">⏳ Offline</a>
    </div>
  </div>`;
}

// ------------------------------------------------------------------ lobby

export function mountLiveLobby(main: HTMLElement): () => void {
  if (!liveEnabled()) {
    main.innerHTML = offlineHtml();
    return () => {};
  }
  let alive = true;
  const acc = getAccount();
  // Um cartão só de Mapas, grande e em cima: o "Ao vivo" dele já abre a escolha entre o duelo com vida
  // (sem classificação), por pontos e campeonato; por isso o modo 'duelo' não tem cartão próprio aqui.
  const DESC_MAPAS = 'Marque no minimapa onde a foto foi tirada. Ao vivo é o duelo: cada um com 6.000 de vida, e quem marca mais perto tira vida do outro (ou por pontos, se preferir). Offline: as mesmas 5 fotos, mais pontos vence.';
  const cards = (['mapas', ...LIVE_MODES.filter((x) => x !== 'mapas' && x !== 'duelo')] as LiveMode[]).map(
    (m) => `<div class="mode-wrap${m === 'mapas' ? ' live-modo-topo' : ''}" style="--hue:${HUE[m]}"><div class="mode mode-static">
      <span class="mode-emoji" aria-hidden="true">${LIVE_MODE_EMOJI[m]}</span>
      <span class="mode-body">
        <span class="mode-name">${esc(LIVE_MODE_LABEL[m])}</span>
        <span class="mode-desc">${esc(m === 'mapas' ? DESC_MAPAS : RULE[m])}</span>
      </span>
    </div><div class="mode-duels">
      <a class="mode-duel" href="#/1x1/novo/${m}" aria-label="Criar sala ao vivo de ${esc(LIVE_MODE_LABEL[m])}">⚔️ Ao vivo</a>
      ${LIVE_ONLY_MODES.includes(m) ? '' : `<a class="mode-duel" href="#/1x1/novo/${m}/link" aria-label="Criar desafio offline de ${esc(LIVE_MODE_LABEL[m])}">⏳ Offline</a>`}
    </div></div>`,
  ).join('');
  main.innerHTML = `<section class="card live-lobby">
    <div class="live-topo">
      <div class="live-topo-txt">
        <p class="eyebrow">1x1</p>
        <h1>⚔️ Desafie alguém no 1x1</h1>
        <p class="lead">O mesmo desafio para os dois, conferido pelo servidor. Escolha o jogo e como jogar:</p>
      </div>
      <details class="live-entrar">
        <summary class="btn small">🔑 Tenho um código</summary>
        <div class="live-entrar-cx">
        <label class="live-code-rot" for="live-code">Código da sala que te mandaram</label>
        <form class="guess live-code-form" autocomplete="off">
          <input id="live-code" type="text" placeholder="Ex.: K7M2QX" maxlength="8" autocapitalize="characters"
            autocomplete="off" spellcheck="false" enterkeyhint="go" />
          <button class="btn primary" type="submit">Entrar</button>
        </form>
        <p class="feedback" role="status" data-fb></p>
        </div>
      </details>
    </div>
    <ul class="live-kinds">
      <li><b>⚔️ Ao vivo</b> — vocês entram na mesma sala, largam juntos e veem o progresso um do outro na hora.</li>
      <li><b>⏳ Offline</b> — mande o link e <b>cada um joga quando puder</b> (até ${LINK_DAYS} dias). O resultado aparece
        para os dois quando o segundo terminar.</li>
    </ul>
    <nav class="modes live-modes" aria-label="Escolha o jogo do 1x1">${cards}</nav>
    <div data-mine></div>
    <p class="fine">${acc ? `Você joga como <b>${esc(acc.nickname)}</b>. ` : 'Precisa só de um apelido (sem cadastro nem e-mail). '}
      Ao vivo, ficar mais de 45 s fora (2 min no Mapas sem classificação) ou desistir conta como derrota. As partidas dos dois tipos entram no
      <a href="#/ranking/1x1">ranking do 1x1</a> (vitórias e taxa de vitória), separado do ranking das diárias.</p>
    <p class="fine stream-entry">🏆 Quer juntar a galera? Monte um <a href="#/torneio">campeonato</a> de Duelo de Mapas, com chave e partidas ao vivo.</p>
    <p class="fine stream-entry">🎥 Faz live? Experimente o <a href="#/stream">modo streamer</a>: você joga a Trivia e o chat vota nas respostas.</p>
  </section>`;
  const form = main.querySelector<HTMLFormElement>('.live-code-form')!;
  // Abriu a caixinha do código: o cursor já vai para o campo.
  main.querySelector<HTMLDetailsElement>('.live-entrar')!.addEventListener('toggle', (e) => {
    if ((e.currentTarget as HTMLDetailsElement).open) main.querySelector<HTMLInputElement>('#live-code')?.focus();
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const code = normalizeCode(form.querySelector('input')!.value);
    if (isRoomCode(code)) location.hash = `#/1x1/${code}`;
    else main.querySelector<HTMLElement>('[data-fb]')!.innerHTML = '<span class="bad">Código inválido: são 6 letras e números.</span>';
  });
  void drawMine(main.querySelector<HTMLElement>('[data-mine]')!, () => alive);
  return () => {
    alive = false;
  };
}

/** Situação de um desafio na lista "Meus desafios" (texto curto + se é a minha vez). */
export function mineStatus(info: RoomInfo, myNick: string): { text: string; turn: boolean; done: boolean } {
  const me = Math.max(0, info.players.indexOf(myNick));
  const opp = info.players[1 - me];
  if (info.kind !== 'link') {
    if (info.phase === 'finished') return { text: 'Partida ao vivo encerrada', turn: false, done: true };
    return { text: opp ? `Sala ao vivo com ${opp}` : 'Sala ao vivo esperando oponente', turn: false, done: false };
  }
  if (info.phase === 'finished') {
    const text = info.winner === null || info.winner === undefined ? 'Empate' : info.winner === me ? 'Você venceu 🏆' : `${opp ?? 'Oponente'} venceu`;
    return { text, turn: false, done: true };
  }
  const played = info.played ?? [];
  if (!played[me]) return { text: opp && played[1 - me] ? `${opp} já jogou — sua vez!` : 'Sua vez de jogar!', turn: true, done: false };
  if (!opp) return { text: 'Você já jogou — esperando alguém aceitar o link', turn: false, done: false };
  return { text: `Você já jogou — esperando ${opp}`, turn: false, done: false };
}

/** "Meus desafios": os desafios e salas deste navegador, com a situação de cada um. */
async function drawMine(box: HTMLElement, alive: () => boolean) {
  const acc = getAccount();
  const codes = myRoomCodes().slice(0, 8);
  if (!acc || !codes.length) return;
  const infos = await Promise.all(codes.map((c) => roomInfo(c)));
  if (!alive()) return;
  const rows = infos
    .map((r) => (r.ok ? r.data : null))
    .filter((x): x is RoomInfo => x !== null)
    .map((info) => {
      const st = mineStatus(info, acc.nickname);
      const oppSeat = info.players.findIndex((n) => n !== acc.nickname);
      const opp = oppSeat >= 0 ? info.players[oppSeat] : undefined;
      const left = info.kind === 'link' && info.expiresAt ? ` · vale por mais ${fmtLeft(info.expiresAt - Date.now())}` : '';
      return `<li><a class="live-mine${st.turn ? ' turn' : ''}${st.done ? ' done' : ''}" href="#/1x1/${esc(info.code)}">
        <span class="live-mine-emoji" aria-hidden="true">${LIVE_MODE_EMOJI[info.mode]}</span>
        <span class="live-mine-body">
          <span class="live-mine-tit"><b>${esc(rotuloModo(info.mode, info.opts))}</b>${opp ? `<span class="live-mine-opp">contra ${avatarHtml(info.avatars?.[oppSeat] ?? null, opp, 'rk-mini-foto')}<span>${esc(opp)}</span></span>` : ''}</span>
          <span class="live-mine-kind">${esc(KIND_LABEL[info.kind])} · ${esc(info.code)}${left}</span></span>
        <span class="live-mine-st">${esc(st.text)}</span></a></li>`;
    });
  if (!rows.length) return;
  box.innerHTML = `<h2 class="live-mine-h">Meus desafios</h2><ul class="live-mine-list">${rows.join('')}</ul>`;
}

/** Garante uma conta (apelido) antes de seguir. */
export function withAccount(box: HTMLElement, intro: string, cta: string, then: () => void) {
  if (getAccount()) return then();
  box.innerHTML = `<div class="rk-panel live-nick">
    ${intro}
    <p class="muted">Escolha um apelido para jogar. Ele também vale para o ranking das diárias.</p>
    ${nickForm('live-nick', cta)}
  </div>`;
  wireNickForm(box, then);
  box.querySelector<HTMLInputElement>('#live-nick')?.focus();
}

// ------------------------------------------------------------------ criar sala

export function mountLiveCreate(main: HTMLElement, mode: string, kind: RoomKind = 'live'): () => void {
  if (!liveEnabled()) {
    main.innerHTML = offlineHtml();
    return () => {};
  }
  if (!LIVE_MODES.includes(mode as LiveMode)) {
    location.replace('#/1x1');
    return () => {};
  }
  // Mapas ao vivo também cria a sala sem classificação (o modo 'duelo'): o modo muda conforme o botão escolhido.
  let m = mode as LiveMode;
  if (kind === 'link' && LIVE_ONLY_MODES.includes(m)) kind = 'live';
  let alive = true;
  const what = kind === 'link' ? 'o desafio' : 'a sala';
  main.innerHTML = `<section class="card live-lobby">
    <p class="eyebrow">${esc(KIND_LABEL[kind])} · ${esc(LIVE_MODE_LABEL[m])}</p>
    <h1>${LIVE_MODE_EMOJI[m]} ${kind === 'link' ? 'Novo desafio offline' : 'Nova sala'} de ${esc(LIVE_MODE_LABEL[m])}</h1>
    <p class="lead" data-lead>${m === 'mapas' && kind === 'live' ? 'Dois jeitos de jogar: por pontos ou com vida, igual ao competitivo.' : esc(RULE[m])}${kind === 'link' ? ` ${esc(LINK_RULE)}` : ''}</p>
    <div data-box><p class="muted">Criando ${what}…</p></div>
  </section>`;
  const box = main.querySelector<HTMLElement>('[data-box]')!;
  let opts: OpcoesSala | null = null;
  let escolheu = false;
  const create = async () => {
    box.innerHTML = `<p class="muted">Criando ${what}…</p>`;
    const r = await createRoom(m, kind, opts);
    if (!alive) return;
    if (r.ok) return location.replace(`#/1x1/${r.data.code}`);
    if (r.status === 401) {
      forgetAccount();
      return withAccount(box, '', kind === 'link' ? 'Criar desafio' : 'Criar sala', () => void create());
    }
    box.innerHTML = `<p class="muted">${esc(r.status === 0 ? 'Sem conexão com o servidor agora.' : cap(r.error) + '.')}</p>
      <button class="btn primary" data-act="retry">Tentar de novo</button>`;
    box.querySelector('[data-act="retry"]')!.addEventListener('click', () => void create());
  };
  const seguir = () => withAccount(box, '', kind === 'link' ? 'Criar desafio' : 'Criar sala', () => void create());
  const botoesDuelo = () =>
    `<div class="live-mp-botoes live-mp-lista">${escolhasDuelo(isOwner()).map(
      (e) => `<button type="button" class="btn live-mp-btn" data-du-tipo="${e.tipo}"><b>${esc(e.nome)}</b><small>${esc(e.desc)}</small></button>`,
    ).join('')}</div>`;
  /** Botão do sem classificação: cria a sala no modo 'duelo' com o tipo escolhido. */
  const escolherDuelo = (b: HTMLButtonElement) => {
    const o = lerOpcoesDuelo(b.dataset.duTipo === 'misto' ? undefined : { tipo: b.dataset.duTipo });
    if (o === 'erro' || escolheu) return;
    escolheu = true;
    m = 'duelo';
    opts = o;
    seguir();
  };
  if (m === 'mapas') {
    // Mapas ao vivo: primeiro o jeito de jogar (por pontos ou sem classificação, com vida); depois as opções dele.
    // Offline só tem por pontos (o sem classificação só existe ao vivo).
    const lead = main.querySelector<HTMLElement>('[data-lead]')!;
    const voltar = kind === 'live' ? '<button type="button" class="btn small ghost live-mp-voltar" data-mp-voltar>← Trocar o modo</button>' : '';
    const telaModos = () => {
      lead.textContent = 'Dois jeitos de jogar: por pontos ou com vida, igual ao competitivo. Ou monte um campeonato com a galera.';
      box.innerHTML = `<p class="rk-title">Qual modo?</p><div class="live-mp-botoes live-mp-modos">
          <button type="button" class="btn live-mp-btn live-mp-destaque" data-mp-modo="semclass"><b>💥 Sem classificação <i class="du-destaque-selo">o duelo</i></b><small>igual ao competitivo, com 6.000 de vida e dano, mas sem valer rating</small></button>
          <button type="button" class="btn live-mp-btn" data-mp-modo="pontos"><b>🎯 Por pontos</b><small>5 rodadas com fotos ou nomes de lugares, no nível que você escolher: mais pontos vence</small></button>
          <a class="btn live-mp-btn" href="#/torneio"><b>🏆 Campeonato</b><small>mata-mata de Duelo de Mapas: crie, mande o link e a galera se inscreve</small></a>
        </div>`;
    };
    const telaPontos = () => {
      lead.textContent = RULE.mapas + (kind === 'link' ? ` ${LINK_RULE}` : '');
      box.innerHTML = `${voltar}<p class="rk-title">Como vai ser a partida?</p>${escolhaMapas1x1Html()}`;
    };
    const telaSemClass = () => {
      lead.textContent = RULE.duelo;
      box.innerHTML = `${voltar}<p class="rk-title">💥 Sem classificação: como vai ser?</p><div class="live-mp-escolha">${botoesDuelo()}</div>`;
    };
    if (kind === 'live') telaModos();
    else telaPontos();
    box.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      const modo = t.closest<HTMLButtonElement>('[data-mp-modo]');
      if (modo) return modo.dataset.mpModo === 'semclass' ? telaSemClass() : telaPontos();
      if (t.closest('[data-mp-voltar]')) return telaModos();
      const d = t.closest<HTMLButtonElement>('[data-du-tipo]');
      if (d) return escolherDuelo(d);
      const b = t.closest<HTMLButtonElement>('[data-mp-var]');
      const o = b && lerOpcoesMapas1x1({ variante: b.dataset.mpVar, dificuldade: b.dataset.mpDif });
      if (!o || o === 'erro' || opts || escolheu) return;
      escolheu = true;
      opts = o;
      seguir();
    });
  } else if (m === 'duelo') {
    // Duelo: misturado (como no competitivo), só fotos ou só callouts.
    box.innerHTML = `<p class="rk-title">O que aparece nas rodadas?</p><div class="live-mp-escolha">${botoesDuelo()}</div>`;
    box.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-du-tipo]');
      if (b) escolherDuelo(b);
    });
  } else seguir();
  return () => {
    alive = false;
  };
}

/** Quanto tempo o golpe final do Duelo fica na tela antes do resultado. */
const GOLPE_FINAL_MS = 7000;

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ------------------------------------------------------------------ sala

/** Lista do autocomplete do Jogador do dia (só nicks; vem do servidor). */
let players: PlayerOption[] = [];

export function mountLiveRoom(main: HTMLElement, rawCode: string): () => void {
  const code = normalizeCode(rawCode);
  if (!liveEnabled()) {
    main.innerHTML = offlineHtml();
    return () => {};
  }
  if (!players.length) void jogadorPlayers().then((r) => r.ok && (players = r.data));
  let alive = true;
  let conn: LiveConnection | null = null;
  let v: RoomView | null = null;
  let lastKey = '';
  let timer: number | undefined;
  let status: ConnStatus = 'conectando';

  // Estado local da tela (não vai para o servidor até o jogador confirmar).
  let triviaWrong: string[] = [];
  let triviaRound = -1;
  let triviaFb = '';
  let pendingText = '';
  let t5Order: string[] = [];
  let t5Sel: number | null = null;
  let t5Count = -1;
  let t5Fb = '';
  /** Mapas: palpite marcado (ainda não enviado) na foto atual, e a foto a que ele pertence. */
  let mpPalpite: Ponto | null = null;
  let mpCount = -1;
  let mpEnviando = false;
  /** Mapa escondido (Extrema): o mapa que o jogador escolheu nesta rodada. */
  let mpMapa: string | null = null;
  let jdFb = '';
  let confirmForfeit = false;
  // Duelo: quando a vida de alguém zera, a última rodada (o golpe final) fica na tela antes do resultado.
  let golpeFinalAte = 0;
  let golpeFinalTimer: ReturnType<typeof setTimeout> | undefined;
  const noGolpeFinal = () => !!v && v.phase === 'finished' && v.mode === 'duelo' && !!v.game && Date.now() < golpeFinalAte;
  const verResultado = () => {
    golpeFinalAte = 0;
    clearTimeout(golpeFinalTimer);
    draw(true);
  };
  /** Duelo de Mapas: a tela mora em ./duelo (criada depois de `mainEl`). */
  let duelo: ReturnType<typeof criarDuelo>;
  let lastSync = 0;
  /** Competitivo: a situação do jogador depois da partida (grupo e pontos), buscada uma vez ao acabar. */
  let fimRanked: RankedMe | 'erro' | null = null;
  let fimBuscando = false;
  let fimAnimado = false;
  let pararSubida: () => void = () => {};

  main.innerHTML = `<section class="card live" aria-live="polite">
    <div class="live-top">
      <p class="eyebrow" data-eyebrow>1x1 ao vivo</p>
      <span class="live-code">Sala <b>${esc(code)}</b></span>
      <span class="live-conn" data-conn></span>
    </div>
    <div class="live-vs" data-vs></div>
    <div data-main><p class="muted">Abrindo a sala…</p></div>
  </section>`;
  const root = main.querySelector<HTMLElement>('.live')!;
  const mainEl = root.querySelector<HTMLElement>('[data-main]')!;
  const vsEl = root.querySelector<HTMLElement>('[data-vs]')!;
  const connEl = root.querySelector<HTMLElement>('[data-conn]')!;

  duelo = criarDuelo({
    root: mainEl,
    move: (m) => move(m),
    sync: () => void conn?.send({ t: 'sync' }),
    redraw: () => draw(true),
    meName: () => v?.players[v.you]?.nickname ?? 'Você',
    oppName: () => oppName(),
    oppOnline: () => v?.players[1 - (v?.you ?? 0)]?.connected !== false,
    ligaDe: (quem) => (v?.ranked ? (v.leagues?.[quem === 'me' ? v.you : 1 - v.you] ?? null) : undefined),
    avatarDe: (quem) => v?.avatars?.[quem === 'me' ? v.you : 1 - v.you] ?? null,
    pixelDe: (quem) => v?.pixels?.[quem === 'me' ? v.you : 1 - v.you] ?? null,
  });

  const NOT_FOUND =
    '<h1>Sala não encontrada</h1><p class="lead">Ela não existe ou expirou: salas ao vivo somem depois de 2 horas paradas; ' +
    `desafios offline, depois de ${LINK_DAYS} dias.</p>`;
  const fail = (html: string) => {
    vsEl.innerHTML = '';
    mainEl.innerHTML = `${html}<div class="hero-actions"><a class="btn primary" href="#/1x1">Criar outra sala</a><a class="btn" href="#/">Jogos</a></div>`;
  };

  if (!isRoomCode(code)) {
    fail('<h1>Código inválido</h1><p class="lead">O código da sala tem 6 letras e números. Confira o link.</p>');
    return () => {};
  }

  // ---------------------------------------------------------- entrada

  const start = async () => {
    if (!alive) return;
    let ticket = getTicket(code);
    if (!ticket) {
      mainEl.innerHTML = '<p class="muted">Entrando na sala…</p>';
      const r = await joinRoom(code);
      if (!alive) return;
      if (!r.ok) {
        if (r.status === 401) {
          forgetAccount();
          return void invite();
        }
        if (r.status === 404) return fail(NOT_FOUND);
        if (r.status === 409) return fail('<h1>Sala cheia</h1><p class="lead">Essa sala já tem dois jogadores. Peça um link novo — ou crie a sua.</p>');
        mainEl.innerHTML = `<p class="muted">${esc(r.status === 0 ? 'Sem conexão com o servidor agora.' : cap(r.error) + '.')}</p>
          <button class="btn primary" data-act="retry">Tentar de novo</button>`;
        mainEl.querySelector('[data-act="retry"]')!.addEventListener('click', () => void start());
        return;
      }
      ticket = r.data.ticket;
    }
    conn = new LiveConnection(
      code,
      ticket,
      { onState, onReply, onError, onStatus },
      async () => {
        const r = await joinRoom(code);
        if (r.ok) return r.data.ticket;
        return r.status === 404 || r.status === 409 || r.status === 401 ? null : ticket;
      },
    );
    timer = window.setInterval(tickClock, 200);
  };

  /** Sem apelido ainda: mostra quem chamou e pede o apelido. */
  const invite = async () => {
    const info = await roomInfo(code);
    if (!alive) return;
    if (!info.ok) {
      if (info.status === 404) return fail(NOT_FOUND);
      return fail('<h1>Sem conexão</h1><p class="lead">Não deu para falar com o servidor agora. Tente de novo em instantes.</p>');
    }
    const host = info.data.players[0] ?? 'Alguém';
    const link = info.data.kind === 'link';
    root.querySelector('[data-eyebrow]')!.textContent = `${info.data.torneio ? 'Campeonato' : info.data.ranked ? 'Competitivo' : KIND_LABEL[info.data.kind]} · ${rotuloModo(info.data.mode, info.data.opts)}`;
    if (info.data.players.length >= 2) {
      return fail('<h1>Sala cheia</h1><p class="lead">Essa sala já tem dois jogadores. Se você é um deles, abra o link no aparelho em que entrou.</p>');
    }
    mainEl.innerHTML = '';
    withAccount(
      mainEl,
      link
        ? `<p class="rk-title">⏳ <b>${esc(host)}</b> te desafiou no 1x1 offline de ${esc(rotuloModo(info.data.mode, info.data.opts))}!</p>
           <p class="muted">${esc(regraDe(info.data.mode, info.data.opts))} ${esc(LINK_RULE)}${info.data.played?.[0] ? ` <b>${esc(host)} já jogou.</b>` : ''}</p>`
        : `<p class="rk-title">⚔️ <b>${esc(host)}</b> te chamou para um 1x1 ao vivo de ${esc(rotuloModo(info.data.mode, info.data.opts))}!</p>
           <p class="muted">${esc(regraDe(info.data.mode, info.data.opts))}</p>`,
      link ? 'Aceitar desafio' : 'Entrar na sala',
      () => void start(),
    );
  };

  if (getAccount()) void start();
  else void invite();

  // ---------------------------------------------------------- conexão

  function onStatus(s: ConnStatus, detail?: string) {
    status = s;
    connEl.className = `live-conn live-conn-${s}`;
    connEl.textContent =
      s === 'online' ? (v?.kind === 'link' ? 'conectado' : 'ao vivo') : s === 'conectando' ? 'conectando…' : s === 'reconectando' ? 'reconectando…' : detail ?? 'encerrada';
    if (s === 'encerrada') {
      limparJogoRolando(code);
      fail(`<h1>Sala encerrada</h1><p class="lead">${esc(detail ?? 'A sala não está mais disponível.')}</p>`);
    }
  }

  function onState(next: RoomView) {
    // Partida de Duelo que acabou diante do jogador com a vida de alguém zerada: mostra o golpe final.
    const g = next.mode === 'duelo' ? (next.game as DueloView | undefined) : undefined;
    if (v?.phase === 'playing' && next.phase === 'finished' && g?.rodadas.length && (g.vida.me <= 0 || g.vida.opp <= 0) && next.result?.reason === 'vida') {
      golpeFinalAte = Date.now() + GOLPE_FINAL_MS;
      clearTimeout(golpeFinalTimer);
      golpeFinalTimer = setTimeout(verResultado, GOLPE_FINAL_MS);
    }
    v = next;
    // Para os amigos: "em partida" só com a partida ao vivo rolando (não na espera nem no resultado).
    // No Duelo de Mapas vai também a sala, para o botão de assistir.
    const rolando = next.kind !== 'link' && (next.phase === 'playing' || next.phase === 'ready');
    setEstadoPresenca(rolando ? 'partida' : 'online', rolando && next.mode === 'duelo' ? code : null, rolando && !!next.ranked);
    // Saiu da página com a partida rolando: o botão flutuante leva de volta (some quando ela acaba).
    if (rolando) marcarJogoRolando({ code, href: `#/1x1/${code}`, rotulo: next.ranked ? 'Competitivo' : '1x1 ao vivo' });
    else if (next.phase === 'finished') limparJogoRolando(code);
    render();
  }

  function onReply(m: Extract<ServerMessage, { t: 'reply' }>) {
    if (!v || v.mode !== 'trivia') return;
    if (m.kind === 'miss') {
      triviaWrong = [...triviaWrong, m.text ?? pendingText];
      triviaFb = `<span class="bad">“${esc(m.text ?? pendingText)}” não vale aqui. Tente outra!</span>`;
      shake();
    } else if (m.kind === 'suggest') {
      triviaWrong = [...triviaWrong, m.text ?? pendingText];
      triviaFb = `<span class="maybe">Você quis dizer <button type="button" class="link-btn" data-suggest="${esc(m.text ?? '')}">${esc(m.name ?? '')}</button>?</span>`;
      shake();
    }
    drawTriviaFeedback();
  }

  function onError(m: Extract<ServerMessage, { t: 'error' }>) {
    const msg = `<span class="bad">${esc(cap(m.error))}.</span>`;
    if (v?.mode === 'trivia') {
      triviaFb = msg;
      drawTriviaFeedback();
    } else if (v?.mode === 'top5') {
      t5Fb = cap(m.error) + '.';
      draw(true);
    } else if (v?.mode === 'duelo') {
      duelo.onError(msg);
    } else if (v?.mode === 'mapas') {
      const fb = mainEl.querySelector<HTMLElement>('[data-fb]');
      if (fb) fb.innerHTML = msg;
      mpEnviando = false;
      const b = mainEl.querySelector<HTMLButtonElement>('[data-act="mp-pin"]');
      if (b) b.disabled = !mpPalpite;
    } else if (v?.mode === 'jogador') {
      jdFb = cap(m.error) + '.';
      const fb = mainEl.querySelector<HTMLElement>('[data-fb]');
      if (fb) fb.innerHTML = msg;
    }
  }

  const send = (msg: Record<string, unknown>) => {
    if (!conn || conn.send(msg) === null) {
      const fb = mainEl.querySelector<HTMLElement>('[data-fb]');
      if (fb) fb.innerHTML = '<span class="bad">Sem conexão — reconectando…</span>';
      return false;
    }
    return true;
  };
  const move = (m: Record<string, unknown>) => send({ t: 'move', m });

  function shake() {
    const form = mainEl.querySelector<HTMLElement>('form.guess');
    if (!form) return;
    form.classList.remove('shake');
    void form.offsetWidth;
    form.classList.add('shake');
  }

  // ---------------------------------------------------------- desenho

  const me = () => v!.you;
  const opp = () => 1 - v!.you;
  const oppName = () => v!.players[opp()]?.nickname ?? 'Oponente';

  function render() {
    if (!v) return;
    root.querySelector('[data-eyebrow]')!.textContent = `${v.torneio ? 'Campeonato' : v.ranked ? 'Competitivo' : KIND_LABEL[v.kind]} · ${rotuloModo(v.mode, v.opts)}${v.matchNo > 1 ? ` · partida ${v.matchNo}` : ''}`;
    root.dataset.mode = v.mode;
    root.dataset.kind = v.kind;
    root.dataset.phase = v.phase;
    if (status === 'online') connEl.textContent = v.kind === 'link' ? 'conectado' : 'ao vivo';
    vsEl.innerHTML = vsHtml();
    draw(false);
  }

  /** Redesenha a área principal só quando muda algo que exige (preserva o que o jogador está digitando). */
  function draw(force: boolean) {
    if (!v) return;
    const key = mainKey();
    if (!force && key === lastKey) return void liveBits();
    lastKey = key;
    const keep = mainEl.querySelector<HTMLInputElement>('input[data-keep]');
    const kept = keep ? { id: keep.dataset.keep, value: keep.value, focused: document.activeElement === keep } : null;
    pararSubida();
    mainEl.innerHTML = mainHtml();
    wireMain();
    fimDoRanked();
    telaDeVitoria();
    const again = kept && mainEl.querySelector<HTMLInputElement>(`input[data-keep="${kept.id}"]`);
    if (again && kept) {
      again.value = kept.value;
      if (kept.focused) again.focus({ preventScroll: true });
    }
    liveBits();
    tickClock();
  }

  function mainKey(): string {
    const s = v!;
    const base = `${s.phase}|${s.matchNo}|${s.players.length}${s.link ? `|${s.link.me.status}|${s.link.opp?.status}` : ''}`;
    if (s.phase === 'waiting') return `${base}|${s.players.map((p) => `${p.ready}${p.connected}`).join()}`;
    if (s.phase === 'finished') return `${base}|${noGolpeFinal()}|${s.rematch.join()}|${s.players.map((p) => p.connected).join()}`;
    if (s.phase !== 'playing' || !s.game) return base;
    if (s.mode === 'trivia') {
      const g = s.game as TriviaView;
      const r = g.rounds[g.round];
      return `${base}|${g.round}|${g.revealUntil !== null}|${r.me.done}|${r.me.usedHint}|${confirmForfeit}`;
    }
    if (s.mode === 'jogador') {
      const g = s.game as JogadorView;
      return `${base}|${g.me.guesses.length}|${g.me.done}|${confirmForfeit}`;
    }
    if (s.mode === 'duelo') return `${base}|${duelo.key(s.game as DueloView)}|${confirmForfeit}`;
    if (s.mode === 'mapas') {
      const g = s.game as MapasLiveView;
      return `${base}|${g.me.rodadas.length}|${g.me.done}|${g.me.atual ? 1 : 0}|${confirmForfeit}`;
    }
    const g = s.game as Top5View;
    return `${base}|${g.me.attempts.length}|${g.me.done}|${confirmForfeit}`;
  }

  const fotoDe = (seat: number, cls: string) => {
    const s = v!;
    const liga = s.ranked ? s.leagues?.[seat] : undefined;
    return `${avatarHtml(s.avatars?.[seat] ?? null, s.players[seat]?.nickname ?? '?', cls)}${liga !== undefined ? emblemaHtml(liga, 'lv-emb') : ''}`;
  };

  /** A tira de cima, só com o jogo rolando: fora dele quem aparece é o confronto grande (`confrontoHtml`). */
  function vsHtml(): string {
    const s = v!;
    if (s.phase !== 'playing' && s.phase !== 'ready') return '';
    const side = (seat: number) => {
      const p = s.players[seat];
      if (!p) return `<div class="live-p live-empty"><span class="live-name">${s.kind === 'link' ? 'Quem aceitar o link' : 'Aguardando oponente…'}</span></div>`;
      const mine = seat === s.you;
      return `<div class="live-p${mine ? ' live-me' : ''}">
        <span class="lv-ret">${fotoDe(seat, 'lv-foto')}</span>
        <span class="live-p-txt">
          <span class="live-name">${s.kind === 'link' ? '' : `<span class="live-dot ${p.connected ? 'on' : 'off'}" title="${p.connected ? 'conectado' : 'sem conexão'}"></span>`}${esc(p.nickname)}${mine ? ' <span class="you">você</span>' : ''}</span>
          <span class="live-stat">${statOf(seat)}</span>
        </span>
      </div>`;
    };
    return `${side(s.you)}<span class="duel-x" aria-hidden="true">×</span>${side(1 - s.you)}`;
  }

  /** O confronto grande (foto, nome e a situação de cada um): sala de espera e fim de partida. */
  function confrontoHtml(): string {
    const s = v!;
    const res = s.phase === 'finished' ? s.result : null;
    const side = (seat: number, lado: 'me' | 'opp') => {
      const p = s.players[seat];
      if (!p) {
        return `<div class="lv-c-lado lv-c-${lado} lv-c-vazio">
          <span class="lv-ret"><span class="rk-avatar lv-foto lv-foto-vazia" aria-hidden="true">?</span></span>
          <span class="lv-c-nick">${s.kind === 'link' ? 'Quem aceitar' : 'Oponente'}</span>
          <span class="lv-c-stat"><span class="resume-dot" aria-hidden="true"></span> aguardando…</span>
        </div>`;
      }
      const venceu = res?.winner === seat;
      const perdeu = !!res && res.winner !== null && !venceu;
      const fora = s.kind !== 'link' && !res && !p.connected;
      return `<div class="lv-c-lado lv-c-${lado}${venceu ? ' lv-c-venceu' : ''}${perdeu ? ' lv-c-perdeu' : ''}${fora ? ' lv-c-fora' : ''}">
        <span class="lv-ret">${venceu ? '<span class="lv-coroa" aria-hidden="true">👑</span>' : ''}${fotoDe(seat, 'lv-foto')}</span>
        <span class="lv-c-nick">${esc(p.nickname)}${seat === s.you ? ' <small>você</small>' : ''}</span>
        ${res ? placarFinal(seat) : `<span class="lv-c-stat">${fora ? 'sem conexão' : s.phase === 'created' && !s.link ? 'na sala' : statOf(seat)}</span>`}
      </div>`;
    };
    return `<div class="lv-c">${side(s.you, 'me')}<span class="lv-c-vs" aria-hidden="true">VS</span>${side(1 - s.you, 'opp')}</div>`;
  }

  /** Fim de partida: o número grande de cada lado e, embaixo, a unidade e o tempo. */
  function placarFinal(seat: number): string {
    const s = v!;
    const o = s.result!.outcomes[seat];
    const unit = s.mode === 'jogador' ? 'palpites' : 'tentativas';
    const pontos = s.mode === 'trivia' || s.mode === 'mapas' || s.mode === 'duelo';
    const main = pontos ? formatPoints(o.score) : o.solved ? String(o.attempts) : MISS_EMOJI;
    const sub = pontos
      ? `${s.mode === 'duelo' ? 'de vida' : 'pts'} · ${fmtDuration(o.timeMs)}`
      : o.solved
        ? `${unit} · ${fmtDuration(o.timeMs)}`
        : s.mode === 'top5'
          ? `${o.score}/5 no lugar`
          : 'não acertou';
    const flag = o.status === 'abandono' ? 'abandonou' : o.status === 'desistiu' ? 'desistiu' : o.status === 'tempo' ? 'tempo esgotado' : '';
    return `<b class="lv-c-num">${main}</b><span class="lv-c-stat">${esc(sub)}</span>${flag ? `<span class="lv-c-flag">${flag}</span>` : ''}`;
  }

  /** As regras e os avisos, recolhidos: quem quer ler abre. */
  const regrasHtml = (...extra: string[]) =>
    `<details class="lv-regras"><summary>Como funciona</summary><p>${esc(regraDe(v!.mode, v!.opts))}</p>${extra.map((e) => `<p>${e}</p>`).join('')}</details>`;

  /** Placar/progresso ao vivo de cada lado. */
  function statOf(seat: number): string {
    const s = v!;
    const p = s.players[seat];
    const mineSeat = seat === s.you;
    // Por link: fora do próprio jogo, cada lado mostra só a situação (e o desempenho, se já terminou).
    if (s.link && s.phase !== 'finished' && !(mineSeat && s.phase === 'playing')) {
      const solo = mineSeat ? s.link.me : s.link.opp;
      if (!solo || solo.status === 'pending') return 'ainda não jogou';
      if (solo.status !== 'done') return '<b class="live-ok">jogando agora…</b>';
      return `<b>${esc(soloScoreText(s.mode, solo))}</b>`;
    }
    if (s.phase === 'created' || s.phase === 'waiting') return p.ready ? '<b class="live-ok">pronto ✓</b>' : 'ainda não está pronto';
    if (s.phase === 'ready') return 'pronto ✓';
    if (!s.game) return '';
    const mine = seat === s.you;
    if (s.mode === 'trivia') {
      const g = s.game as TriviaView;
      const cur = g.rounds[g.round];
      const side = mine ? cur?.me : cur?.opp;
      const now = s.phase === 'playing' && g.revealUntil === null ? (side?.done ? ' · respondeu ✓' : ' · pensando…') : '';
      return `<b>${formatPoints(g.scores[seat])}</b> pts${now}<span class="live-dots">${triviaDots(g, mine)}</span>`;
    }
    if (s.mode === 'jogador') {
      const g = s.game as JogadorView;
      const n = mine ? g.me.guesses.length : g.opp.count;
      const done = mine ? g.me : g.opp;
      return `<b>${n}</b>/${g.max} palpites${done.solved ? ' · acertou ✓' : done.done ? ' · acabaram' : ''}`;
    }
    if (s.mode === 'duelo') {
      const g = s.game as DueloView;
      const jogou = g.atual ? (mine ? g.atual.euPalpitei : g.atual.oppPalpitou) : false;
      return `<b>${formatPoints(mine ? g.vida.me : g.vida.opp)}</b> de vida${s.phase === 'playing' && g.atual ? (jogou ? ' · palpitou ✓' : ' · pensando…') : ''}`;
    }
    if (s.mode === 'mapas') {
      const g = s.game as MapasLiveView;
      const n = mine ? g.me.rodadas.length : g.opp.count;
      const pts = mine ? g.me.score : g.opp.score;
      const done = mine ? g.me.done : g.opp.done;
      return `<b>${formatPoints(pts)}</b> pts · ${n}/${g.total} ${g.opts?.variante === 'nome' ? 'lugares' : 'fotos'}${done ? ' · terminou ✓' : ''}`;
    }
    const g = s.game as Top5View;
    const n = mine ? g.me.attempts.length : g.opp.count;
    const done = mine ? g.me : g.opp;
    const colors = mine ? g.me.attempts.map((a) => a.colors) : g.opp.colors;
    const last = colors[colors.length - 1];
    return `<b>${n}</b>/${g.max} tentativas${done.solved ? ' · acertou ✓' : done.done ? ' · acabaram' : ''}${
      last ? `<span class="live-sq" aria-label="última tentativa">${last.map((c) => EMOJI_COR[c]).join('')}</span>` : ''
    }`;
  }

  function triviaDots(g: TriviaView, mine: boolean): string {
    return Array.from({ length: g.total }, (_, i) => {
      const r = g.rounds[i];
      if (!r) return '<i class="ld"></i>';
      const side = mine ? r.me : r.opp;
      if (!r.closed && !mine) return `<i class="ld${side.done ? ' ld-done' : ''}"></i>`;
      if (!side.done) return '<i class="ld ld-now"></i>';
      const a = side.answer;
      return a ? `<i class="ld tier-dot-${tierFor(a.rarity).id}"></i>` : '<i class="ld ld-miss"></i>';
    }).join('');
  }

  function mainHtml(): string {
    const s = v!;
    switch (s.phase) {
      case 'created':
        return s.link ? linkWaitHtml() : createdHtml();
      case 'waiting':
        return s.link ? linkWaitHtml() : s.ranked || s.torneio ? rankedWaitHtml() : waitingHtml();
      case 'ready':
        return `<div class="live-countdown"><p class="reveal-label">${s.link ? 'Seu jogo começa em' : 'Largada sincronizada'}</p>
          <p class="live-cd live-cd-reserva" data-cd>3</p><p class="muted">${esc(regraDe(s.mode, s.opts))}</p></div>`;
      case 'playing':
        return `${s.mode === 'trivia' ? triviaHtml() : s.mode === 'jogador' ? jogadorHtml() : s.mode === 'mapas' ? mapasLiveHtml() : s.mode === 'duelo' ? duelo.html(s.game as DueloView) : top5Html()}${forfeitHtml()}`;
      case 'finished':
        return noGolpeFinal() ? duelo.html(s.game as DueloView) : finishedHtml();
    }
  }

  function inviteShare(): string {
    const s = v!;
    const url = roomUrl(s.code);
    const nick = s.players[0]?.nickname ?? '';
    const mine = s.link?.me;
    const text = s.link
      ? linkInviteText(nick, s.mode, url, mine?.status === 'done' && !mine.forfeited ? soloScoreText(s.mode, mine) : undefined)
      : liveInviteText(nick, s.mode, url);
    return `<div class="lv-convite" data-share-box>
      <pre hidden>${esc(text)}</pre>
      ${copyLinkRow(url, 'Link da sala')}
      <button class="btn primary big" data-act="share-invite">Compartilhar convite</button>
      <p class="fine" role="status" data-share-status>ou passe o código <b class="lv-codigo">${esc(s.code)}</b></p>
    </div>`;
  }

  /** Por link, fora do jogo: "Jogar agora", ou o que você fez e quem falta. */
  function linkWaitHtml(): string {
    const s = v!;
    const { me: mine, opp, expiresAt } = s.link!;
    const other = s.players[opp ? 1 - s.you : -1]?.nickname;
    const left = conn ? expiresAt - conn.serverNow() : expiresAt - s.serverNow;
    const deadline = `O desafio vale por mais ${fmtLeft(left)}.`;
    const needInvite = s.players.length < 2;
    if (mine.status === 'pending') {
      const title =
        opp?.status === 'done'
          ? `${esc(other ?? 'O oponente')} já jogou. Sua vez!`
          : s.matchNo > 1
            ? 'Revanche! Sua vez'
            : needInvite
              ? 'Seu desafio está pronto'
              : `${esc(other ?? 'O oponente')} aceitou. Sua vez!`;
      return `<div class="live-wait">
        ${confrontoHtml()}
        <h1>${title}</h1>
        <button class="btn primary big" data-act="start">Jogar agora <span aria-hidden="true">→</span></button>
        ${needInvite ? `<p class="lv-ou">e mande o link — a pessoa joga quando puder</p>${inviteShare()}` : ''}
        ${regrasHtml(
          'O relógio começa depois de uma contagem de 3 s e é um jogo só (sem repetir). Fechou a aba no meio? O relógio continua — o que você fizer até o tempo acabar é o que vale.',
          deadline,
        )}
      </div>`;
    }
    const wait = needInvite
      ? 'Agora mande o link para quem você quer desafiar.'
      : opp?.status === 'pending'
        ? `Esperando <b>${esc(other ?? '')}</b> jogar…`
        : `<b>${esc(other ?? '')}</b> está jogando agora!`;
    return `<div class="live-wait">
      ${confrontoHtml()}
      <h1>${mine.forfeited ? 'Você desistiu' : 'Você já jogou'}</h1>
      <p class="live-pulse"><span class="resume-dot" aria-hidden="true"></span> ${wait}</p>
      ${needInvite ? inviteShare() : ''}
      ${regrasHtml(
        `O resultado aparece aqui quando ${needInvite ? 'o oponente' : esc(other ?? 'o oponente')} terminar — com o jogo dos dois. Pode fechar a aba: volte pelo link ou pela lista em <a href="#/1x1">1x1</a>.`,
        deadline,
      )}
    </div>`;
  }

  function createdHtml(): string {
    return `<div class="live-wait">
      ${confrontoHtml()}
      <h1>Convide alguém</h1>
      ${inviteShare()}
      ${regrasHtml('A sala fica aberta por 2 horas. Pode fechar esta aba: o link traz você de volta.')}
    </div>`;
  }

  /** Ranked: a fila já juntou os dois; a partida larga sozinha quando os dois conectam. */
  function rankedWaitHtml(): string {
    return `<div class="live-wait">
      ${confrontoHtml()}
      <h1>${v!.torneio ? 'Partida do campeonato' : 'Partida encontrada!'}</h1>
      <p class="live-pulse"><span class="resume-dot" aria-hidden="true"></span> A partida começa sozinha quando os dois entrarem.</p>
      ${regrasHtml(`Quem não aparecer em ${v!.torneio ? '3 min' : '30 s'} perde a partida. Durante a partida, ficar mais de ${tempoAbandono(v!.mode)} sem conexão conta como derrota.`)}
    </div>`;
  }

  function waitingHtml(): string {
    const s = v!;
    const mine = s.players[me()];
    const other = s.players[opp()];
    const otherMsg = !other.connected
      ? `${esc(other.nickname)} saiu da sala — o link continua valendo.`
      : other.ready
        ? `<b>${esc(other.nickname)}</b> já está pronto!`
        : `Esperando <b>${esc(other.nickname)}</b> confirmar…`;
    return `<div class="live-wait">
      ${confrontoHtml()}
      <h1>${s.matchNo > 1 ? 'Revanche!' : 'Os dois na sala!'}</h1>
      <button class="btn ${mine.ready ? '' : 'primary '}big" data-act="ready">${mine.ready ? 'Cancelar “pronto”' : 'Estou pronto'}</button>
      <p class="live-pulse">${otherMsg}</p>
      ${regrasHtml(`Quando os dois confirmarem, a partida começa em 3 segundos para os dois ao mesmo tempo. Durante a partida, ficar mais de ${tempoAbandono(v!.mode)} sem conexão conta como derrota.`)}
    </div>`;
  }

  function forfeitHtml(): string {
    return `<div class="live-forfeit">${
      confirmForfeit
        ? `<span class="muted">Desistir conta como derrota.</span>
           <button class="btn danger small" data-act="forfeit-yes">Sim, desistir</button>
           <button class="btn small" data-act="forfeit-no">Continuar</button>`
        : '<button class="btn ghost small" data-act="forfeit">Desistir da partida</button>'
    }</div>`;
  }

  // ---------------------------------------------------------- Trivia

  function triviaHtml(): string {
    const g = v!.game as TriviaView;
    const r = g.rounds[g.round];
    const p = r.prompt;
    if (triviaRound !== g.round) {
      triviaRound = g.round;
      triviaWrong = [];
      triviaFb = '';
    }
    const head = `<div class="game-head">
      <span class="game-step">Round <b>${g.round + 1}</b>/${g.total}</span>
      <span class="game-cat">${esc(p.categoryEmoji)} ${esc(p.categoryName)}</span>
      <span class="game-score">${formatPoints(g.scores[me()])} pts</span>
    </div>`;
    if (g.revealUntil !== null) {
      const last = g.round === g.total - 1;
      return `${head}<h1 class="question small">${esc(p.question)}</h1>
        <div class="live-round">
          ${duelLine(me(), r.me, !v!.link && r.me.points > r.opp.points)}
          ${v!.link ? '' : duelLine(opp(), r.opp, r.opp.points > r.me.points)}
        </div>
        <p class="live-next">${last ? 'Último round! Calculando o resultado…' : 'Próximo round em <b data-next>6</b> s'}</p>
        ${answersTable(r.answers, r.me.answerId)}`;
    }
    const timerRow = `<div class="timer-row"><div class="timer" aria-hidden="true"><div class="timer-bar"></div></div>
      <p class="timer-num"><span class="sr-only">Tempo restante: </span><span data-sec>30</span>s</p></div>`;
    if (r.me.done) {
      const a = r.me.answer;
      const box = a
        ? `<div class="reveal tier-bg-${tierFor(a.rarity).id}"><p class="reveal-label">Resposta aceita</p>
            <p class="reveal-answer">${esc(a.name)} ${tierBadge(a.rarity)}</p>
            <p class="reveal-pts">+${formatPoints(r.me.points)} <small>pts</small></p></div>`
        : `<div class="reveal miss"><p class="reveal-label">Você passou</p><p class="reveal-pts">0 <small>pts</small></p></div>`;
      return `${head}${timerRow}<h1 class="question small">${esc(p.question)}</h1>${box}
        <p class="live-pulse" data-oppwait></p>`;
    }
    return `${head}${timerRow}
      <h1 class="question">${esc(p.question)}</h1>
      <p class="meta">${p.answerCount} respostas válidas · raridade estimada</p>
      <form class="guess" autocomplete="off" data-trivia>
        <label class="sr-only" for="live-guess">Sua resposta</label>
        <input id="live-guess" data-keep="t${g.round}" type="text" placeholder="Digite sua resposta…" autocomplete="off"
          autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="send" maxlength="60" />
        <button class="btn primary" type="submit">Enviar</button>
      </form>
      <div class="feedback" role="status" aria-live="polite" data-tfb></div>
      <ul class="guesses" aria-label="Tentativas erradas" data-wrong></ul>
      <div class="hint-box" ${r.me.usedHint ? '' : 'hidden'}><b>💡 Dica:</b> ${esc(p.hint)}</div>
      <div class="actions">
        <button class="btn ghost" type="button" data-act="hint" ${r.me.usedHint ? 'disabled' : ''}>💡 Dica (−${HINT_PCT}%)</button>
        <button class="btn ghost" type="button" data-act="pass">Passar</button>
      </div>
      <p class="live-pulse" data-oppwait></p>`;
  }

  /** Avatar + apelido de um assento, para as linhas de resultado. */
  function quemHtml(seat: number): string {
    const nome = seat === me() ? (v!.players[seat]?.nickname ?? 'Você') : oppName();
    return `<span class="duel-who">${avatarHtml(v!.avatars?.[seat] ?? null, nome, 'duel-foto')}<span>${esc(nome)}</span></span>`;
  }

  function duelLine(seat: number, side: TriviaSide, won: boolean): string {
    const a = side.answer;
    return `<div class="duel-line${won ? ' won' : ''}">
      ${quemHtml(seat)}
      <span class="duel-ans">${
        a
          ? `${esc(a.name)} ${tierBadge(a.rarity)}${side.usedHint ? ' <span class="chip">💡</span>' : ''}`
          : '<span class="muted">Sem acerto</span>'
      }</span>
      <span class="res-pts">${formatPoints(side.points)}</span>
    </div>`;
  }

  function drawTriviaFeedback() {
    const fb = mainEl.querySelector<HTMLElement>('[data-tfb]');
    if (fb) fb.innerHTML = triviaFb;
    const wrong = mainEl.querySelector<HTMLElement>('[data-wrong]');
    if (wrong) wrong.innerHTML = triviaWrong.map((w) => `<li>${esc(w)}</li>`).join('');
    fb?.querySelector<HTMLButtonElement>('[data-suggest]')?.addEventListener('click', (e) => {
      const text = (e.currentTarget as HTMLElement).dataset.suggest ?? '';
      move({ t: 'answer', text, confirm: true });
    });
  }

  function wireTrivia() {
    const form = mainEl.querySelector<HTMLFormElement>('form[data-trivia]');
    drawTriviaFeedback();
    if (!form) return;
    const input = form.querySelector('input')!;
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      if (triviaWrong.some((w) => w.toLowerCase() === text.toLowerCase())) {
        triviaFb = `<span class="bad">Você já tentou “${esc(text)}”.</span>`;
        drawTriviaFeedback();
        return;
      }
      pendingText = text;
      if (move({ t: 'answer', text })) input.value = '';
      input.focus();
    });
    mainEl.querySelector('[data-act="hint"]')?.addEventListener('click', () => move({ t: 'hint' }));
    const pass = mainEl.querySelector<HTMLButtonElement>('[data-act="pass"]');
    pass?.addEventListener('click', () => {
      if (pass.dataset.sure) return void move({ t: 'pass' });
      pass.dataset.sure = '1';
      pass.textContent = 'Confirmar: passar (0 pts)';
      pass.classList.add('danger');
    });
    if (!matchMedia('(pointer: coarse)').matches) input.focus({ preventScroll: true });
  }

  // ---------------------------------------------------------- Jogador do dia

  const JD_HEAD = ['Time', 'Região', 'País', 'Função', 'Agente', 'Idade', 'Liga desde'];

  function jdBoard(rows: JogadorView['me']['guesses'], label: string, animateLast: boolean): string {
    if (!rows.length) return '<p class="jd-empty">Comece por qualquer jogador — as cores mostram o quão perto você chegou.</p>';
    return `<div class="jd-board" role="table" aria-label="${esc(label)}">
      <div class="jd-head" role="row"><span class="jd-name" role="columnheader">Jogador</span>${JD_HEAD.map((h) => `<span role="columnheader">${h}</span>`).join('')}</div>
      ${rows
        .map((r, i) => linhaHtml(r.player, r.cells as Celula[], i + 1, animateLast && i === rows.length - 1))
        .reverse()
        .join('')}
    </div>`;
  }

  function jogadorHtml(): string {
    const g = v!.game as JogadorView;
    const n = g.me.guesses.length;
    const form = g.me.done
      ? `<div class="reveal ${g.me.solved ? 'jd-win' : 'miss'}"><p class="reveal-label">${
          g.me.solved ? (n === 1 ? 'De primeira!' : `Acertou em ${n} palpites!`) : 'Seus palpites acabaram'
        }</p><p class="live-pulse" data-oppwait></p></div>`
      : `<form class="guess jd-form" autocomplete="off" data-jd>
          <div class="jd-combo">
            <label class="sr-only" for="live-jd">Nome do jogador</label>
            <input id="live-jd" data-keep="j" type="text" role="combobox" aria-expanded="false" aria-controls="live-jd-list"
              aria-autocomplete="list" placeholder="Digite o nick de um pro player…" autocapitalize="off"
              autocorrect="off" spellcheck="false" enterkeyhint="send" />
            <ul id="live-jd-list" class="jd-list" role="listbox" aria-label="Jogadores" hidden></ul>
          </div>
          <button class="btn primary" type="submit">Chutar</button>
        </form>
        <p class="feedback" role="status" aria-live="polite" data-fb>${jdFb ? `<span class="bad">${esc(jdFb)}</span>` : ''}</p>
        <p class="jd-count">Palpite <b>${n + 1}</b> de ${g.max} · <span data-oppwait></span></p>`;
    return `<div class="jd live-jd">
      <h1 class="jd-title">Quem é o pro player?</h1>
      ${form}
      ${jdBoard(g.me.guesses, 'Seus palpites', true)}
      <ul class="jd-legend" aria-label="Legenda">
        <li><span class="jd-dot jd-certo"></span>Igual</li>
        <li><span class="jd-dot jd-parcial"></span>Quase</li>
        <li><span class="jd-dot jd-errado"></span>Diferente</li>
        <li><b>↑ ↓</b> o certo é maior / menor</li>
      </ul>
    </div>`;
  }

  function wireJogador() {
    const form = mainEl.querySelector<HTMLFormElement>('form[data-jd]');
    if (!form) return;
    const g = v!.game as JogadorView;
    const input = form.querySelector<HTMLInputElement>('input')!;
    const list = form.querySelector<HTMLUListElement>('ul')!;
    const fb = mainEl.querySelector<HTMLElement>('[data-fb]')!;
    const used = g.me.guesses.map((x) => x.id);
    let opts: PlayerOption[] = [];
    let active = -1;
    const close = () => {
      list.hidden = true;
      input.setAttribute('aria-expanded', 'false');
      active = -1;
    };
    const mark = () => list.querySelectorAll('li').forEach((li, i) => li.setAttribute('aria-selected', String(i === active)));
    const update = () => {
      opts = buscarJogadores(input.value, players, used, 6);
      active = -1;
      if (!opts.length) return close();
      list.innerHTML = opts.map((p, i) => `<li id="live-jd-${i}" role="option" aria-selected="false" data-id="${esc(p.id)}">${esc(p.nome)}</li>`).join('');
      list.hidden = false;
      input.setAttribute('aria-expanded', 'true');
    };
    const guess = (p: PlayerOption) => {
      jdFb = '';
      if (move({ t: 'guess', id: p.id })) {
        input.value = '';
        close();
      }
    };
    input.addEventListener('input', () => {
      fb.textContent = '';
      update();
    });
    input.addEventListener('keydown', (e) => {
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && opts.length) {
        e.preventDefault();
        if (list.hidden) update();
        active = (active + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length;
        mark();
      } else if (e.key === 'Escape') close();
    });
    input.addEventListener('blur', () => window.setTimeout(close, 120));
    list.addEventListener('mousedown', (e) => {
      const li = (e.target as HTMLElement).closest<HTMLElement>('li[data-id]');
      if (!li) return;
      e.preventDefault();
      const p = players.find((x) => x.id === li.dataset.id);
      if (p) guess(p);
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (active >= 0 && opts[active]) return guess(opts[active]);
      const q = input.value.trim();
      if (!q) return void (fb.innerHTML = '<span class="bad">Digite o nick de um jogador.</span>');
      const exact = jogadorExato(q, players);
      if (exact && used.includes(exact.id)) return void (fb.innerHTML = `<span class="bad">Você já chutou ${esc(exact.nome)}.</span>`);
      const now = buscarJogadores(q, players, used);
      const pick = exact ?? (now.length === 1 ? now[0] : undefined);
      if (pick) return guess(pick);
      fb.innerHTML = `<span class="bad">${now.length ? 'Escolha um jogador da lista.' : 'Esse jogador não está na lista.'}</span>`;
    });
    if (!matchMedia('(pointer: coarse)').matches) input.focus({ preventScroll: true });
  }

  // ---------------------------------------------------------- Top 5

  function t5Locked(g: Top5View): Map<number, string> {
    const locked = new Map<number, string>();
    for (const a of g.me.attempts) a.colors.forEach((c, pos) => c === 'certo' && locked.set(pos, a.order[pos]));
    return locked;
  }

  function top5Html(): string {
    const g = v!.game as Top5View;
    if (t5Count !== g.me.attempts.length || t5Order.length !== 5) {
      t5Count = g.me.attempts.length;
      const last = g.me.attempts[g.me.attempts.length - 1];
      t5Order = [...(last ? last.order : g.items.map((i) => i.k).join(''))];
      t5Sel = null;
    }
    const byK = new Map(g.items.map((i) => [i.k, i]));
    const locked = t5Locked(g);
    const last = g.me.attempts[g.me.attempts.length - 1];
    const hist = g.me.attempts.length
      ? `<ol class="t5-hist" aria-label="Suas tentativas">${g.me.attempts
          .map((a, i) => `<li><span class="t5-hist-n">Tentativa ${i + 1}</span><span class="t5-hist-sq">${a.colors.map((c) => EMOJI_COR[c]).join('')}</span></li>`)
          .join('')}</ol>`
      : '';
    const head = `<p class="mm-evento" title="Os números são só deste campeonato"><span aria-hidden="true">📍</span><span class="sr-only">Campeonato: </span>${esc(g.evento)}</p><h1 class="jd-title">${esc(g.titulo)}</h1>
      <p class="lead">Os 5 primeiros em <b>${esc(g.explica)}</b>. Coloque do <b>1º</b> ao <b>5º</b> em até <b>${g.max} tentativas</b>.</p>`;
    if (g.me.done) {
      return `<div class="jd t5 live-t5">${head}
        <div class="reveal ${g.me.solved ? 'jd-win' : 'miss'}"><p class="reveal-label">${
          g.me.solved ? (t5Count === 1 ? 'De primeira!' : `Acertou na ${t5Count}ª tentativa!`) : 'Suas tentativas acabaram'
        }</p><p class="live-pulse" data-oppwait></p></div>${hist}</div>`;
    }
    const items = t5Order
      .map((k, pos) => {
        const it = byK.get(k)!;
        const lock = locked.get(pos) === k;
        const cor: Cor | null = lock ? 'certo' : last && last.order[pos] === k ? last.colors[pos] : null;
        const free = (dir: -1 | 1) => {
          for (let i = pos + dir; i >= 0 && i < 5; i += dir) if (locked.get(i) !== t5Order[i]) return i;
          return null;
        };
        return `<li class="t5-item${cor ? ` t5-${cor}` : ''}${lock ? ' t5-lock' : ''}${t5Sel === pos ? ' t5-sel' : ''}">
          <span class="t5-rank" aria-hidden="true">${pos + 1}º</span>
          <button type="button" class="t5-pick" data-pick="${pos}" ${lock ? 'disabled' : `aria-pressed="${t5Sel === pos}"`}
            aria-label="${pos + 1}º: ${esc(it.nome)} (${esc(it.time)})${lock ? ' — travado' : ''}">
            <span class="t5-nome">${esc(it.nome)}</span><span class="t5-time">${esc(it.time)}</span></button>
          ${
            lock
              ? '<span class="t5-ok" aria-hidden="true">✓</span>'
              : `<span class="t5-moves">
                  <button type="button" class="t5-mv" data-mv="${free(-1) ?? ''}" data-from="${pos}" ${free(-1) === null ? 'disabled' : ''} aria-label="Subir ${esc(it.nome)}">↑</button>
                  <button type="button" class="t5-mv" data-mv="${free(1) ?? ''}" data-from="${pos}" ${free(1) === null ? 'disabled' : ''} aria-label="Descer ${esc(it.nome)}">↓</button>
                </span>`
          }
        </li>`;
      })
      .join('');
    return `<div class="jd t5 live-t5">${head}
      <ol class="t5-list" aria-label="Sua ordem, do 1º ao 5º">${items}</ol>
      <p class="feedback" role="status" aria-live="polite" data-fb>${t5Fb ? `<span class="bad">${esc(t5Fb)}</span>` : ''}</p>
      <div class="actions"><button class="btn primary big" data-act="conferir">Conferir ordem
        <span class="t5-tent">${g.me.attempts.length + 1}/${g.max}</span></button></div>
      <p class="fine t5-dica">Toque em dois jogadores para trocá-los de lugar, ou use as setas. Verde trava a posição.</p>
      ${hist}</div>`;
  }

  function wireTop5() {
    const g = v!.game as Top5View;
    if (g.me.done) return;
    const swap = (a: number, b: number) => {
      [t5Order[a], t5Order[b]] = [t5Order[b], t5Order[a]];
      t5Sel = null;
      t5Fb = '';
      draw(true);
    };
    mainEl.querySelector('.t5-list')?.addEventListener('click', (e) => {
      const el = e.target as HTMLElement;
      const mv = el.closest<HTMLElement>('[data-mv]');
      if (mv && mv.dataset.mv !== '') {
        const from = Number(mv.dataset.from);
        const to = Number(mv.dataset.mv);
        swap(from, to);
        mainEl.querySelector<HTMLElement>(`[data-pick="${to}"]`)?.focus({ preventScroll: true });
        return;
      }
      const pick = el.closest<HTMLElement>('[data-pick]');
      if (!pick) return;
      const pos = Number(pick.dataset.pick);
      if (t5Sel === null || t5Sel === pos) {
        t5Sel = t5Sel === pos ? null : pos;
        draw(true);
        mainEl.querySelector<HTMLElement>(`[data-pick="${pos}"]`)?.focus({ preventScroll: true });
      } else swap(t5Sel, pos);
    });
    mainEl.querySelector('[data-act="conferir"]')?.addEventListener('click', () => {
      const order = t5Order.join('');
      if (g.me.attempts.some((a) => a.order === order)) {
        t5Fb = 'Você já tentou essa ordem. Troque alguém de lugar.';
        return draw(true);
      }
      t5Fb = '';
      move({ t: 'order', order });
    });
  }

  // ---------------------------------------------------------- Mapas

  function mapasLiveHtml(): string {
    const g = v!.game as MapasLiveView;
    const n = g.me.rodadas.length;
    if (mpCount !== n) {
      mpCount = n;
      mpPalpite = null;
      mpEnviando = false;
      mpMapa = null;
    }
    const regras = regras1x1(g.opts);
    const sal = g.sal ?? '';
    const callouts = g.opts?.variante === 'nome';
    const placar = `<p class="mp-status"><span>${callouts ? 'Lugar' : 'Foto'} <b>${Math.min(n + (g.me.atual ? 1 : 0), g.total)}</b> de ${g.total}</span>
      ${pontinhos(g.total, g.me.rodadas, g.me.atual ? n : -1)}<span><b>${formatPoints(g.me.score)}</b> pts</span></p>`;
    if (g.me.done) {
      return `<div class="mapas live-mapas">${placar}<div class="reveal"><p class="reveal-label">Você terminou com ${formatPoints(g.me.score)} pts</p>
        <p class="live-pulse" data-oppwait></p></div></div>`;
    }
    if (!g.me.atual) {
      const r = g.me.rodadas[n - 1];
      const mapa = mapaDe(r.mapa);
      const pista = r.foto ? { mapa: r.mapa, foto: r.foto, det: r.det, autor: r.autor } : { mapa: r.mapa, nome: r.nome, ...(r.nomePt ? { nomePt: r.nomePt } : {}) };
      return `<div class="mapas live-mapas">${placar}
        <div class="mp-jogo"><div class="mp-pista">${pistaHtml(pista, regras, sal)}</div>
          <div class="mp-lado"><p class="mp-mapa">Mapa: <b>${esc(mapa.nome)}</b></p>${minimapaHtml(mapa, urlAsset(mapa.minimapa))}
            <div class="mp-acoes">${revelaHtml(r)}<button class="btn primary big mp-confirmar" data-act="mp-next">${callouts ? 'Próximo lugar' : 'Próxima foto'} (${n + 1}/${g.total}) →</button></div>
            <p class="fine">O relógio ${callouts ? 'do próximo lugar' : 'da próxima foto'} começa quando você abrir.</p><p class="live-pulse" data-oppwait></p></div></div></div>`;
    }
    // Mapa escondido: primeiro o jogador escolhe o mapa; depois marca nele (e pode trocar).
    const escondido = g.me.atual.mapa === '';
    const idMapa = escondido ? mpMapa : g.me.atual.mapa;
    const lado = !idMapa
      ? escolhaMapaHtml()
      : `<p class="mp-mapa">${escondido ? 'Seu palpite: ' : 'Mapa: '}<b>${esc(mapaDe(idMapa).nome)}</b>${
          escondido ? ' <button type="button" class="btn small ghost mp-trocar" data-mp-trocar>Trocar mapa</button>' : ''
        }</p>${minimapaHtml(mapaDe(idMapa), urlAsset(mapaDe(idMapa).minimapa))}
          <div class="mp-acoes"><button class="btn primary big mp-confirmar" data-act="mp-pin" disabled>Clique no minimapa</button></div>${g.rascunhos ? '<p class="fine mp-vale-marcado">Não precisa confirmar: se o tempo acabar, vale o ponto marcado.</p>' : ''}`;
    return `<div class="mapas live-mapas">${placar}
      <div class="mp-jogo"><div class="mp-pista">${pistaHtml(g.me.atual, regras, sal)}
          <div class="mp-tempo"><span class="mp-tempo-barra"><span data-mp-bar></span></span><b data-mp-sec></b></div></div>
        <div class="mp-lado">${lado}
          <p class="feedback" role="status" aria-live="polite" data-fb></p><p class="live-pulse" data-oppwait></p></div></div></div>`;
  }

  function wireMapasLive() {
    const g = v!.game as MapasLiveView;
    // Mapa escondido: escolher (ou trocar) o mapa redesenha a rodada, sem mexer no relógio.
    mainEl.querySelectorAll<HTMLButtonElement>('.mp-escolha-mapa [data-mapa]').forEach((b) =>
      b.addEventListener('click', () => {
        mpMapa = b.dataset.mapa ?? null;
        mpPalpite = null;
        draw(true);
      }),
    );
    mainEl.querySelector('[data-mp-trocar]')?.addEventListener('click', () => {
      mpMapa = null;
      mpPalpite = null;
      draw(true);
    });
    const el = mainEl.querySelector<HTMLElement>('[data-minimapa]');
    if (!el) {
      // Sem minimapa (escolhendo o mapa): a foto ainda precisa do "desfoque que some".
      if (g.me.atual) animarPista(mainEl);
      return;
    }
    const btn = mainEl.querySelector<HTMLButtonElement>('[data-act="mp-pin"]');
    const enviar = () => {
      if (!mpPalpite || mpEnviando) return;
      mpEnviando = true;
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Conferindo…';
      }
      const escondido = g.me.atual?.mapa === '';
      if (escondido && !mpMapa) return void (mpEnviando = false);
      if (!move({ t: 'pin', round: g.me.rodadas.length, p: escondido ? [mpPalpite.x, mpPalpite.y, mpMapa] : [mpPalpite.x, mpPalpite.y] })) mpEnviando = false;
    };
    // O ponto marcado vai para o servidor mesmo sem confirmar: se o tempo acabar, é ele que vale.
    const rodada = g.me.rodadas.length;
    const mapaEscondido = g.me.atual?.mapa === '';
    const rascunho = rascunhoAdiado(() => {
      if (!g.rascunhos || !mpPalpite || mpEnviando || (mapaEscondido && !mpMapa)) return;
      move({ t: 'pin', round: rodada, rascunho: true, p: mapaEscondido ? [mpPalpite.x, mpPalpite.y, mpMapa] : [mpPalpite.x, mpPalpite.y] });
    });
    const mm = montarMinimapa(el, {
      onPalpite: g.me.atual
        ? (p) => {
            mpPalpite = p;
            rascunho();
            if (btn && !mpEnviando) {
              btn.disabled = false;
              btn.textContent = 'Confirmar palpite';
            }
          }
        : undefined,
      onConfirmar: enviar,
    });
    btn?.addEventListener('click', enviar);
    if (!g.me.atual) {
      const r = g.me.rodadas[g.me.rodadas.length - 1];
      pistaInteira(mainEl);
      mm.revelar(r, r.palpite ? [{ p: { x: r.palpite[0], y: r.palpite[1] }, tipo: 'palpite' }] : []);
      const next = mainEl.querySelector<HTMLButtonElement>('[data-act="mp-next"]');
      next?.addEventListener('click', () => {
        next.disabled = true;
        if (!move({ t: 'next' })) next.disabled = false;
      });
      next?.focus({ preventScroll: true });
    } else {
      animarPista(mainEl);
      if (mpPalpite) mm.setPalpite(mpPalpite);
      const f = mainEl.querySelector<HTMLImageElement>('[data-foto]');
      if (f && !f.complete) f.decoding = 'sync';
    }
  }

  // ---------------------------------------------------------- resultado

  /** Duelo decidido por vida zerada: diz quem zerou quem, em qual rodada e com quanto de dano. */
  function motivoDuelo(): string | null {
    const s = v!;
    const g = s.mode === 'duelo' ? (s.game as DueloView | undefined) : undefined;
    const r = g?.rodadas[g.rodadas.length - 1];
    if (!g || !r || s.result?.reason !== 'vida' || !r.alvo || (g.vida.me > 0 && g.vida.opp > 0)) return null;
    const n = g.rodadas.length;
    return r.alvo === 'opp'
      ? `Você zerou a vida de ${oppName()} na rodada ${n}, com um golpe de ${formatPoints(r.dano)}.`
      : `${oppName()} zerou a sua vida na rodada ${n}, com um golpe de ${formatPoints(r.dano)}.`;
  }

  function finishedHtml(): string {
    const s = v!;
    const res = s.result!;
    const meSeat = me();
    const oSeat = opp();
    const meName = s.players[meSeat].nickname;
    const oName = oppName();
    const winnerName = res.winner === null ? null : s.players[res.winner]?.nickname ?? null;
    const loserName = res.winner === null ? null : s.players[1 - res.winner]?.nickname ?? null;
    const [tom, headline] =
      res.reason === 'abandono_duplo'
        ? ['empate', 'Abandonada']
        : res.winner === null
          ? ['empate', 'Empate']
          : res.winner === meSeat
            ? ['vitoria', 'Vitória']
            : ['derrota', 'Derrota'];
    const wantMe = s.rematch.includes(meSeat);
    const wantOpp = s.rematch.includes(oSeat);
    const oppGone = !s.players[oSeat]?.connected;
    const rematch = s.torneio
      ? `<a class="btn primary big" href="#/torneio/${esc(s.torneio)}">Voltar ao campeonato</a>`
      : s.ranked
      ? `<a class="btn primary big" href="#/ranked" data-rk-de-novo>Jogar de novo</a>
         `
      : s.link
      ? `<button class="btn primary big" data-act="rematch" title="Vira um desafio novo: cada um joga quando puder">Revanche ⏳</button>`
      : wantMe
      ? `<button class="btn big" disabled>Revanche pedida ✓</button><p class="live-pulse">Esperando ${esc(oName)} aceitar…${oppGone ? ' (está sem conexão)' : ''}</p>`
      : `<button class="btn primary big" data-act="rematch">${wantOpp ? 'Aceitar revanche ⚔️' : 'Pedir revanche ⚔️'}</button>${
          wantOpp ? `<p class="live-pulse"><b>${esc(oName)}</b> quer revanche!</p>` : oppGone ? `<p class="fine">${esc(oName)} saiu da sala.</p>` : ''
        }`;
    const shareText = [
      s.torneio ? '🏆 Trivia VLR · Campeonato (Duelo de Mapas)' : s.ranked ? '🏅 Trivia VLR · Competitivo (Duelo de Mapas)' : `${s.link ? '⏳' : '⚔️'} Trivia VLR · ${KIND_LABEL[s.kind]} de ${LIVE_MODE_LABEL[s.mode]}`,
      `${res.winner === meSeat ? '🏆 ' : ''}${meName} ${scoreShort(meSeat)} × ${scoreShort(oSeat)} ${oName}${res.winner === oSeat ? ' 🏆' : ''}`,
      s.torneio ? 'Acompanhe a chave:' : s.ranked ? 'Vem pro competitivo:' : 'Me desafia também:',
      `${location.href.split('#')[0]}${s.torneio ? `#/torneio/${s.torneio}` : s.ranked ? '#/ranked' : '#/1x1'}`,
    ].join('\n');
    return `<div class="live-result">
      <h1 class="lv-fim lv-fim-${tom}">${headline}</h1>
      ${confrontoHtml()}
      <p class="lv-motivo">${esc(motivoDuelo() ?? reasonText(res.reason, s.mode, winnerName, loserName))}</p>
      ${s.ranked ? '<div data-rk-fim></div>' : ''}
      <div class="live-rematch">${rematch}</div>
      <div class="lv-acoes" data-share-box>
        <pre hidden>${esc(shareText)}</pre>
        <button class="btn small" data-act="share-result">Compartilhar</button>
        ${s.ranked || s.torneio ? '' : '<a class="btn small ghost" href="#/1x1">Novo desafio</a><a class="btn small ghost" href="#/ranking/1x1">Ranking</a>'}
        <a class="btn small ghost" href="#/">Jogos</a>
        <p class="fine" role="status" data-share-status></p>
      </div>
      ${revealHtml()}
    </div>`;
  }

  /**
   * Competitivo, partida acabada: mostra o grupo da semana com a posição mudando. O servidor grava o
   * resultado logo depois de avisar o fim, então a busca insiste um pouco até a partida aparecer.
   */
  /** No resultado (depois do golpe final), o boneco de quem venceu bem grande na tela, uma vez por partida. */
  function telaDeVitoria() {
    const s = v;
    if (!s || s.phase !== 'finished' || !s.result || noGolpeFinal() || s.result.reason === 'abandono_duplo') return;
    const lado = (seat: number) => ({ nick: s.players[seat]?.nickname ?? '?', avatar: s.avatars?.[seat] ?? null, pixel: s.pixels?.[seat] ?? null });
    const w = s.result.winner;
    mostrarVitoria(`${code}:${s.matchNo}:${s.result.endedAt}`, {
      vencedores: w === null ? [] : [lado(w)],
      empatados: [lado(me()), lado(opp())],
      voce: w === me(),
      perdeu: w !== null && w !== me(),
    });
  }

  function fimDoRanked() {
    const s = v!;
    const el = mainEl.querySelector<HTMLElement>('[data-rk-fim]');
    if (!el || !s.ranked || s.phase !== 'finished' || !s.result) return;
    if (fimRanked === 'erro') return;
    if (fimRanked) {
      pararSubida = montarSubida(el, fimRanked, !fimAnimado);
      fimAnimado = true;
      return;
    }
    el.innerHTML = '<p class="rkf-espera">Atualizando o seu rating…</p>';
    if (fimBuscando) return;
    fimBuscando = true;
    const fim = s.result.endedAt;
    const buscar = async (tentativa: number) => {
      const r = await getRankedMe();
      if (!alive) return;
      const chegou = r.ok && !!r.data.lastMatch && r.data.lastMatch.at >= fim;
      if (!chegou && tentativa < 5) return void window.setTimeout(() => void buscar(tentativa + 1), 1200);
      fimRanked = chegou && r.ok ? r.data : 'erro';
      const alvo = mainEl.querySelector<HTMLElement>('[data-rk-fim]');
      if (!alvo) return;
      if (fimRanked === 'erro') alvo.innerHTML = '';
      else {
        pararSubida = montarSubida(alvo, fimRanked, true);
        fimAnimado = true;
        // Era a última partida de colocação: a tela inteira com a liga em que o jogador caiu.
        // Ou o rating passou de faixa nesta partida: o brasão do elo novo.
        if (!mostrarColocacao(fimRanked)) mostrarMudancaDeElo(fimRanked);
      }
    };
    void buscar(0);
  }

  function scoreShort(seat: number): string {
    const s = v!;
    const o = s.result!.outcomes[seat];
    if (s.mode === 'trivia' || s.mode === 'mapas') return `${formatPoints(o.score)} pts`;
    if (s.mode === 'duelo') return `${formatPoints(o.score)} ❤️`;
    if (o.status === 'abandono' || o.status === 'desistiu') return '🏳️';
    return o.solved ? `${o.attempts}/${s.mode === 'jogador' ? 8 : MAX_TENTATIVAS}` : 'X';
  }

  function revealHtml(): string {
    const s = v!;
    if (!s.game) return '';
    if (s.mode === 'trivia') {
      const g = s.game as TriviaView;
      const rows = g.rounds
        .map((r, i) => {
          const p = r.prompt;
          return `<li class="res-row"><div class="res-top"><span class="res-n">${i + 1}</span><span class="res-q">${esc(p.question)}</span></div>
            ${duelLine(me(), r.me, r.me.points > r.opp.points)}
            ${duelLine(opp(), r.opp, r.opp.points > r.me.points)}
            ${answersTable(r.answers, r.me.answerId)}</li>`;
        })
        .join('');
      return `<h2>Round a round</h2><ol class="res-list">${rows}</ol>`;
    }
    if (s.mode === 'duelo') return duelo.resumoHtml(s.game as DueloView);
    if (s.mode === 'mapas') {
      const g = s.game as MapasLiveView;
      const theirs = g.opp.rodadas ?? [];
      const rows = g.me.rodadas
        .map((r, i) => {
          const o = theirs[i];
          const linha = (seat: number, x: RodadaRevelada | undefined, won: boolean) =>
            `<div class="duel-line${won ? ' won' : ''}">${quemHtml(seat)}
              <span class="duel-ans">${x ? (x.dist === null ? '<span class="muted">sem palpite</span>' : `a ${x.dist} px`) : '—'}</span>
              <span class="res-pts">${formatPoints(x?.pontos ?? 0)}</span></div>`;
          return `<li class="res-row"><div class="res-top"><span class="res-n">${i + 1}</span>
            <span class="res-q">${esc(nomeExibido(r))} <span class="muted">· ${esc(mapaDe(r.mapa).nome)}</span></span></div>
            ${linha(me(), r, r.pontos > (o?.pontos ?? 0))}
            ${linha(opp(), o, (o?.pontos ?? 0) > r.pontos)}</li>`;
        })
        .join('');
      return `<h2>Foto a foto</h2><ol class="res-list">${rows}</ol>`;
    }
    if (s.mode === 'jogador') {
      const g = s.game as JogadorView;
      const secret = g.secret;
      return `<div class="jd live-jd">
        ${secret ? `<div class="reveal"><p class="reveal-label">O jogador era</p>
          <p class="reveal-answer"><span aria-hidden="true">${bandeira(secret.pais)}</span> ${esc(secret.nome)}</p>
          <p class="reveal-why">${esc(resumoJogador(secret))}</p></div>` : ''}
        <h2>Seus palpites</h2>${jdBoard(g.me.guesses, 'Seus palpites', false)}
        ${g.opp.guesses ? `<h2>Palpites de ${esc(oppName())}</h2>${jdBoard(g.opp.guesses, `Palpites de ${oppName()}`, false)}` : ''}
      </div>`;
    }
    const g = s.game as Top5View;
    const answer = (g.answer ?? [])
      .map((a, i) => `<li class="t5-item t5-certo"><span class="t5-rank" aria-hidden="true">${i + 1}º</span>
        <span class="t5-pick"><span class="t5-nome">${esc(a.nome)}</span><span class="t5-time">${esc(a.time)}</span></span>
        <b class="t5-valor">${esc(a.valor)}</b></li>`)
      .join('');
    const sq = (list: Cor[][]) => list.map((c) => c.map((x) => EMOJI_COR[x]).join('')).join('<br>');
    return `<div class="jd t5 live-t5"><p class="t5-evento"><b>📍 ${esc(g.evento)}</b> · ${esc(g.titulo)}</p>
      <h2>A ordem certa</h2><ol class="t5-list t5-resposta">${answer}</ol>
      <div class="live-sqs"><div>${quemHtml(me())}<p>${sq(g.me.attempts.map((a) => a.colors)) || '—'}</p></div>
        <div>${quemHtml(opp())}<p>${sq(g.opp.colors) || '—'}</p></div></div></div>`;
  }

  // ---------------------------------------------------------- eventos

  function wireMain() {
    const s = v!;
    mainEl.querySelector('[data-act="share-invite"]')?.addEventListener('click', (e) => {
      const box = (e.currentTarget as HTMLElement).closest<HTMLElement>('[data-share-box]')!;
      void shareOrCopy(box.querySelector('pre')!.textContent ?? '', box.querySelector<HTMLElement>('[data-share-status]')!);
    });
    mainEl.querySelector('[data-act="share-result"]')?.addEventListener('click', (e) => {
      const box = (e.currentTarget as HTMLElement).closest<HTMLElement>('[data-share-box]')!;
      void shareOrCopy(box.querySelector('pre')!.textContent ?? '', box.querySelector<HTMLElement>('[data-share-status]')!);
    });
    mainEl.querySelector('[data-act="ready"]')?.addEventListener('click', () => send({ t: 'ready', ready: !s.players[me()].ready }));
    mainEl.querySelector('[data-act="start"]')?.addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).disabled = true;
      if (!send({ t: 'start' })) (e.currentTarget as HTMLButtonElement).disabled = false;
    });
    wireCopyLink(mainEl, mainEl.querySelector<HTMLElement>('[data-share-status]'));
    mainEl.querySelector('[data-act="rematch"]')?.addEventListener('click', () => send({ t: 'rematch' }));
    // Competitivo: "Jogar de novo" abre a tela do competitivo já na fila (ela lê e apaga este aviso; ver ranked.ts).
    mainEl.querySelector('[data-rk-de-novo]')?.addEventListener('click', () => {
      try {
        sessionStorage.setItem('triviavlr:rk-de-novo', '1');
      } catch {
        /* sem sessionStorage: só abre o competitivo */
      }
    });
    mainEl.querySelector('[data-act="forfeit"]')?.addEventListener('click', () => {
      confirmForfeit = true;
      draw(true);
      mainEl.querySelector<HTMLElement>('[data-act="forfeit-no"]')?.focus();
    });
    mainEl.querySelector('[data-act="forfeit-no"]')?.addEventListener('click', () => {
      confirmForfeit = false;
      draw(true);
    });
    mainEl.querySelector('[data-act="forfeit-yes"]')?.addEventListener('click', () => {
      confirmForfeit = false;
      send({ t: 'forfeit' });
    });
    if (noGolpeFinal()) {
      duelo.wire(s.game as DueloView);
      mainEl.querySelector('[data-du-resultado]')?.addEventListener('click', verResultado);
    }
    if (s.phase === 'playing' && s.game) {
      if (s.mode === 'trivia') wireTrivia();
      else if (s.mode === 'jogador') wireJogador();
      else if (s.mode === 'mapas') wireMapasLive();
      else if (s.mode === 'duelo') duelo.wire(s.game as DueloView);
      else wireTop5();
    }
  }

  /** Pedaços que mudam sem redesenhar a área principal (ex.: "o oponente já respondeu"). */
  function liveBits() {
    const s = v;
    if (!s?.game) return;
    const el = mainEl.querySelector<HTMLElement>('[data-oppwait]');
    if (!el) return;
    const name = esc(oppName());
    if (s.link) {
      // Por link o oponente joga em outra hora: só a situação dele, sem o jogo.
      const o = s.link.opp;
      el.innerHTML = !o
        ? 'Depois é a vez de quem receber o link.'
        : o.status === 'pending'
          ? `${name} ainda não jogou.`
          : o.status === 'done'
            ? `${name} já jogou: ${esc(soloScoreText(s.mode, o))}.`
            : `${name} está jogando agora.`;
      return;
    }
    if (s.mode === 'trivia') {
      const g = s.game as TriviaView;
      const op = g.rounds[g.round]?.opp;
      el.innerHTML = op?.done ? `${name} já respondeu (+${formatPoints(op.points)} pts).` : `${name} ainda está pensando…`;
    } else if (s.mode === 'mapas') {
      const g = s.game as MapasLiveView;
      el.innerHTML = g.opp.done
        ? `${name} já terminou: ${formatPoints(g.opp.score)} pts.`
        : `${name}: ${g.opp.count}/${g.total} ${g.opts?.variante === 'nome' ? 'lugares' : 'fotos'} · ${formatPoints(g.opp.score)} pts`;
    } else {
      const g = s.game as JogadorView | Top5View;
      const unit = s.mode === 'jogador' ? 'palpite' : 'tentativa';
      el.innerHTML = g.opp.done
        ? `${name} já terminou${g.opp.solved ? ` (acertou em ${g.opp.count})` : ''}.`
        : `${name}: ${g.opp.count} ${unit}${g.opp.count === 1 ? '' : 's'} até agora…`;
    }
  }

  /** Relógios (contagem regressiva, tempo do round, pausa entre rounds), pelo relógio do servidor. */
  const largada = criarContagem(() => root);
  let largando = false;
  function tickClock() {
    if (!v || !conn) return;
    const now = conn.serverNow();
    // A música de tensão é só da rodada valendo: partida acabou (ou ainda não começou), silêncio.
    if (v.phase !== 'playing' || v.mode !== 'duelo') pararMusica();
    if (v.phase === 'ready' && v.startsAt) {
      const cd = mainEl.querySelector<HTMLElement>('[data-cd]');
      const n = String(Math.max(1, Math.ceil((v.startsAt - now) / 1000)));
      if (cd && cd.textContent !== n) cd.textContent = n;
      // A contagem grande por cima da tela (a mesma do Duelo), com som.
      largada.mostrar(n);
      largando = true;
      // Alarme atrasado: pede o estado (no máximo 1x por segundo).
      if (now >= v.startsAt + 1500 && Date.now() - lastSync > 1000) {
        lastSync = Date.now();
        conn.send({ t: 'sync' });
      }
    }
    if (v.phase !== 'ready' && largando) {
      largando = false;
      // Começou: "GO!" (o Duelo mostra o dele ao abrir a primeira rodada).
      if (v.phase === 'playing' && v.mode !== 'duelo') largada.mostrar('GO!');
      else largada.mostrar('');
    }
    if (v.phase === 'playing' && v.mode === 'trivia' && v.game) {
      const g = v.game as TriviaView;
      const bar = mainEl.querySelector<HTMLElement>('.timer-bar');
      const sec = mainEl.querySelector<HTMLElement>('[data-sec]');
      if (bar && sec) {
        const left = Math.max(0, g.roundEnd - now);
        bar.style.transform = `scaleX(${left / (g.roundEnd - g.roundStart)})`;
        const secs = Math.ceil(left / 1000);
        if (sec.textContent !== String(secs)) sec.textContent = String(secs);
        mainEl.querySelector('.timer-row')?.classList.toggle('low', secs <= 5);
      }
      const next = mainEl.querySelector<HTMLElement>('[data-next]');
      if (next && g.revealUntil) next.textContent = String(Math.max(0, Math.ceil((g.revealUntil - now) / 1000)));
    }
    if (v.phase === 'playing' && v.mode === 'mapas' && v.game) {
      const g = v.game as MapasLiveView;
      const bar = mainEl.querySelector<HTMLElement>('[data-mp-bar]');
      const sec = mainEl.querySelector<HTMLElement>('[data-mp-sec]');
      if (bar && sec && g.me.roundAt !== null) {
        const left = Math.max(0, g.me.roundAt + g.rodadaMs - now);
        bar.style.width = `${(left / g.rodadaMs) * 100}%`;
        sec.textContent = `${Math.ceil(left / 1000)}s`;
        sec.closest('.mp-tempo')?.classList.toggle('mp-tempo-fim', left < 10_000);
        // O servidor fecha a rodada no alarme; se ele atrasar, pede o estado.
        if (left <= 0 && Date.now() - lastSync > 1500) {
          lastSync = Date.now();
          conn.send({ t: 'sync' });
        }
      }
    }
    if (v.phase === 'playing' && v.mode === 'duelo' && v.game) duelo.tick(v.game as DueloView, now);
    if (v.phase === 'playing' && v.mode !== 'trivia' && v.mode !== 'duelo' && v.endsAt) {
      const left = v.endsAt - now;
      const el = mainEl.querySelector<HTMLElement>('[data-left]');
      if (el) el.textContent = fmtClock(left);
      else {
        const host = mainEl.querySelector<HTMLElement>('.live-forfeit');
        host?.insertAdjacentHTML('afterbegin', `<span class="live-left">⏱ <b data-left>${fmtClock(left)}</b></span>`);
      }
    }
    if (status !== 'online' && v.phase === 'playing') {
      connEl.title = v.link
        ? 'Sem conexão: o relógio continua correndo — volte logo.'
        : `Sem conexão: volte em até ${tempoAbandono(v.mode)} para não perder por abandono.`;
    }
  }

  return () => {
    alive = false;
    window.clearInterval(timer);
    pararSubida();
    duelo.destroy();
    clearTimeout(golpeFinalTimer);
    largada.destroy();
    conn?.close();
    setEstadoPresenca('online');
  };
}
