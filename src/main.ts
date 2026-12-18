import { abrirDica } from './ui/dica';
import './style.css';
import { abertura } from './ui/intro';
import {
  archiveDates,
  dailyNumber,
  dateKeyInSaoPaulo,
  formatDateBR,
  LAUNCH_DATE,
  msUntilNextDaily,
  hashString,
} from './game/daily';
import { MAX_POINTS_PER_GAME, PROMPTS_PER_GAME, SECONDS_PER_PROMPT, formatPoints, tierFor } from './game/scoring';
import { MAX_PALPITES } from './game/jogador';
import { computeJogadorStats, computeStats, loadStore, saveStore, type GameRecord, type JogadorState, type JogadorStats, type Store } from './game/storage';
import { shareText } from './game/share';
import {
  NICK_MAX,
  challengeResults,
  cleanNick,
  decodeChallenge,
  duelText,
  encodeChallenge,
  inviteText,
  samePrompts,
  totalPoints,
  type Challenge,
} from './game/challenge';
import type { PromptResult } from './game/storage';
import { mountGame, squares } from './ui/game';
import { answersTable, avisoTemporadaHtml, copyLinkRow, esc, loadingHtml, reportLink, shareOrCopy, showFailure, wireCopyLink, zonesLegend } from './ui/html';
import { mountJogador } from './ui/jogador';
import { mountTop5 } from './ui/top5';
import { mountMaiorMenor } from './ui/maiormenor';
import { mountLinha } from './ui/linha';
import { mountConexoes } from './ui/conexoes';
import { mountTrajetoria } from './ui/trajetoria';
import { mountAgente } from './ui/agente';
import { mountHabilidade } from './ui/habilidade';
import { mountArma } from './ui/arma';
import { mountFrase } from './ui/frase';
import { mountRankingDia } from './ui/ranking-dia';
import { mountFlash } from './ui/flash';
import { sequenciaDe } from './game/streak';
import { CARTAS_FLASH, MAX_OLHADAS, NIVEIS_FLASH, OLHADAS_FLASH, statsFlash, textoOlhada } from './game/flash';
import { MAX_PALPITES_TRAJ } from './game/trajetoria';
import { MAX_PALPITES_AG } from './game/agente';
import { ERROS_FUNCAO, ERROS_TECLA, MAX_PALPITES_HAB } from './game/habilidade';
import { MAX_PALPITES_ARMA, PERTO_ARMA } from './game/arma';
import { ERROS_FUNCAO_FRASE, ERROS_GENERO_FRASE, MAX_PALPITES_FRASE, SITUACOES } from './game/frase';
import { MAX_TENTATIVAS_RK, OPCOES_RK } from './game/rankingdia';
import { MAX_ERROS } from './game/conexoes';
import { RODADAS_DIARIA, computeMMStats } from './game/maiormenor';
import { MAX_TENTATIVAS } from './game/top5';
import { DIFICULDADES, RODADAS_MAPAS, isDificuldade, type Dificuldade, type Variante } from './game/mapas';
import { modesMenu } from './ui/modes';
import { isOwner } from './ui/numeros';
import { isAbaAdmin, mountAdminPage, type AbaAdmin } from './ui/admin';
import { iniciarMenuConta } from './ui/menu-conta';
import { fimDoDiaHtml, ligarContagem } from './ui/fim-dia';
import { iniciarMenuTopo, navHtml } from './ui/nav';
import { iniciarJogoRolando } from './ui/jogo-rolando';
import { iniciarReporteLugar } from './ui/reporte-lugar';
import { annotateTriviaRounds, annotateTriviaStats, mountRankingPage, mountRankingPanel } from './ui/ranking';
import { mountApoie } from './ui/apoie';
import { isAbaConta, mountConta } from './ui/conta';
import { getLoginInfo, isProvider } from './online/auth';
import { editarMeuPixel } from './ui/editar-pixel';
import { liveInviteBox, mountLiveCreate, mountLiveLobby, mountLiveRoom } from './ui/live';
import { LINK_DAYS } from './online/live';
import { mountStreamHost, mountStreamLobby } from './ui/stream-host';
import { mountStreamViewer } from './ui/stream-viewer';
import { mountStreamOverlay } from './ui/stream-overlay';
import { mountSubathonPanel, mountSubathonSetup } from './ui/subathon';
import { mountSubathonOverlay } from './ui/subathon-overlay';
import { mountVsPanel, mountVsSetup } from './ui/vs';
import { mountVsOverlay } from './ui/vs-overlay';
import { ACCOUNT_EVENT, flushQueue, getAccount, onlineEnabled, queueResult } from './online/api';
import { triviaPayload } from './online/payload';
import { ativarCartazRanked, rankedTeaserHtml } from './ui/ranked-teaser';
import { avatarHtml, emblemaHtml, fotoGuardada, fotoVelha, getRankedMe, guardarFoto, ligaGuardada, meuBoneco } from './online/ranked';
import { codigoPixel } from './game/avatar-pixel';
import { pixelGiroHtml } from './ui/avatar-pixel';
import { mostrarVirada } from './ui/ranked-fx';
import { mountRankedLigas } from './ui/ranked-ligas';
import { iniciarBarraAmigos, setEstadoPresenca } from './ui/amigos-barra';
import { iniciarChat } from './ui/chat';
import { iniciarFogo } from './ui/fogo';
import { iniciarAvisoDeSkins } from './ui/skin-nova';
import { mountConvite } from './ui/convite';
import { mountIndique } from './ui/indique';
import { mountPasse } from './ui/passe';
import { iniciarAvisoPasse } from './ui/aviso-passe';
import { iniciarPontoPasse } from './ui/passe-ponto';
import { resgatarPendente } from './online/convite';
import { mountRankedPartida } from './ui/ranked-partida';
import { mountAssistir } from './ui/assistir';
import { mountTorneio, mountTorneios } from './ui/torneio';
import { mountTorneioTelas } from './ui/torneio-telas';
import { mountRoyale, mountRoyaleNovo } from './ui/royale';
import { mountDuplasNova, mountDuplasRoom } from './ui/duplas';
import { mountRankedPerfil } from './ui/ranked-perfil';
import { mountRanked } from './ui/ranked';
import {
  triviaCategories,
  triviaDailyAnswers,
  triviaDeal,
  triviaPrompts,
  triviaReveal,
  cachedPrompt,
  type CategoryInfo,
  type PlayResult,
  type PublicAnswer,
  type PublicPrompt,
} from './online/play';
import { confirmar } from './ui/confirmar';

// Abertura do site (a marca grande que encolhe até o topo): começa já, antes de montar a página.
abertura();

const main = document.getElementById('main')!;
let store: Store = loadStore();
let cleanup: (() => void) | null = null;
/** Última partida extra (ilimitado/categoria) para mostrar o resultado. */
let lastExtra: GameRecord | null = null;

const today = () => dateKeyInSaoPaulo();
/** Telas assíncronas: a resposta do servidor só desenha se o jogador ainda estiver na mesma tela. */
let viewSeq = 0;
const stillOn = (seq: number) => seq === viewSeq;

function setTitle(t: string) {
  document.title = t ? `${t} · Trivia VLR` : 'Trivia VLR — jogos diários de Valorant';
}

function go(hash: string) {
  if (location.hash === hash) route();
  else location.hash = hash;
}

// ---------------------------------------------------------------- Início

// Tema pixel (prévia): por enquanto só no hub. Ligado por padrão; o link no fim do hub volta ao clássico.
const TEMA_PIXEL_KEY = 'trivia-vlr:tema-pixel';
function temaPixel(): boolean {
  try {
    return localStorage.getItem(TEMA_PIXEL_KEY) !== '0';
  } catch {
    return true;
  }
}

/**
 * No topo do hub (tema pixel): quem tem conta vê o próprio boneco girando (o avatar pixel ou o sorteado pelo
 * apelido; clicar abre o editor); quem não tem, o mascote. Com a API ativa, clicar no mascote abre o Entrar
 * e, entrando, o editor do avatar.
 */
function meuGiroHtml(): string {
  const acc = onlineEnabled() ? getAccount() : null;
  // Todo mundo tem um boneco: o avatar pixel ou, sem um, o sorteado pelo apelido (até antes de buscar a foto).
  const px = acc ? meuBoneco(acc.nickname) : null;
  if (!acc && onlineEnabled())
    return '<button type="button" class="px-mascote px-mascote-btn" data-px-entrar title="Entrar e montar o seu avatar" aria-label="Entrar e montar o seu avatar"></button>';
  if (!acc || !px) return '<span class="px-mascote" aria-hidden="true"></span>';
  return `<button type="button" class="px-meu" data-px-meu title="Editar avatar" aria-label="Editar avatar">${pixelGiroHtml(px, 'px-meu-giro', `Avatar de ${acc.nickname}`)}</button>`;
}

function viewHub() {
  setTitle('');
  const t = today();
  main.innerHTML = `
    <section class="hero hub">
      ${meuGiroHtml()}
      <h1>Escolha o seu <em>jogo</em>.</h1>
      <p class="lead">Jogos diários de Valorant e VCT, em português. Cada um tem um desafio novo por dia —
        igual para todo mundo — e modos para jogar à vontade.</p>
      ${modesMenu(store, t)}
      ${rankedTeaserHtml()}
      ${onlineEnabled() ? '<p class="hub-rank"><a class="btn" href="#/ranking">🏆 Ranking global</a></p>' : ''}
      <p class="px-alternar"><button type="button" class="link-btn" data-tema-pixel>${temaPixel() ? 'Ver tema clássico' : 'Ver tema pixel'}</button></p>
    </section>`;
  // Sem conta: o mascote abre o Entrar; entrou, o hub se redesenha com o boneco dele e o editor já abre.
  main.querySelector<HTMLButtonElement>('[data-px-entrar]')?.addEventListener('click', async () => {
    const { abrirEntrar } = await import('./ui/entrar');
    if (!(await abrirEntrar()) || !getAccount()) return;
    if (location.hash !== '' && location.hash !== '#/') return;
    route();
    main.querySelector<HTMLButtonElement>('[data-px-meu]')?.click();
  });
  main.querySelector<HTMLButtonElement>('[data-px-meu]')?.addEventListener('click', async (e) => {
    // Salvo: o hub se redesenha com o boneco novo girando.
    const acc = getAccount();
    if (!acc) return;
    const atual = codigoPixel(meuBoneco(acc.nickname));
    if ((await editarMeuPixel(e.currentTarget as HTMLButtonElement, atual)) && (location.hash === '' || location.hash === '#/')) route();
  });
  main.querySelector('[data-tema-pixel]')?.addEventListener('click', () => {
    localStorage.setItem(TEMA_PIXEL_KEY, temaPixel() ? '0' : '1');
    route();
  });
  void ativarCartazRanked(main);
}

function viewHome() {
  setTitle('Trivia');
  const t = today();
  const done = store.dailies[t];
  const stats = computeStats(store, t);
  const inProg = store.inProgress;
  const resume =
    inProg && inProg.mode !== 'diaria'
      ? `<a class="resume" href="${resumeHref(inProg.mode, inProg.key)}">
          <span class="resume-dot" aria-hidden="true"></span>
          Partida em andamento · round ${inProg.results.length + 1} de ${inProg.total ?? inProg.promptIds.length}
          <span class="resume-go">Continuar →</span></a>`
      : '';
  main.innerHTML = `
    <section class="hero">
      <p class="pill"><span class="pill-dot" aria-hidden="true"></span>Diária #${dailyNumber(t)} · ${formatDateBR(t)}</p>
      <h1>Pense no que <em>ninguém</em> pensou.</h1>
      <p class="lead">${PROMPTS_PER_GAME} rounds de ${SECONDS_PER_PROMPT} segundos. Qualquer resposta certa vale —
        mas as mais raras valem muito mais.</p>
      <div class="hero-actions">
        <a class="btn primary big" href="#/diaria">${done ? 'Ver meu resultado de hoje' : 'Jogar a diária'} <span aria-hidden="true">→</span></a>
        <a class="btn big" href="#/ilimitado">Modo ilimitado</a>
        <a class="btn big" href="${onlineEnabled() ? '#/1x1' : '#/desafio'}">⚔️ Desafio 1x1</a>
        <a class="btn big" href="#/arquivo">📚 Arquivo</a>
      </div>
      ${resume}
      ${avisoTemporadaHtml()}
      <div class="tiles">
        ${
          done
            ? `<div class="tile tile-accent"><span class="tile-label">Hoje</span><b>${formatPoints(done.score)}</b>
                <span class="tile-sub">${squares(done)}</span></div>`
            : `<div class="tile"><span class="tile-label">Máximo</span><b>${formatPoints(MAX_POINTS_PER_GAME)}</b>
                <span class="tile-sub">pontos por partida</span></div>`
        }
        <div class="tile"><span class="tile-label">🔥 Sequência</span><b>${stats.currentStreak}</b>
          <span class="tile-sub">recorde: ${stats.bestStreak}</span></div>
        <div class="tile"><span class="tile-label">Próxima diária</span><b data-countdown>--:--:--</b>
          <span class="tile-sub">meia-noite de Brasília</span></div>
      </div>
    </section>

    <section class="section">
      <div class="section-head">
        <h2>Zonas de pontuação</h2>
        <p>Raridade = % dos jogadores que deram aquela resposta. Menor %, mais pontos.
          <a href="#/como-jogar">Regras completas →</a></p>
      </div>
      ${zonesLegend()}
    </section>

    <section class="section" data-cats>
      <div class="section-head">
        <h2>Jogar por categoria</h2>
        <p class="muted" data-cats-sub>Carregando categorias…</p>
      </div>
      <div class="cat-grid" data-cats-grid></div>
    </section>`;

  // As categorias (nomes e quantas perguntas) vêm do servidor; as perguntas, só na hora de jogar.
  const seq = viewSeq;
  void triviaCategories().then((r) => {
    if (!stillOn(seq)) return;
    const sub = main.querySelector<HTMLElement>('[data-cats-sub]');
    const grid = main.querySelector<HTMLElement>('[data-cats-grid]');
    if (!sub || !grid) return;
    if (!r.ok) {
      sub.textContent = r.offline ? 'Sem conexão: os jogos precisam de internet para carregar as perguntas.' : r.error;
      return;
    }
    sub.classList.remove('muted');
    sub.textContent = `${r.data.categories.length} categorias · ${r.data.total} rounds no total`;
    grid.innerHTML = r.data.categories
      .map(
        (c) => `<a class="cat" href="#/categoria/${esc(c.id)}" style="--hue:${hashString(c.id) % 360}">
          <span class="cat-emoji" aria-hidden="true">${esc(c.emoji)}</span>
          <span class="cat-name">${esc(c.name)}</span>
          <span class="cat-desc">${esc(c.description)}</span>
          <span class="cat-foot"><span class="cat-count">${c.count} rounds</span><span class="cat-go" aria-hidden="true">→</span></span>
        </a>`,
      )
      .join('');
  });

  const cd = main.querySelector<HTMLElement>('[data-countdown]')!;
  const tick = () => {
    const ms = msUntilNextDaily();
    const h = Math.floor(ms / 3600000);
    const m = Math.floor((ms % 3600000) / 60000);
    const sec = Math.floor((ms % 60000) / 1000);
    cd.textContent = [h, m, sec].map((n) => String(n).padStart(2, '0')).join(':');
    if (ms <= 1000) window.setTimeout(route, 1500);
  };
  tick();
  const id = window.setInterval(tick, 1000);
  cleanup = () => window.clearInterval(id);
}

function resumeHref(mode: string, key: string): string {
  if (mode === 'arquivo') return `#/arquivo/${key}`;
  if (mode === 'categoria') return `#/categoria/${key}`;
  if (mode === 'ilimitado') return '#/ilimitado';
  if (mode === 'desafio') return `#/desafio/${key}`;
  return '#/diaria';
}

// ---------------------------------------------------------------- Partidas

/**
 * Onde a partida da Trivia é desenhada: abaixo de um link de volta para a tela inicial dela
 * (não há mais barra do jogo no topo; sem isso, o caminho seria Jogos → Trivia).
 */
function topoTriviaHtml(aba: 'diaria' | 'livre' | null): string {
  return `<div class="voltar-jogo"><a class="btn small" href="#/trivia">← Início da Trivia</a>
      <nav class="jd-tabs" aria-label="Modo">
        <a href="#/diaria"${aba === 'diaria' ? ' aria-current="page"' : ''}>Diário</a>
        <a href="#/ilimitado"${aba === 'livre' ? ' aria-current="page"' : ''}>Modo livre</a></nav>
    </div>`;
}

function palcoTrivia(aba: 'diaria' | 'livre' | null): HTMLElement {
  main.innerHTML = `${topoTriviaHtml(aba)}<div data-palco></div>`;
  return main.querySelector<HTMLElement>('[data-palco]')!;
}

function startDaily() {
  const t = today();
  if (store.dailies[t]) return viewResult(store.dailies[t]);
  setTitle(`Diária #${dailyNumber(t)}`);
  cleanup = mountGame(palcoTrivia('diaria'), store, {
    mode: 'diaria',
    key: t,
    title: `Diária #${dailyNumber(t)}`,
    subtitle: `${formatDateBR(t)} · a mesma para todo mundo hoje`,
    source: { kind: 'daily', date: t, total: PROMPTS_PER_GAME },
    onFinish: (rec) => viewResult(rec),
  });
}

function startArchive(key: string) {
  const t = today();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || key < LAUNCH_DATE || key > t) return viewNotFound();
  if (key === t) return go('#/diaria');
  const played = store.archive[key] ?? store.dailies[key];
  if (played) return viewResult(played);
  setTitle(`Arquivo #${dailyNumber(key)}`);
  cleanup = mountGame(palcoTrivia(null), store, {
    mode: 'arquivo',
    key,
    title: `Diária #${dailyNumber(key)} (arquivo)`,
    subtitle: `${formatDateBR(key)} · não conta para a sequência`,
    source: { kind: 'daily', date: key, total: PROMPTS_PER_GAME },
    onFinish: (rec) => viewResult(rec),
  });
}

/**
 * Partida nova do ilimitado / categoria: o servidor sorteia (sem mandar respostas), evitando
 * as perguntas recentes deste navegador. Retomada: usa a partida salva.
 */
function startExtra(mode: 'ilimitado' | 'categoria', cat: CategoryInfo | null) {
  const ip = store.inProgress;
  const resuming = ip?.mode === mode && (mode === 'ilimitado' || ip.key === cat?.id);
  const mount = (key: string, ids: string[]) => {
    cleanup = mountGame(palcoTrivia(mode === 'ilimitado' ? 'livre' : null), store, {
      mode,
      key,
      title: cat ? `${cat.emoji} ${cat.name}` : 'Modo ilimitado',
      subtitle: cat ? cat.description : 'Rounds aleatórios de todas as categorias',
      source: { kind: 'ids', ids },
      onFinish: (rec) => {
        lastExtra = rec;
        viewResult(rec);
      },
    });
  };
  if (resuming) return mount(ip!.key, ip!.promptIds);
  const seq = viewSeq;
  main.innerHTML = loadingHtml('Sorteando as perguntas…');
  void triviaDeal(cat?.id ?? null, store.recent).then((r) => {
    if (!stillOn(seq)) return;
    if (!r.ok) return showFailure(main, r, () => route());
    mount(cat ? cat.id : String(Date.now()), r.data.prompts.map((p) => p.id));
  });
}

function startUnlimited() {
  setTitle('Ilimitado');
  startExtra('ilimitado', null);
}

function startCategory(id: string) {
  const seq = viewSeq;
  main.innerHTML = loadingHtml();
  void triviaCategories().then((r) => {
    if (!stillOn(seq)) return;
    if (!r.ok) return showFailure(main, r, () => route());
    const cat = r.data.categories.find((c) => c.id === id);
    if (!cat) return viewNotFound();
    setTitle(cat.name);
    startExtra('categoria', cat);
  });
}

// ---------------------------------------------------------------- Resultado

function modeLabel(rec: GameRecord): string {
  if (rec.mode === 'diaria') return `Diária #${dailyNumber(rec.key)} · ${formatDateBR(rec.key)}`;
  if (rec.mode === 'arquivo') return `Arquivo · Diária #${dailyNumber(rec.key)} · ${formatDateBR(rec.key)}`;
  if (rec.mode === 'categoria') return `Categoria · ${categoryName(rec) ?? rec.key}`;
  if (rec.mode === 'desafio') return 'Desafio 1x1';
  return 'Modo ilimitado';
}

/** Nome da categoria de uma partida por categoria (vem do enunciado guardado). */
const categoryName = (rec: GameRecord) => cachedPrompt(rec.promptIds[0] ?? '')?.categoryName;

/** Enunciados + gabaritos das perguntas de uma partida já terminada (gabarito null = não carregou). */
interface Review {
  prompts: Map<string, PublicPrompt>;
  answers: Record<string, PublicAnswer[]> | null;
}

async function loadReview(ids: string[]): Promise<PlayResult<Review>> {
  const [pr, ar] = await Promise.all([triviaPrompts(ids), triviaReveal(ids)]);
  if (!pr.ok) return pr;
  return { ok: true, data: { prompts: new Map(pr.data.prompts.map((p) => [p.id, p])), answers: ar.ok ? ar.data : null } };
}

function verdict(score: number): string {
  const pct = score / MAX_POINTS_PER_GAME;
  if (pct >= 0.8) return 'Radiante. Ninguém pensou nisso.';
  if (pct >= 0.6) return 'Imortal! Respostas fora da curva.';
  if (pct >= 0.4) return 'Diamante. Bom faro para o raro.';
  if (pct >= 0.2) return 'Ouro. Dá para arriscar mais!';
  return 'Ferro… mas amanhã tem mais.';
}

function viewResult(rec: GameRecord) {
  cleanup?.();
  cleanup = null;
  store = loadStore();
  setTitle('Resultado');
  const catName = rec.mode === 'categoria' ? categoryName(rec) : undefined;
  const text = shareText(rec, catName);
  const hits = rec.results.filter((r) => r.answerId).length;
  // Só a diária (do dia ou de ontem, dentro do prazo) entra no ranking global.
  const ranked = rec.mode === 'diaria' && onlineEnabled();
  const rowsHtml = (rv: Review | null) =>
    rec.results
      .map((r, i) => {
        const p = rv?.prompts.get(r.promptId);
        const answers = rv?.answers?.[r.promptId];
        const name = answers?.find((x) => x.id === r.answerId)?.name ?? r.answerName;
        const t = r.answerId && r.rarity !== null ? tierFor(r.rarity) : null;
        return `<li class="res-row">
        <div class="res-top">
          <span class="res-n">${i + 1}</span>
          <span class="res-q">${p ? esc(p.question) : '<span class="muted">Pergunta não carregou</span>'}</span>
          <span class="res-pts">${formatPoints(r.points)}</span>
        </div>
        <div class="res-a">${
          t
            ? `${esc(name ?? '')} <span class="tier tier-${t.id}">${t.name}</span>${r.usedHint ? ' <span class="chip">💡 dica</span>' : ''}`
            : '<span class="muted">Sem acerto</span>'
        }</div>
        ${ranked ? `<p class="res-real" data-real="${esc(r.promptId)}"></p><p class="res-real fine" data-top="${esc(r.promptId)}"></p>` : ''}
        ${p ? answersTable(rv?.answers ? (answers ?? []) : null, r.answerId) : ''}
        ${p ? reportLink(p, r.guesses ?? []) : ''}
      </li>`;
      })
      .join('');

  const again =
    rec.mode === 'categoria'
      ? `<a class="btn" href="#/categoria/${esc(rec.key)}" data-new>Jogar de novo</a>`
      : `<a class="btn" href="#/ilimitado" data-new>${rec.mode === 'ilimitado' ? 'Jogar de novo' : 'Modo ilimitado'}</a>`;

  main.innerHTML = `
    ${topoTriviaHtml(rec.mode === 'diaria' && rec.key === today() ? 'diaria' : rec.mode === 'ilimitado' ? 'livre' : null)}
    <section class="card result">
      <p class="eyebrow">${esc(modeLabel(rec))}</p>
      <p class="big-score"><b>${formatPoints(rec.score)}</b> <span>/ ${formatPoints(MAX_POINTS_PER_GAME)}</span></p>
      <p class="squares" aria-label="${hits} de ${rec.results.length} acertos">${squares(rec)}</p>
      <p class="lead">${verdict(rec.score)} ${hits}/${rec.results.length} acertos.</p>
      ${rec.mode === 'diaria' && rec.key === today() ? fimDoDiaHtml({ feito: 'Diária de hoje concluída', proximo: 'Próxima diária' }) : ''}
      <div class="share">
        <pre class="share-text" aria-label="Texto para compartilhar">${esc(text)}</pre>
        <button class="btn primary" data-act="share">Compartilhar resultado</button>
        <p class="fine" role="status" data-share-status>O card não mostra as respostas — sem spoiler.</p>
      </div>
      ${ranked ? '<div data-rk-panel></div>' : ''}
      ${liveInviteBox('trivia')}
      ${challengeBox(onlineEnabled() ? 'Ou desafie com estas mesmas perguntas' : undefined)}
      <div class="hero-actions">${again}<a class="btn" href="#/arquivo">Arquivo</a><a class="btn" href="#/estatisticas">Estatísticas</a><a class="btn" href="#/trivia">Início da Trivia</a></div>
    </section>
    <section class="card">
      <h2>Suas respostas</h2>
      <ol class="res-list" data-res-list>${rowsHtml(null)}</ol>
    </section>`;

  ligarContagem(main);
  wireShare(main.querySelector<HTMLElement>('.share')!, text);
  wireChallengeBox(rec);
  // Enunciados e gabaritos vêm do servidor (ou do que já ficou guardado ao terminar a partida).
  const seq = viewSeq;
  const reviewed = loadReview(rec.results.map((r) => r.promptId)).then((r) => {
    if (!stillOn(seq)) return;
    const list = main.querySelector<HTMLElement>('[data-res-list]');
    if (list && r.ok) list.innerHTML = rowsHtml(r.data);
  });
  if (ranked) {
    const payload = triviaPayload(rec);
    if (payload) queueResult(rec.key, payload); // idempotente: já enviado = ignora
    const view = main;
    let statsLoaded = false;
    mountRankingPanel(view.querySelector('[data-rk-panel]'), 'trivia_daily', rec.key, (server) => {
      // As anotações entram nas linhas da lista: espera a lista final estar desenhada.
      void reviewed.then(() => {
        if (!stillOn(seq)) return;
        annotateTriviaRounds(view, server);
        if (!statsLoaded) {
          statsLoaded = true;
          void annotateTriviaStats(view, rec.key);
        }
      });
    });
  }
  // "Jogar de novo" precisa forçar uma partida nova mesmo com o mesmo hash.
  main.querySelector('[data-new]')?.addEventListener('click', (e) => {
    const href = (e.currentTarget as HTMLAnchorElement).getAttribute('href')!;
    if (location.hash === href) {
      e.preventDefault();
      route();
    }
  });
  main.focus();
}

// ---------------------------------------------------------------- Desafio 1x1

/** Copia (ou abre o compartilhamento nativo no celular) e avisa no elemento [data-share-status]. */
function wireShare(box: HTMLElement, text: string) {
  box.querySelector('[data-act="share"]')!.addEventListener('click', () => {
    void shareOrCopy(text, box.querySelector<HTMLElement>('[data-share-status]')!);
  });
}

const challengeUrl = (code: string) => `${location.href.split('#')[0]}#/desafio/${code}`;

function challengeBox(title = 'Desafie alguém no 1x1'): string {
  return `<div class="duel-box" data-duel-box>
      <p class="duel-box-title"><span aria-hidden="true">⚔️</span> ${esc(title)}</p>
      <p class="muted">A pessoa joga <b>estas mesmas perguntas</b> e vocês comparam round a round.
        Seu placar só aparece para ela no fim.</p>
      <form class="guess duel-form" autocomplete="off">
        <label class="sr-only" for="nick">Seu apelido</label>
        <input id="nick" type="text" placeholder="Seu apelido" maxlength="${NICK_MAX}" value="${esc(store.nick)}"
          autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done" />
        <button class="btn primary" type="submit">Criar link</button>
      </form>
      <div class="share" data-duel-out hidden>
        <pre class="share-text" aria-label="Convite para compartilhar"></pre>
        <button class="btn primary" data-act="share">Copiar convite</button>
        <div data-link-slot></div>
        <p class="fine" role="status" data-share-status>O link não mostra seu placar nem suas respostas.</p>
      </div>
    </div>`;
}

function wireChallengeBox(rec: GameRecord) {
  const box = main.querySelector<HTMLElement>('[data-duel-box]');
  if (!box) return;
  const out = box.querySelector<HTMLElement>('[data-duel-out]')!;
  let text = '';
  box.querySelector('form')!.addEventListener('submit', (e) => {
    e.preventDefault();
    const nick = cleanNick(box.querySelector<HTMLInputElement>('#nick')!.value);
    const code = encodeChallenge(nick, rec);
    store = loadStore();
    store.nick = nick;
    store.sent = [code, ...store.sent.filter((c) => c !== code)].slice(0, 50);
    saveStore(store);
    text = inviteText(nick, challengeUrl(code));
    out.querySelector('pre')!.textContent = text;
    // Também só o link, para quem quer colar sem a mensagem.
    const slot = out.querySelector<HTMLElement>('[data-link-slot]')!;
    slot.innerHTML = copyLinkRow(challengeUrl(code));
    wireCopyLink(slot, out.querySelector<HTMLElement>('[data-share-status]'));
    out.hidden = false;
    out.querySelector<HTMLButtonElement>('[data-act="share"]')!.focus();
  });
  // O texto muda a cada "Criar link", então o botão lê o valor atual.
  out.querySelector('[data-act="share"]')!.addEventListener('click', async () => {
    const status = out.querySelector<HTMLElement>('[data-share-status]')!;
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) {
        await navigator.share({ text });
        return;
      }
      await navigator.clipboard.writeText(text);
      status.textContent = 'Convite copiado! Mande para quem você quer desafiar.';
    } catch {
      status.textContent = 'Não deu para copiar automaticamente — selecione o texto acima.';
    }
  });
}

function viewChallengeHome() {
  setTitle('Desafio 1x1');
  const t = today();
  const daily = store.dailies[t];
  main.innerHTML = `<section class="card prose">
    <p class="eyebrow">Desafio por link</p>
    <h1>⚔️ Desafio 1x1</h1>
    ${
      onlineEnabled()
        ? `<div class="live-cta" style="--hue:352"><p class="live-cta-title">1x1 na Trivia, no Jogador do dia, no Top 5 e nos Mapas</p>
            <p class="muted"><b>Ao vivo</b>: vocês largam juntos e veem o placar um do outro. <b>Offline</b>: cada um joga
              quando puder (até ${LINK_DAYS} dias) e o resultado aparece para os dois. Os dois contam no ranking do 1x1.</p>
            <a class="btn primary" href="#/1x1">Abrir o 1x1 <span aria-hidden="true">→</span></a></div>
          <h2>Ou desafie com as perguntas que você jogou</h2>`
        : ''
    }
    <p class="lead">Mesmas perguntas, duas cabeças. Ganha quem pensar nas respostas <b>mais raras</b>.</p>
    <ol class="steps">
      <li><b>Jogue uma partida</b> — a diária ou uma aleatória.</li>
      <li>No resultado, clique em <b>Criar link</b> e mande para quem você quer desafiar.</li>
      <li>A pessoa joga as mesmas perguntas e vê o <b>placar comparado</b>, round a round.</li>
    </ol>
    <div class="hero-actions">
      <a class="btn primary big" href="#/ilimitado" data-fresh>Jogar partida nova <span aria-hidden="true">→</span></a>
      <a class="btn big" href="#/diaria">${daily ? 'Desafiar com a diária de hoje' : 'Jogar a diária'}</a>
    </div>
    <p class="fine">Funciona sem cadastro: o desafio vai inteiro dentro do link, e a pessoa joga quando
      puder (precisa de internet, como todos os jogos). Em live, o chat pode abrir o mesmo link e todo mundo joga contra o seu placar.</p>
  </section>`;
  main.querySelector('[data-fresh]')!.addEventListener('click', () => {
    lastExtra = null;
  });
}

function findMyRecord(code: string, ids: string[]): GameRecord | undefined {
  if (store.challenges[code]) return store.challenges[code];
  const all = [
    ...Object.values(store.challenges),
    ...Object.values(store.dailies),
    ...Object.values(store.archive),
    ...store.extras,
  ];
  return all.find((r) => samePrompts(r.promptIds, ids));
}

const challengeGone = () => {
  setTitle('Desafio 1x1');
  main.innerHTML = `<section class="card"><h1>Este desafio não abre mais</h1>
    <p class="lead">O link está incompleto ou é de uma versão antiga das perguntas. Peça um link novo — ou crie o seu.</p>
    <a class="btn primary" href="#/desafio">Criar um desafio</a></section>`;
};

/** Busca os gabaritos (a partida já acabou), calcula o placar de quem desafiou e mostra o duelo. */
function showDuel(code: string, ch: Challenge, mine: GameRecord) {
  const seq = viewSeq;
  const ids = ch.rounds.map((r) => r.promptId);
  main.innerHTML = loadingHtml('Comparando os placares…');
  void loadReview(ids).then((r) => {
    if (!stillOn(seq)) return;
    if (!r.ok) return showFailure(main, r, () => showDuel(code, ch, mine));
    const answers = r.data.answers;
    if (!answers) return showFailure(main, { offline: true, error: '' }, () => showDuel(code, ch, mine));
    const theirs = challengeResults(ch, { get: (id) => (answers[id] ? { answers: answers[id] } : undefined) });
    if (!theirs) return challengeGone();
    viewDuel(code, ch, theirs, mine, r.data);
  });
}

function openChallenge(code: string) {
  const ch = decodeChallenge(code);
  if (!ch) return challengeGone();
  const ids = ch.rounds.map((r) => r.promptId);
  const mine = findMyRecord(code, ids);
  if (store.sent.includes(code)) return viewOwnChallenge(code, ch, mine);
  if (mine) return showDuel(code, ch, mine);

  const who = ch.name || 'Desafiante';
  setTitle(`Desafio de ${who}`);
  const t = today();
  const seq = viewSeq;
  main.innerHTML = loadingHtml('Abrindo o desafio…');
  // O servidor confere se as perguntas existem e diz se o desafio é a diária de hoje (sem mandar respostas).
  void triviaPrompts(ids, true).then((r) => {
    if (!stillOn(seq)) return;
    if (!r.ok) return r.status === 404 || r.status === 400 ? challengeGone() : showFailure(main, r, () => route());
    // Se o desafio é a diária de hoje, jogar aqui também vale como a diária (e não estraga a surpresa).
    const isToday = r.data.daily === t;
    cleanup = mountGame(main, store, {
      mode: isToday ? 'diaria' : 'desafio',
      key: isToday ? t : code,
      title: `⚔️ Desafio de ${who}`,
      subtitle: isToday ? 'É a diária de hoje · o placar aparece no fim' : 'Mesmas perguntas · o placar aparece no fim',
      source: isToday ? { kind: 'daily', date: t, total: PROMPTS_PER_GAME } : { kind: 'ids', ids },
      onFinish: (rec) => showDuel(code, ch, rec),
    });
  });
}

function viewOwnChallenge(code: string, ch: Challenge, mine: GameRecord | undefined) {
  setTitle('Seu desafio');
  const text = inviteText(ch.name, challengeUrl(code));
  main.innerHTML = `<section class="card result">
    <p class="eyebrow">Desafio 1x1</p>
    <h1>Este desafio é seu</h1>
    <p class="lead">Mande o link para quem você quer enfrentar. Quando a pessoa terminar, ela vê o placar comparado
      — peça o print ou o link de revanche.</p>
    ${mine ? `<p class="big-score"><b>${formatPoints(mine.score)}</b> <span>seu placar</span></p><p class="squares">${squares(mine)}</p>` : ''}
    <div class="share">
      <pre class="share-text" aria-label="Convite para compartilhar">${esc(text)}</pre>
      <button class="btn primary" data-act="share">Copiar convite</button>
      ${copyLinkRow(challengeUrl(code))}
      <p class="fine" role="status" data-share-status>O link não mostra seu placar nem suas respostas.</p>
    </div>
    <div class="hero-actions"><a class="btn" href="#/desafio">Novo desafio</a><a class="btn" href="#/trivia">Início da Trivia</a></div>
  </section>`;
  wireShare(main.querySelector<HTMLElement>('.share')!, text);
  wireCopyLink(main, main.querySelector<HTMLElement>('[data-share-status]'));
}

function viewDuel(code: string, ch: Challenge, theirs: PromptResult[], mine: GameRecord, rv: Review) {
  cleanup?.();
  cleanup = null;
  store = loadStore();
  setTitle('Resultado do 1x1');
  const meName = store.nick || 'Você';
  const themName = ch.name || 'Desafiante';
  const a = mine.score;
  const b = totalPoints(theirs);
  const headline = a === b ? 'Empate!' : a > b ? 'Você venceu! 🏆' : `${themName} venceu.`;
  const sub =
    a === b
      ? 'Mesma pontuação. Só uma revanche resolve.'
      : `Diferença de ${formatPoints(Math.abs(a - b))} pontos. ${a > b ? 'Manda o print.' : 'Pede revanche.'}`;
  const text = duelText({ name: meName, results: mine.results }, { name: themName, results: theirs }, challengeUrl(code));

  const line = (name: string, r: PromptResult | undefined, answers: PublicAnswer[], won: boolean) => {
    const ans = answers.find((x) => x.id === r?.answerId);
    const t = ans ? tierFor(ans.rarity) : null;
    return `<div class="duel-line${won ? ' won' : ''}">
        <span class="duel-who">${esc(name)}</span>
        <span class="duel-ans">${
          ans && t
            ? `${esc(ans.name)} <span class="tier tier-${t.id}">${t.name}</span>${r!.usedHint ? ' <span class="chip">💡</span>' : ''}`
            : '<span class="muted">Sem acerto</span>'
        }</span>
        <span class="res-pts">${formatPoints(r?.points ?? 0)}</span>
      </div>`;
  };
  let myRounds = 0;
  let theirRounds = 0;
  const rows = theirs
    .map((their, i) => {
      const p = rv.prompts.get(their.promptId);
      const answers = rv.answers?.[their.promptId] ?? [];
      if (!p) return '';
      const my = mine.results.find((r) => r.promptId === their.promptId);
      const mp = my?.points ?? 0;
      if (mp > their.points) myRounds++;
      else if (their.points > mp) theirRounds++;
      return `<li class="res-row">
        <div class="res-top"><span class="res-n">${i + 1}</span><span class="res-q">${esc(p.question)}</span></div>
        ${line(meName, my, answers, mp > their.points)}
        ${line(themName, their, answers, their.points > mp)}
        ${answersTable(answers, my?.answerId ?? null)}
      </li>`;
    })
    .join('');

  const side = (name: string, score: number, sq: string, won: boolean) =>
    `<div class="duel-side${won ? ' won' : ''}">
      <span class="duel-name">${esc(name)}</span>
      <b>${formatPoints(score)}</b>
      <span class="duel-squares" aria-hidden="true">${sq}</span>
    </div>`;

  main.innerHTML = `
    <section class="card result">
      <p class="eyebrow">Desafio 1x1</p>
      <h1 class="duel-headline">${esc(headline)}</h1>
      <div class="duel-score">
        ${side(meName, a, squares(mine), a > b)}
        <span class="duel-x" aria-hidden="true">×</span>
        ${side(themName, b, squares({ results: theirs } as GameRecord), b > a)}
      </div>
      <p class="lead">${esc(sub)} Rounds: ${myRounds} a ${theirRounds}.</p>
      <div class="share">
        <pre class="share-text" aria-label="Texto para compartilhar">${esc(text)}</pre>
        <button class="btn primary" data-act="share">Compartilhar o resultado</button>
        <p class="fine" role="status" data-share-status>Sem spoiler: quem abrir o link joga as mesmas perguntas.</p>
      </div>
      ${challengeBox('Revanche: desafie com o seu placar')}
      <div class="hero-actions"><a class="btn" href="#/desafio">Novo desafio</a><a class="btn" href="#/trivia">Início da Trivia</a></div>
    </section>
    <section class="card">
      <h2>Round a round</h2>
      <ol class="res-list">${rows}</ol>
    </section>`;
  wireShare(main.querySelector<HTMLElement>('.share')!, text);
  wireChallengeBox(mine);
  main.focus();
}

// ---------------------------------------------------------------- Jogador do dia

function startJogador(mode: 'diaria' | 'livre') {
  const t = today();
  setTitle(mode === 'diaria' ? `Jogador do dia #${dailyNumber(t)}` : 'Jogador do dia · modo livre');
  cleanup = mountJogador(main, store, { mode, today: t });
}

// ---------------------------------------------------------------- Top 5

function startTop5(mode: 'diaria' | 'livre') {
  const t = today();
  setTitle(mode === 'diaria' ? `Top 5 #${dailyNumber(t)}` : 'Top 5 · modo livre');
  cleanup = mountTop5(main, store, { mode, today: t });
}

// ---------------------------------------------------------------- Maior ou menor

function startMaiorMenor(mode: 'diaria' | 'livre') {
  const t = today();
  setTitle(mode === 'diaria' ? `Maior ou menor #${dailyNumber(t)}` : 'Maior ou menor · modo livre');
  cleanup = mountMaiorMenor(main, store, { mode, today: t });
}

// ---------------------------------------------------------------- Linha do tempo, Conexões e Trajetória

function startLinha(mode: 'diaria' | 'livre') {
  const t = today();
  setTitle(mode === 'diaria' ? `Linha do tempo #${dailyNumber(t)}` : 'Linha do tempo · modo livre');
  cleanup = mountLinha(main, store, { mode, today: t });
}

function startConexoes(mode: 'diaria' | 'livre') {
  const t = today();
  setTitle(mode === 'diaria' ? `Conexões #${dailyNumber(t)}` : 'Conexões · modo livre');
  cleanup = mountConexoes(main, store, { mode, today: t });
}

function startTrajetoria(mode: 'diaria' | 'livre') {
  const t = today();
  setTitle(mode === 'diaria' ? `Trajetória #${dailyNumber(t)}` : 'Trajetória · modo livre');
  cleanup = mountTrajetoria(main, store, { mode, today: t });
}

function startAgente(mode: 'diaria' | 'livre') {
  const t = today();
  setTitle(mode === 'diaria' ? `Agente do dia #${dailyNumber(t)}` : 'Agente do dia · modo livre');
  cleanup = mountAgente(main, store, { mode, today: t });
}

function startFrase(mode: 'diaria' | 'livre') {
  const t = today();
  setTitle(mode === 'diaria' ? `Frase do dia #${dailyNumber(t)}` : 'Frase do dia · modo livre');
  cleanup = mountFrase(main, store, { mode, today: t });
}

function startRankingDia(mode: 'diaria' | 'livre') {
  const t = today();
  setTitle(mode === 'diaria' ? `Ranking do dia #${dailyNumber(t)}` : 'Ranking do dia · modo livre');
  cleanup = mountRankingDia(main, store, { mode, today: t });
}

function startArma(mode: 'diaria' | 'livre') {
  const t = today();
  setTitle(mode === 'diaria' ? `Arma do dia #${dailyNumber(t)}` : 'Arma do dia · modo livre');
  cleanup = mountArma(main, store, { mode, today: t });
}

function startHabilidade(mode: 'diaria' | 'livre') {
  const t = today();
  setTitle(mode === 'diaria' ? `Habilidade do dia #${dailyNumber(t)}` : 'Habilidade do dia · modo livre');
  cleanup = mountHabilidade(main, store, { mode, today: t });
}

function startFlash() {
  const t = today();
  setTitle(`Flash #${dailyNumber(t)}`);
  cleanup = mountFlash(main, store, { today: t });
}

// ---------------------------------------------------------------- Mapas (beta)

type TelaMapas =
  | { tela: 'jogos' | Variante }
  | { tela: 'jogo'; variante: Variante; dificuldade: Dificuldade }
  | { tela: 'diario'; data?: string }
  | { tela: 'arquivo' };

/**
 * Modo Mapas (chunk separado). Primeiro escolhe-se o jogo (#/mapas: Fotos ou Callouts), depois
 * a dificuldade (#/mapas/fotos, #/mapas/callouts; o Difícil é o padrão) e só então entra-se
 * no jogo (#/mapas/fotos/dificil…). O diário fica em #/mapas/diario.
 */
function startMapas(t0: TelaMapas) {
  const t = today();
  setTitle(
    t0.tela === 'diario'
      ? `Mapas · diário #${dailyNumber(t0.data ?? t)}`
      : t0.tela === 'arquivo'
        ? 'Mapas · arquivo de diários'
      : t0.tela === 'jogo'
        ? `Mapas · ${t0.variante === 'nome' ? 'Lugares' : 'Fotos'} (${DIFICULDADES[t0.dificuldade].nome})`
        : t0.tela === 'jogos'
          ? 'Mapas'
          : `Mapas · ${t0.tela === 'nome' ? 'Lugares' : 'Fotos'}`,
  );
  const seq = viewSeq;
  main.innerHTML = loadingHtml('Abrindo os mapas…');
  import('./ui/mapas')
    .then(({ mountMapas, mountMapasArquivo, mountMapasMenu }) => {
      if (!stillOn(seq)) return;
      if (t0.tela === 'diario') cleanup = mountMapas(main, store, { modo: 'diario', today: t, data: t0.data });
      else if (t0.tela === 'arquivo') cleanup = mountMapasArquivo(main, store, { today: t });
      else if (t0.tela === 'jogo') cleanup = mountMapas(main, store, { modo: 'solo', variante: t0.variante, dificuldade: t0.dificuldade, today: t });
      else cleanup = mountMapasMenu(main, store, { tela: t0.tela, today: t });
    })
    .catch(() => {
      if (!stillOn(seq)) return;
      showFailure(main, { offline: true, error: '' }, () => route());
    });
}

/** Envio de fotos de mapa pelos jogadores (`#/mapas/enviar`), em chunk separado. */
function startMapasEnviar() {
  setTitle('Mapas · enviar uma foto');
  const seq = viewSeq;
  main.innerHTML = loadingHtml('Abrindo o envio de fotos…');
  import('./ui/mapas-enviar')
    .then(({ mountMapasEnviar }) => {
      if (!stillOn(seq)) return;
      cleanup = mountMapasEnviar(main);
    })
    .catch(() => {
      if (!stillOn(seq)) return;
      showFailure(main, { offline: true, error: '' }, () => route());
    });
}

/** Desafio semanal de mapas (`#/mapas/semanal`), em chunk separado. */
function startMapasSemanal() {
  setTitle('Mapas · desafio semanal');
  const seq = viewSeq;
  main.innerHTML = loadingHtml('Abrindo o desafio da semana…');
  import('./ui/mapas-semanal')
    .then(({ mountMapasSemanal }) => {
      if (!stillOn(seq)) return;
      cleanup = mountMapasSemanal(main, store);
    })
    .catch(() => {
      if (!stillOn(seq)) return;
      showFailure(main, { offline: true, error: '' }, () => route());
    });
}

/** Sobreposição do OBS do Mapas no chat (`#/mapas/chat/overlay/CODIGO?k=`), em chunk separado. */
function startMapasOverlay(code: string, query: string) {
  setTitle(`Sobreposição Mapas ${code.toUpperCase()}`);
  const seq = viewSeq;
  import('./ui/mapas-overlay')
    .then(({ mountMapasOverlay }) => {
      if (!stillOn(seq)) return;
      cleanup = mountMapasOverlay(main, code, query);
    })
    .catch(() => {
      if (!stillOn(seq)) return;
      showFailure(main, { offline: true, error: '' }, () => route());
    });
}

/** Mapas no chat da live (`#/mapas/chat`), também em chunk separado. */
function startMapasChat() {
  setTitle('Mapas no chat');
  const seq = viewSeq;
  main.innerHTML = loadingHtml('Abrindo os mapas…');
  import('./ui/mapas-chat')
    .then(({ mountMapasChat }) => {
      if (!stillOn(seq)) return;
      cleanup = mountMapasChat(main);
    })
    .catch(() => {
      if (!stillOn(seq)) return;
      showFailure(main, { offline: true, error: '' }, () => route());
    });
}

// ---------------------------------------------------------------- Arquivo

function viewArchive() {
  setTitle('Arquivo');
  const t = today();
  const dates = archiveDates(t);
  const list = dates.length
    ? dates
        .map((k) => {
          const rec = store.dailies[k] ?? store.archive[k];
          const status = rec
            ? `<span class="arc-score">${formatPoints(rec.score)} pts</span> <span class="arc-sq">${squares(rec)}</span>`
            : '<span class="muted">Não jogada</span>';
          const revealed = store.revealed.includes(k);
          return `<li class="arc-row">
            <div><b>#${dailyNumber(k)}</b> · ${formatDateBR(k)}</div>
            <div class="arc-status">${status}</div>
            <div class="arc-actions">
              <a class="btn small${rec ? '' : ' primary'}" href="#/arquivo/${k}">${rec ? 'Ver' : 'Jogar'}</a>
              ${rec || revealed ? '' : `<a class="btn small ghost" href="#/arquivo/${k}/respostas">Respostas</a>`}
            </div>
          </li>`;
        })
        .join('')
    : '<li class="muted">Ainda não há dailies anteriores — o Trivia VLR começou hoje! Volte amanhã.</li>';
  main.innerHTML = `<section class="card">
    <h1>Arquivo de dailies</h1>
    <p>Jogue as diárias que você perdeu. Partidas do arquivo entram nas estatísticas, mas <b>não contam
      para a sequência</b>. A diária de hoje (#${dailyNumber(t)}) não aparece aqui para não dar spoiler.</p>
    <ul class="arc-list">${list}</ul>
  </section>`;
}

function viewArchiveAnswers(key: string) {
  const t = today();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || key < LAUNCH_DATE || key >= t) return viewNotFound();
  const played = store.archive[key] ?? store.dailies[key];
  if (played) return viewResult(played);
  setTitle(`Respostas #${dailyNumber(key)}`);
  if (!store.revealed.includes(key)) {
    main.innerHTML = `<section class="card">
      <h1>Ver respostas da diária #${dailyNumber(key)}?</h1>
      <p>Você ainda não jogou essa diária. Se revelar as respostas agora, a partida fica sem graça.</p>
      <div class="hero-actions">
        <a class="btn primary" href="#/arquivo/${key}">Jogar antes</a>
        <button class="btn ghost" data-act="reveal">Revelar mesmo assim</button>
      </div>
    </section>`;
    main.querySelector('[data-act="reveal"]')!.addEventListener('click', () => {
      store.revealed.push(key);
      saveStore(store);
      viewArchiveAnswers(key);
    });
    return;
  }
  const seq = viewSeq;
  main.innerHTML = loadingHtml('Buscando as respostas…');
  void triviaDailyAnswers(key).then((r) => {
    if (!stillOn(seq)) return;
    if (!r.ok) return showFailure(main, r, () => viewArchiveAnswers(key));
    const items = r.data.prompts
      .map((p, i) => `<li class="res-row"><div class="res-top"><span class="res-n">${i + 1}</span>
        <span class="res-q">${esc(p.question)}</span></div>${answersTable(p.answers, null, true)}</li>`)
      .join('');
    main.innerHTML = `<section class="card"><h1>Respostas · Diária #${dailyNumber(key)} (${formatDateBR(key)})</h1>
      <ol class="res-list">${items}</ol>
      <a class="btn" href="#/arquivo">← Voltar ao arquivo</a></section>`;
  });
}

// ---------------------------------------------------------------- Estatísticas

function viewStats() {
  setTitle('Estatísticas');
  const s = computeStats(store, today());
  const maxH = Math.max(1, ...s.histogram);
  const hist = s.histogram
    .map(
      (n, i) => `<li><span class="h-label">${i}–${i + 1} mil</span>
      <span class="h-bar"><span style="width:${(n / maxH) * 100}%"></span></span><span class="h-n">${n}</span></li>`,
    )
    .join('');
  const pct = s.totalPrompts ? Math.round((s.totalCorrect / s.totalPrompts) * 100) : 0;
  const j = computeJogadorStats(store.jogador, today(), MAX_PALPITES);
  const maxJ = Math.max(1, ...j.distribution);
  const histJ = j.distribution
    .map(
      (n, i) => `<li><span class="h-label">${i + 1} palpite${i ? 's' : ''}</span>
      <span class="h-bar"><span style="width:${(n / maxJ) * 100}%"></span></span><span class="h-n">${n}</span></li>`,
    )
    .join('');
  const t5 = computeJogadorStats(store.top5, today(), MAX_TENTATIVAS);
  const maxT = Math.max(1, ...t5.distribution);
  const histT = t5.distribution
    .map(
      (n, i) => `<li><span class="h-label">${i + 1}ª tentativa</span>
      <span class="h-bar"><span style="width:${(n / maxT) * 100}%"></span></span><span class="h-n">${n}</span></li>`,
    )
    .join('');
  const mm = computeMMStats(store.maiorMenor, today());
  const maxM = Math.max(1, ...mm.distribution);
  const histM = mm.distribution
    .map(
      (n, i) => `<li><span class="h-label">${i} acerto${i === 1 ? '' : 's'}</span>
      <span class="h-bar"><span style="width:${(n / maxM) * 100}%"></span></span><span class="h-n">${n}</span></li>`,
    )
    .join('');
  main.innerHTML = `<section class="card">
    <h1>Estatísticas</h1>
    <h2>Trivia</h2>
    <div class="stat-grid">
      <div class="stat"><b>${s.currentStreak}</b><span>Sequência atual</span></div>
      <div class="stat"><b>${s.bestStreak}</b><span>Maior sequência</span></div>
      <div class="stat"><b>${s.dailyPlayed}</b><span>Diárias jogadas</span></div>
      <div class="stat"><b>${formatPoints(s.avgDaily)}</b><span>Média na diária</span></div>
      <div class="stat"><b>${formatPoints(s.bestDaily)}</b><span>Melhor diária</span></div>
      <div class="stat"><b>${s.totalGames}</b><span>Partidas no total</span></div>
      <div class="stat"><b>${pct}%</b><span>Rounds vencidos</span></div>
      <div class="stat"><b>${s.legendaries}</b><span>Respostas lendárias</span></div>
    </div>
    <h2>Distribuição das diárias</h2>
    <ul class="hist">${hist}</ul>
    <h2>Jogador do dia</h2>
    <div class="stat-grid">
      <div class="stat"><b>${j.currentStreak}</b><span>Sequência de vitórias</span></div>
      <div class="stat"><b>${j.bestStreak}</b><span>Maior sequência</span></div>
      <div class="stat"><b>${j.played}</b><span>Dias jogados</span></div>
      <div class="stat"><b>${j.played ? Math.round((j.won / j.played) * 100) : 0}%</b><span>Vitórias</span></div>
      <div class="stat"><b>${store.jogador.livreWon}/${store.jogador.livrePlayed}</b><span>Modo livre (vitórias/partidas)</span></div>
    </div>
    <h2>Vitórias por número de palpites</h2>
    <ul class="hist">${histJ}</ul>
    <h2>Top 5</h2>
    <div class="stat-grid">
      <div class="stat"><b>${t5.currentStreak}</b><span>Sequência de vitórias</span></div>
      <div class="stat"><b>${t5.bestStreak}</b><span>Maior sequência</span></div>
      <div class="stat"><b>${t5.played}</b><span>Dias jogados</span></div>
      <div class="stat"><b>${t5.played ? Math.round((t5.won / t5.played) * 100) : 0}%</b><span>Vitórias</span></div>
      <div class="stat"><b>${store.top5.livreWon}/${store.top5.livrePlayed}</b><span>Modo livre (vitórias/partidas)</span></div>
    </div>
    <h2>Vitórias por tentativa</h2>
    <ul class="hist">${histT}</ul>
    <h2>Maior ou menor</h2>
    <div class="stat-grid">
      <div class="stat"><b>${mm.currentStreak}</b><span>Dias seguidos</span></div>
      <div class="stat"><b>${mm.played}</b><span>Dias jogados</span></div>
      <div class="stat"><b>${String(mm.avg).replace('.', ',')}</b><span>Média de acertos</span></div>
      <div class="stat"><b>${mm.best}/${RODADAS_DIARIA}</b><span>Melhor dia</span></div>
      <div class="stat"><b>${mm.perfect}</b><span>Dias perfeitos</span></div>
      <div class="stat"><b>${store.maiorMenor.livreBest}</b><span>Recorde no modo livre</span></div>
    </div>
    <h2>Dias por número de acertos</h2>
    <ul class="hist">${histM}</ul>
    ${[
      ['Linha do tempo', computeJogadorStats(store.linha, today(), MAX_TENTATIVAS), store.linha],
      ['Conexões', computeJogadorStats(store.conexoes, today(), MAX_ERROS + 3), store.conexoes],
      ['Trajetória', computeJogadorStats(store.trajetoria, today(), MAX_PALPITES_TRAJ), store.trajetoria],
      ['Agente do dia', computeJogadorStats(store.agente, today(), MAX_PALPITES_AG), store.agente],
      ['Habilidade do dia', computeJogadorStats(store.habilidade, today(), MAX_PALPITES_HAB), store.habilidade],
      ['Arma do dia', computeJogadorStats(store.arma, today(), MAX_PALPITES_ARMA), store.arma],
      ['Frase do dia', computeJogadorStats(store.frase, today(), MAX_PALPITES_FRASE), store.frase],
      ['Ranking do dia', computeJogadorStats(store.rankingDia, today(), MAX_TENTATIVAS_RK), store.rankingDia],
    ]
      .map(
        ([nome, e, st]) => `<h2>${nome as string}</h2>
    <div class="stat-grid">
      <div class="stat"><b>${(e as JogadorStats).currentStreak}</b><span>Sequência de vitórias</span></div>
      <div class="stat"><b>${(e as JogadorStats).bestStreak}</b><span>Maior sequência</span></div>
      <div class="stat"><b>${(e as JogadorStats).played}</b><span>Dias jogados</span></div>
      <div class="stat"><b>${(e as JogadorStats).played ? Math.round(((e as JogadorStats).won / (e as JogadorStats).played) * 100) : 0}%</b><span>Vitórias</span></div>
      <div class="stat"><b>${(st as JogadorState).livreWon}/${(st as JogadorState).livrePlayed}</b><span>Modo livre (vitórias/partidas)</span></div>
    </div>`,
      )
      .join('')}
    ${(() => {
      const f = statsFlash(store.flash, today());
      return `<h2>Flash</h2>
    <div class="stat-grid">
      <div class="stat"><b>${sequenciaDe(Object.keys(store.flash.dailies), today()).current}</b><span>Dias seguidos</span></div>
      <div class="stat"><b>${f.jogados}</b><span>Dias jogados</span></div>
      <div class="stat"><b>${f.perfeitos}</b><span>Dias perfeitos</span></div>
      <div class="stat"><b>${String(f.mediaErros).replace('.', ',')}</b><span>Média de olhadas a mais</span></div>
      <div class="stat"><b>${f.melhor ?? '-'}</b><span>Melhor dia (olhadas a mais)</span></div>
    </div>`;
    })()}
    <p class="fine">Tudo fica salvo só neste navegador (localStorage). Limpar os dados do site apaga as estatísticas.</p>
    <button class="btn ghost small" data-act="reset">Apagar meus dados</button>
  </section>`;
  main.querySelector('[data-act="reset"]')!.addEventListener('click', async () => {
    if (!(await confirmar('Apagar todas as estatísticas, sequências e partidas salvas?', { ok: 'Apagar', perigo: true }))) return;
    try {
      localStorage.removeItem('krillion-br:v1');
    } catch {
      /* ignore */
    }
    store = loadStore();
    viewStats();
  });
}

// ---------------------------------------------------------------- Como jogar

function viewHelp(secao?: string) {
  setTitle('Como jogar');
  const IDS = ['trivia', 'jogador', 'top5', 'maior-ou-menor', 'linha-do-tempo', 'conexoes', 'trajetoria', 'agente', 'habilidade', 'arma', 'frase', 'ranking-do-dia', 'flash', 'mapas', '1x1', 'ranking', 'internet'];
  const aberta = secao && IDS.includes(secao) ? secao : 'trivia';
  const sec = (id: string, ico: string, nome: string, resumo: string, corpo: string) =>
    `<details class="card ajuda-sec" name="ajuda" data-ajuda="${id}"${id === aberta ? ' open' : ''}>
      <summary><span class="ajuda-ico" aria-hidden="true">${ico}</span><span class="ajuda-tit"><b>${nome}</b><small>${resumo}</small></span></summary>
      <div class="prose ajuda-corpo">${corpo}</div>
    </details>`;
  main.innerHTML = `<section class="ajuda">
    <header class="ajuda-topo"><h1>Como jogar</h1>
      <p class="lead">Toque num jogo para ver as regras dele. O <a href="#/ranked">Competitivo</a> explica as suas na própria página.</p></header>
    ${sec('trivia', '🎯', 'Trivia', `${PROMPTS_PER_GAME} rounds: quanto mais rara a resposta, mais pontos`, `
    <ol>
      <li>Cada partida tem <b>${PROMPTS_PER_GAME} rounds</b>, com <b>${SECONDS_PER_PROMPT} segundos</b> cada.</li>
      <li>Digite uma resposta válida. Errou? <b>Tente de novo</b> — o turno só acaba quando você acerta,
        desiste ou o tempo acaba.</li>
      <li>Quanto <b>mais rara</b> a resposta aceita, mais pontos: até <b>1.000</b> por round e
        <b>${formatPoints(MAX_POINTS_PER_GAME)}</b> na partida.</li>
      <li>Erros de digitação leves são perdoados, e se você chegar perto aparece um <b>“Você quis dizer…?”</b>.
        Apelidos e abreviações da comunidade também valem (KJ, Op, Sherif…).</li>
      <li>Travou? Use a <b>💡 Dica</b> — ela custa 20% dos pontos daquele round.</li>
    </ol>
    <h3>Zonas de pontuação</h3>
    <p>A raridade é a porcentagem de jogadores que deram aquela resposta. Dentro de cada zona, os
      pontos caem linearmente conforme a % sobe.</p>
    ${zonesLegend()}
    <p class="fine">O % vem das respostas da galera: toda vez que alguém termina uma pergunta (diária, ilimitado,
      categoria ou desafio por link), a resposta entra na conta — cada pessoa conta uma vez por pergunta. Pergunta
      nova começa com uma estimativa nossa, que vai perdendo peso conforme mais gente joga.</p>
    <h3>Modos</h3>
    <ul>
      <li><b>Diária:</b> a mesma partida para todo mundo, definida pela data no horário de Brasília
        (America/Sao_Paulo). Vira à meia-noite. Jogar todo dia aumenta sua 🔥 sequência.</li>
      <li><b>Ilimitado:</b> partidas aleatórias, quantas quiser.</li>
      <li><b>Por categoria:</b> 7 rounds de uma categoria só.</li>
      <li><b>Arquivo:</b> jogue diárias anteriores (não contam para a sequência).</li>
    </ul>
    <h3>Compartilhar</h3>
    <p>No fim, o card de compartilhamento mostra pontuação, acertos e quadradinhos de raridade
      (🟨 lendária, 🟪 rara, 🟦 incomum, 🟩 comum, ⬛ sem acerto) — nunca as respostas.</p>
    <a class="btn primary" href="#/diaria">Jogar a diária</a>
  
    `)}
    ${sec('jogador', '🕵️', 'Jogador do dia', `Descubra o pro player secreto em até ${MAX_PALPITES} palpites`, `
    <p>Um segundo modo, no estilo Wordle: descubra o <b>pro player secreto</b> do VCT em até
      <b>${MAX_PALPITES} palpites</b>. Digite um nick, escolha na lista e veja as pistas de cada atributo:</p>
    <ul>
      <li><b>🟩 Verde:</b> igual ao do jogador secreto. <b>🟨 Amarelo:</b> quase. <b>⬛ Cinza:</b> diferente.</li>
      <li><b>Time:</b> amarelo = outro time da mesma liga. <b>Região:</b> Américas, EMEA, Pacífico ou China.</li>
      <li><b>País:</b> amarelo = mesmo continente. <b>Função</b> (a de 2026, pela classe dos agentes que o jogador mais usou): amarelo = um dos dois é Flex (joga em mais de uma função).</li>
      <li><b>Agente</b> (o mais jogado em 2026): amarelo = agente da mesma classe.</li>
      <li><b>Idade:</b> amarelo = até 2 anos de diferença. <b>Liga desde</b> (primeiro ano nas ligas de franquia do
        VCT, que começaram em 2023 — China em 2024; não é o começo da carreira): amarelo = 1 ano de diferença.
        As setas <b>↑ ↓</b> dizem se o valor certo é maior ou menor.</li>
      <li>O jogador do dia é o mesmo para todo mundo e vira à meia-noite de Brasília. No <b>modo livre</b> o jogador é
        aleatório e não conta para a sequência.</li>
    </ul>
    <a class="btn" href="#/jogador">Jogar o Jogador do dia</a>
    `)}
    ${sec('top5', '🏅', 'Top 5', `Coloque os 5 primeiros de uma estatística na ordem certa`, `
    <p>Todo dia, os <b>5 primeiros</b> de uma estatística em um evento do VCT (ACS, K/D, abates, first kills…)
      aparecem embaralhados. Coloque na ordem certa: você tem <b>${MAX_TENTATIVAS} tentativas</b>. A cada tentativa, as cores mostram o que
      já está certo; a ${MAX_TENTATIVAS}ª é a última chance.</p>
    <ul>
      <li>Para trocar dois jogadores de lugar: toque em um e depois no outro, use as setas <b>↑ ↓</b> ou arraste pelo ⠿.</li>
      <li><b>🟩 Verde:</b> posição certa (o jogador trava ali). <b>🟨 Amarelo:</b> está a uma posição de distância.
        <b>⬛ Cinza:</b> está mais longe.</li>
      <li>Os valores só aparecem no fim. Os números vêm das estatísticas de cada evento no VLR.gg.</li>
      <li>O Top 5 do dia é o mesmo para todo mundo; o <b>modo livre</b> sorteia outra lista e não conta para a sequência.</li>
    </ul>
    <a class="btn" href="#/top5">Jogar o Top 5</a>
    `)}
    ${sec('maior-ou-menor', '📈', 'Maior ou menor', `Diga se o próximo jogador teve o número maior ou menor`, `
    <p>Aparece um jogador com o valor de uma estatística em um evento do VCT (ACS, K/D, abates…) e outro com o
      valor escondido. Diga se o segundo teve o número <b>maior</b> ou <b>menor</b>. Acertou, ele vira a
      referência e vem o próximo.</p>
    <ul>
      <li>A sequência do dia tem <b>${RODADAS_DIARIA} comparações</b> e é a mesma para todo mundo. Errou, acabou.</li>
      <li>Nunca há empate: dois jogadores com o mesmo valor não aparecem em sequência.</li>
      <li>No teclado, use <b>↑</b> para maior e <b>↓</b> para menor.</li>
      <li>No <b>modo livre</b> a lista continua até você errar — tente bater o seu recorde.</li>
    </ul>
    <a class="btn" href="#/maior-ou-menor">Jogar o Maior ou menor</a>
    `)}
    ${sec('linha-do-tempo', '⏳', 'Linha do tempo', `Coloque 5 acontecimentos do VALORANT em ordem de data`, `
    <p>Todo dia, <b>5 acontecimentos</b> aparecem embaralhados: lançamentos de agentes e de mapas e grandes finais de
      eventos internacionais do VCT. Coloque do <b>mais antigo</b> (1º) ao <b>mais recente</b> (5º). Você tem
      <b>${MAX_TENTATIVAS} tentativas</b> e as cores funcionam como no Top 5.</p>
    <ul>
      <li><b>🟩 Verde:</b> posição certa (trava ali). <b>🟨 Amarelo:</b> a uma posição de distância. <b>⬛ Cinza:</b> mais longe.</li>
      <li>Entre dois itens da mesma rodada há sempre <b>30 dias ou mais</b>: ninguém perde por um dia de diferença.</li>
      <li>As datas só aparecem no fim. Lançamentos mostram o dia; finais mostram mês, ano e o time campeão.</li>
      <li><b>De onde vêm as datas:</b> lançamentos, do VALORANT Wiki oficial, das notas do patch e da valorant-api.com;
        finais, do VLR.gg. Só entra data que bate em duas conferências; o que diverge fica de fora.</li>
    </ul>
    <a class="btn" href="#/linha-do-tempo">Jogar a Linha do tempo</a>
    `)}
    ${sec('conexoes', '🧩', 'Conexões', `Separe 16 nomes em 4 grupos de 4`, `
    <p>O quadro tem <b>16 nomes</b> (agentes, armas, habilidades, mapas, lugares dos mapas, times ou jogadores) que formam
      <b>4 grupos de 4</b>. Marque quatro que têm algo em comum e confira. Acertou, o grupo sai do quadro com o título.
      Você pode errar <b>${MAX_ERROS} vezes</b>.</p>
    <ul>
      <li>Se três dos quatro marcados são do mesmo grupo, o jogo avisa que foi <b>quase</b>.</li>
      <li><b>Embaralhar</b> só muda a posição dos nomes na tela.</li>
      <li>Cada nome do quadro pertence a <b>um único grupo</b>: um nome que caberia em dois grupos daquele quadro nunca aparece.</li>
      <li><b>De onde vêm os grupos:</b> das perguntas da Trivia com critério objetivo e lista fechada (função do agente,
        preço da arma, lugares de um mapa, times de um evento, elenco de um time, nacionalidade…).</li>
    </ul>
    <a class="btn" href="#/conexoes">Jogar o Conexões</a>
    `)}
    ${sec('trajetoria', '🧳', 'Trajetória', `Adivinhe o pro player pelos times em que ele jogou`, `
    <p>Todo dia, a <b>carreira de um pro player</b> do VCT: os times em que ele jogou, do primeiro ao mais recente.
      Você vê o começo da carreira e tem <b>${MAX_PALPITES_TRAJ} palpites</b>; cada erro revela o time seguinte.</p>
    <ul>
      <li>O número de times da carreira aparece desde o começo; os que faltam ficam como <b>?</b>.</li>
      <li>Quando os times acabam, as pistas extras são o <b>país</b> e a <b>função</b> do jogador.</li>
      <li>Os anos são os da primeira e da última partida pelo time. <b>hoje</b> = é o time atual.</li>
      <li><b>De onde vem a carreira:</b> do histórico de partidas de cada jogador no VLR.gg. Só conta time com
        5 partidas ou mais e que também está na lista de times do jogador no VLR.gg (stand-in, showmatch e seleção não
        contam). Jogador com as duas listas divergentes fica de fora.</li>
    </ul>
    <a class="btn" href="#/trajetoria">Jogar a Trajetória</a>
    `)}
    ${sec('agente', '🧑‍🚀', 'Agente do dia', `Adivinhe o agente secreto pelas características dele`, `
    <p>Todo dia, um <b>agente secreto</b>, o mesmo para todo mundo. Chute qualquer agente e veja, característica por
      característica, o quão perto chegou. Você tem <b>${MAX_PALPITES_AG} palpites</b>.</p>
    <ul>
      <li><b>Função</b> e <b>gênero</b>: verde se for igual.</li>
      <li><b>Origem</b>: verde = mesmo país; amarelo = mesmo continente. Omen, KAY/O e Vyse não têm país revelado (só
        batem entre si). A Clove é da Escócia (conta como Reino Unido); a Turquia da Fade conta como Europa e Ásia.</li>
      <li><b>Ano</b> de lançamento: verde = mesmo ano; amarelo = 1 ano de diferença; a seta diz se o certo é mais novo (↑) ou
        mais antigo (↓). Os agentes da beta contam como 2020.</li>
      <li>No <b>modo livre</b> o agente é sorteado na hora e dá para jogar quantas vezes quiser.</li>
    </ul>
    <a class="btn" href="#/agente">Jogar o Agente do dia</a>
    `)}
    ${sec('habilidade', '✨', 'Habilidade do dia', `Pela descrição escondida, diga de qual agente é a habilidade`, `
    <p>Todo dia, a <b>descrição oficial de uma habilidade</b> (em português), com quase todas as palavras escondidas.
      Você tem <b>${MAX_PALPITES_HAB} palpites</b> para dizer de qual <b>agente</b> ela é.</p>
    <ul>
      <li>Cada erro revela mais palavras. O nome da habilidade e o do agente ficam sempre escondidos.</li>
      <li>Com ${ERROS_TECLA} erros aparece a <b>tecla</b> (Q, E, C ou X); com ${ERROS_FUNCAO}, a <b>função</b> do agente.</li>
      <li><b>Bônus:</b> acertou o agente, escolha o <b>nome da habilidade</b> entre as 4 dele. Uma tentativa, vale a ⭐ no card.</li>
      <li>Entram as 4 habilidades de cada agente (as passivas ficam de fora).</li>
    </ul>
    <a class="btn" href="#/habilidade">Jogar a Habilidade do dia</a>
    `)}
    ${sec('arma', '🔫', 'Arma do dia', `Adivinhe a arma secreta pelos números dela`, `
    <p>Todo dia, uma <b>arma secreta</b>, a mesma para todo mundo. Chute qualquer arma e veja, número por número, o quão
      perto chegou. Você tem <b>${MAX_PALPITES_ARMA} palpites</b>.</p>
    <ul>
      <li><b>Tipo</b> (pistola, submetralhadora, escopeta, fuzil, fuzil de precisão ou metralhadora) e <b>disparo</b>
        (automático ou semiautomático): verde se for igual.</li>
      <li><b>Preço</b>, <b>dano na cabeça</b>, <b>cadência</b> e <b>pente</b>: verde = igual; amarelo = perto (preço até
        ${PERTO_ARMA.preco}, dano até ${PERTO_ARMA.danoCabeca}, cadência até ${String(PERTO_ARMA.cadencia).replace('.', ',')} tiros por segundo, pente até
        ${PERTO_ARMA.pente} balas de diferença); a seta diz se o certo é maior (↑) ou menor (↓).</li>
      <li>Os números são os do jogo: o dano na cabeça é o de perto (nas escopetas e na Shorty, por projétil) e a cadência,
        sem mira. A faca fica de fora.</li>
      <li>No <b>modo livre</b> a arma é sorteada na hora e dá para jogar quantas vezes quiser.</li>
    </ul>
    <a class="btn" href="#/arma">Jogar a Arma do dia</a>
    `)}
    ${sec('frase', '💬', 'Frase do dia', `Leia a fala e diga qual agente disse`, `
    <p>Todo dia, uma <b>fala de agente</b> do jogo, a mesma para todo mundo: o original em inglês e, embaixo, uma
      tradução livre (não é a dublagem). Você tem <b>${MAX_PALPITES_FRASE} palpites</b> para dizer quem fala.</p>
    <ul>
      <li>Com ${ERROS_FUNCAO_FRASE} erros aparece a <b>função</b> do agente; com ${ERROS_GENERO_FRASE}, o <b>gênero</b>.</li>
      <li><b>Bônus:</b> acertou o agente, diga <b>em que situação</b> a fala aparece, entre 4 opções. Uma tentativa, vale a
        ⭐ no card. As situações são: ${Object.values(SITUACOES).map((x) => x.toLowerCase()).join('; ')}.</li>
      <li>As falas vêm da wiki de VALORANT (Fandom). Ficam de fora as que dizem o nome do agente ou de uma habilidade dele.</li>
      <li>No <b>modo livre</b> a fala é sorteada na hora e dá para jogar quantas vezes quiser.</li>
    </ul>
    <a class="btn" href="#/frase">Jogar a Frase do dia</a>
    `)}
    ${sec('ranking-do-dia', '📊', 'Ranking do dia', `Ache o top 5 de uma estatística no meio de ${OPCOES_RK} nomes`, `
    <p>Todo dia, uma <b>estatística de um evento do VCT</b> (mais abates, maior ADR, mais first kills…), a mesma para todo
      mundo. Na mesa vêm <b>${OPCOES_RK} jogadores</b>: só 5 são o top 5 de verdade; os outros ficaram do 6º ao 12º lugar.</p>
    <ul>
      <li>Toque nos jogadores para montar o seu top 5, do 1º ao 5º, e envie. São <b>${MAX_TENTATIVAS_RK} tentativas</b>.</li>
      <li>Cada posição volta <b>verde</b> (jogador certo no lugar certo), <b>amarela</b> (ele está no top 5, mas em outro
        lugar) ou <b>cinza</b> (ele não está no top 5). Os verdes ficam travados na tentativa seguinte.</li>
      <li>No fim aparece o ranking inteiro, do 1º ao 12º, com os números.</li>
      <li>As estatísticas são as do VLR.gg, do evento inteiro (as médias só contam quem jogou 200 rounds ou mais), as
        mesmas do modo <a href="#/top5">Top 5</a>, que nunca cai no mesmo dia com a mesma pergunta.</li>
      <li>No <b>modo livre</b> a pergunta é sorteada na hora e dá para jogar quantas vezes quiser.</li>
    </ul>
    <a class="btn" href="#/ranking-do-dia">Jogar o Ranking do dia</a>
    `)}
    ${sec('flash', '⚡', 'Flash', `A foto pisca e some: diga de que mapa ela é`, `
    <p>Todo dia, <b>${CARTAS_FLASH} cartas</b>. Cada carta é a foto de um canto de um mapa competitivo, e os ${CARTAS_FLASH} mapas do dia
      são diferentes. Você aperta <b>Olhar</b>, a foto aparece por <b>${textoOlhada(OLHADAS_FLASH[0])}</b> e some. Aí é só dizer
      <b>qual é o mapa</b>.</p>
    <ul>
      <li>Cada carta tem até <b>${MAX_OLHADAS} olhadas</b>, cada uma mais longa: ${OLHADAS_FLASH.map((ms) => textoOlhada(ms)).join(', ')}.</li>
      <li><b>Errar o mapa ou pular gasta a olhada.</b> Quanto menos olhadas, melhor. Gastou as ${MAX_OLHADAS} sem acertar, a carta fecha e mostra a resposta.</li>
      <li>As cartas ficam mais difíceis: ${NIVEIS_FLASH.map((n) => `<b>${n.nome}</b> (${n.zoom > 1 ? `zoom ${String(n.zoom).replace('.', ',')}×` : 'foto inteira'})`).join(', ')}.
        Com zoom, você vê só um <b>pedaço ampliado</b> da foto, sorteado pelo jogo.</li>
      <li><b>Bônus nas duas últimas cartas:</b> acertou o mapa, vem mais uma pergunta: <b>em que parte do mapa</b> a foto foi tirada
        (A, B, C, Meio ou uma das bases)? É uma tentativa só. Acertar vale uma <b>⭐</b>, que desempata o dia; errar não tira nada.</li>
      <li>Depois de cada carta aparece como todo mundo foi nela e o engano mais comum. No fim do dia, quantos jogadores você superou.</li>
      <li>Recarregar a página <b>não devolve a olhada</b>: ela é gasta quando a foto aparece.</li>
      <li>O card de compartilhar tem uma linha por carta (🟥 = olhada gasta, 🟩 = acertou) e não mostra os mapas.</li>
    </ul>
    <a class="btn" href="#/flash">Jogar o Flash</a>
    `)}
    ${sec('mapas', '🗺️', 'Mapas', `Estilo GeoGuessr: marque no minimapa onde fica o lugar`, `
    <p>Estilo GeoGuessr, em <b>dois jogos</b>: em <b>Fotos</b> aparece a foto de um lugar de um mapa competitivo (o nome do
      mapa é mostrado); em <b>Lugares</b> aparece só o nome oficial do lugar, em português. Clique no minimapa onde fica,
      confirme e veja a posição certa, a distância e os pontos. Escolha o jogo e depois a dificuldade.</p>
    <ul>
      <li>Cada partida tem <b>${RODADAS_MAPAS} rodadas</b>, de mapas diferentes. Até <b>15 px</b> do lugar certo (no
        minimapa de 1024 px) vale <b>1.000</b>; depois os pontos caem até 0 a <b>350 px</b>.</li>
      <li><b>Lugares:</b> em vez da foto, aparece o nome oficial do lugar em pt-BR (ex.: “A Principal”, “Meio Topo”).</li>
      <li><b>Dificuldades</b> (escolhidas antes de entrar; o padrão é o Difícil, e cada uma tem o seu recorde). Em Lugares
        valem o tempo e o multiplicador.
        <div class="ajuda-tab-wrap"><table class="ajuda-tab">
          <thead><tr><th>Nível</th><th>O que aparece</th><th>Tempo</th><th>Pontos</th></tr></thead>
          <tbody>
            <tr><td><b>Fácil</b></td><td>Foto inteira</td><td>sem tempo</td><td>×1</td></tr>
            <tr><td><b>Médio</b></td><td>Zoom de 2× num recorte</td><td>60 s</td><td>×1,25</td></tr>
            <tr><td><b>Difícil</b></td><td>Zoom de 3,5× num detalhe, que começa desfocado</td><td>30 s</td><td>×1,5</td></tr>
            <tr><td><b>Extrema</b> <small>(só Fotos)</small></td><td>Zoom de 3,5× e o nome do mapa escondido: você escolhe o mapa e marca o lugar (mapa errado vale 0). A foto começa desfocada e depois fica pixelada até o fim</td><td>45 s</td><td>×2</td></tr>
          </tbody></table></div></li>
      <li>O solo evita repetir as fotos que você já viu (as últimas 240, guardadas neste navegador). A foto não pode ser
        ampliada nem arrastada; no minimapa dá para dar zoom (+/−, roda do mouse ou pinça) e arrastar.</li>
      <li><b>Diário de mapas:</b> as mesmas ${RODADAS_MAPAS} fotos para todo mundo (no modo Difícil: zoom 3,5× num detalhe, desfocado nos primeiros 5 s, 30 s por rodada, sem multiplicador), viram à
        meia-noite de Brasília junto com as outras diárias. Uma tentativa por dia; com apelido, entra no
        <b>ranking</b> (aba Mapas e Geral). Jogar todo dia monta a sua <b>🔥 sequência</b>. No fim aparece em quantos
        % dos jogadores você ficou na frente; depois que o dia vira, também onde todo mundo marcou cada foto.</li>
      <li><b>Arquivo de diários</b> (<a href="#/mapas/arquivo">#/mapas/arquivo</a>): jogue os dias que você perdeu, com
        as estatísticas e o mapa de calor de cada dia. Não vale para o ranking nem para a sequência.</li>
      <li><b>1x1:</b> desafie alguém ao vivo ou offline: as mesmas fotos para os dois, 60 s por rodada.</li>
      <li><b>Chat da live</b> (<a href="#/mapas/chat">#/mapas/chat</a>): o streamer mostra a foto e o chat da Twitch ou da Kick responde
        <code>!r &lt;lugar&gt;</code> (ex.: <code>!r a main</code> ou <code>!r a principal</code>); cada lugar citado vale pela distância até o lugar certo. Opcional: sobreposição no OBS (link para fonte de navegador)
        e <b>streamer contra o chat</b> (o streamer marca no minimapa; o chat vale pelo lugar mais votado). Dá para escolher a
        dificuldade e os mapas, usar uma sobreposição só com o placar, e os moderadores controlam a partida com <code>!pular</code>,
        <code>!pausar</code>, <code>!continuar</code>, <code>!proxima</code> e <code>!fim</code>.</li>
      <li><b>Desafio semanal</b> (<a href="#/mapas/semanal">#/mapas/semanal</a>): as mesmas 5 fotos a semana inteira, nas regras da
        Extrema. Uma tentativa por apelido e ranking próprio (fora do Geral); as respostas e o mapa de calor saem quando a semana vira.</li>
    </ul>
    <a class="btn" href="#/mapas">Jogar Mapas</a>
    `)}
    ${sec('1x1', '⚔️', '1x1', `Desafie alguém ao vivo ou offline`, `
    <h3>Ao vivo</h3>
    <p>Desafie alguém em tempo real na <b>Trivia</b>, no <b>Jogador do dia</b> ou no <b>Top 5</b>: crie uma sala, mande o
      link, os dois confirmam que estão prontos e a largada é no mesmo instante. O servidor confere cada jogada.</p>
    <ul>
      <li><b>Trivia:</b> as mesmas perguntas e o mesmo relógio para os dois; você vê ao vivo se o oponente já respondeu e
        quantos pontos ele tem. Mais pontos vence; empate, quem respondeu mais rápido.</li>
      <li><b>Jogador do dia:</b> o servidor sorteia um pro player secreto (nunca o da diária). Ganha quem acertar com menos
        palpites; empate, o mais rápido. Você vê quantos palpites o oponente já usou.</li>
      <li><b>Top 5:</b> a mesma lista para os dois. Menos tentativas vence; empate, o mais rápido.</li>
      <li>Caiu a conexão? Abra o link de novo e você volta para a mesma partida. Ficar mais de 45 s fora (2 min no Mapas sem classificação), desistir ou
        estourar o tempo conta como derrota. No fim, dá para pedir <b>revanche</b> na mesma sala.</li>
      <li>As partidas entram no <b>ranking do 1x1</b> (vitórias e taxa de vitória), separado do ranking das diárias.</li>
    </ul>
    <h3>Offline</h3>
    <p>Sem combinar horário: crie o desafio, mande o link e <b>cada um joga quando puder</b> (o desafio vale por
      ${LINK_DAYS} dias). É o mesmo desafio para os dois, com as mesmas regras e o mesmo relógio do ao vivo — só que cada
      um tem o seu. Quem recebe vê se você já jogou e como foi (sem spoiler); quando o segundo terminar, o resultado
      aparece para os dois, com o jogo de cada um. Também entra no ranking do 1x1. Começou e fechou a aba? O relógio
      continua — o que você fez até o tempo acabar é o que vale.</p>
    <a class="btn" href="#/1x1">Abrir o 1x1</a>
    `)}
    ${sec('ranking', '🏆', 'Ranking', `Como as diárias viram pontos no ranking`, `
    <p>Escolha um apelido (sem cadastro nem e-mail) e suas <b>diárias</b> de Trivia, Jogador do dia, Top 5 e Mapas entram no
      ranking. O servidor confere cada partida — só vale o que ele recalcula. Modo livre, ilimitado, arquivo e categoria
      não contam.</p>
    <ul>
      <li><b>Raridade real na Trivia:</b> no ranking, cada resposta vale pelo <b>% de jogadores que deram a mesma
        resposta naquele dia</b> (mesmas zonas de pontuação). Enquanto houver menos de 20 jogadores no dia, vale a
        raridade de todos que já jogaram a pergunta. A pontuação muda ao longo do dia e fecha à meia-noite de Brasília (com 2h de tolerância
        para quem terminou em cima da hora).</li>
      <li><b>Cada jogo vale de 0 a 1.000 por dia</b>: Trivia = pontos ÷ 7; Jogador do dia = 1.000 − 100 por palpite a
        mais; Top 5 = 1.000/800/600 conforme a tentativa (ou 50 por posição certa, se errar); Mapas = pontos do
        diário ÷ 5. O ranking <b>Geral</b> soma os quatro.</li>
      <li>Se o envio para o ranking falhar no fim da partida, ele fica guardado e é enviado depois.</li>
    </ul>
    <a class="btn" href="#/ranking">Ver o ranking</a>
    `)}
    ${sec('internet', '📡', 'Precisa de internet', `Por que os jogos não funcionam sem conexão`, `
    <p>As perguntas e respostas ficam no servidor, não no site: cada round é buscado na hora e cada palpite é conferido
      lá — assim ninguém descobre as respostas (nem as diárias dos próximos dias) olhando o código da página. Por isso
      todos os jogos precisam de internet. Sem conexão, o site avisa e você pode tentar de novo quando ela voltar.</p>
    `)}
  </section>`;
  if (secao && IDS.includes(secao)) main.querySelector(`[data-ajuda="${secao}"]`)?.scrollIntoView({ block: 'start' });
}

function viewNotFound() {
  setTitle('Não encontrado');
  main.innerHTML = `<section class="card"><h1>Página não encontrada</h1><p><a href="#/">Voltar ao início</a></p></section>`;
}

// ---------------------------------------------------------------- Roteador (hash)

function route() {
  viewSeq++;
  cleanup?.();
  cleanup = null;
  store = loadStore();
  // Parâmetros depois de "?" no hash (só os overlays usam: #/overlay/CODIGO?pos=top&tema=claro&qr=0 e
  // #/subathon/overlay/CODIGO?k=CHAVE e #/streamer-vs-chat/overlay/CODIGO?k=CHAVE — tudo no fragmento, que o navegador nunca manda ao servidor).
  const [path, query = ''] = location.hash.replace(/^#\/?/, '').split('?');
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  const [a, b, c, d] = parts;
  // Overlay do OBS: sem topo/rodapé e com fundo transparente.
  const isOverlay =
    a === 'overlay' || ((a === 'subathon' || a === 'streamer-vs-chat') && b === 'overlay') || (a === 'mapas' && b === 'chat' && c === 'overlay');
  document.body.classList.toggle('overlay', isOverlay);
  // Presença para os amigos: a sala 1x1 marca "em partida" quando a partida começa (e, no Duelo de Mapas, avisa a sala,
  // para os amigos assistirem); a fila do competitivo, "na fila"; a sala de duplas, "em partida".
  setEstadoPresenca(a === 'duplas' && !!b && b !== 'fila' ? 'partida' : 'online');
  document.documentElement.classList.toggle('overlay', isOverlay);
  const nav = document.querySelector<HTMLElement>('.nav')!;
  fecharMenuTopo();
  nav.innerHTML = navHtml(a, b);
  nav.querySelector<HTMLElement>('[aria-current]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  // Tema pixel em todas as páginas (o hub tem o botão de trocar); os overlays do OBS ficam como estão.
  const eraPx = document.body.classList.contains('px');
  document.body.classList.toggle('px', !isOverlay && temaPixel());
  // O emblema do botão da conta depende do tema (pixel ou não): o botão é desenhado antes da primeira rota.
  if (eraPx !== document.body.classList.contains('px')) drawMeChip();
  if (!a) viewHub();
  else if (a === 'trivia' && !b) viewHome();
  else if (a === 'diaria') startDaily();
  else if (a === 'ilimitado') {
    if (lastExtra && store.inProgress?.mode !== 'ilimitado') lastExtra = null;
    startUnlimited();
  } else if (a === 'categoria' && b) startCategory(b);
  else if (a === 'maior-ou-menor' && !b) startMaiorMenor('diaria');
  else if (a === 'maior-ou-menor' && b === 'livre' && !c) startMaiorMenor('livre');
  else if (a === 'linha-do-tempo' && !b) startLinha('diaria');
  else if (a === 'linha-do-tempo' && b === 'livre' && !c) startLinha('livre');
  else if (a === 'conexoes' && !b) startConexoes('diaria');
  else if (a === 'conexoes' && b === 'livre' && !c) startConexoes('livre');
  else if (a === 'trajetoria' && !b) startTrajetoria('diaria');
  else if (a === 'trajetoria' && b === 'livre' && !c) startTrajetoria('livre');
  else if (a === 'agente' && !b) startAgente('diaria');
  else if (a === 'agente' && b === 'livre' && !c) startAgente('livre');
  else if (a === 'habilidade' && !b) startHabilidade('diaria');
  else if (a === 'habilidade' && b === 'livre' && !c) startHabilidade('livre');
  else if (a === 'arma' && !b) startArma('diaria');
  else if (a === 'arma' && b === 'livre' && !c) startArma('livre');
  else if (a === 'frase' && !b) startFrase('diaria');
  else if (a === 'frase' && b === 'livre' && !c) startFrase('livre');
  else if (a === 'ranking-do-dia' && !b) startRankingDia('diaria');
  else if (a === 'ranking-do-dia' && b === 'livre' && !c) startRankingDia('livre');
  else if (a === 'flash' && !b) startFlash();
  else if (a === 'top5' && !b) startTop5('diaria');
  else if (a === 'top5' && b === 'livre' && !c) startTop5('livre');
  else if (a === 'mapas' && !b) startMapas({ tela: 'jogos' });
  else if (a === 'mapas' && b === 'diario' && !c) startMapas({ tela: 'diario' });
  // Diário de um dia passado (arquivo). Hoje/futuro/antes do lançamento: o diário de hoje ou o arquivo.
  else if (a === 'mapas' && b === 'diario' && c && /^\d{4}-\d{2}-\d{2}$/.test(c) && !d)
    startMapas(c < today() && c >= LAUNCH_DATE ? { tela: 'diario', data: c } : c >= today() ? { tela: 'diario' } : { tela: 'arquivo' });
  else if (a === 'mapas' && b === 'arquivo' && !c) startMapas({ tela: 'arquivo' });
  else if (a === 'mapas' && (b === 'fotos' || b === 'callouts') && !c) startMapas({ tela: b === 'fotos' ? 'foto' : 'nome' });
  // A Extrema (mapa escondido) só existe em Fotos: em Callouts volta para a escolha da dificuldade.
  else if (a === 'mapas' && b === 'callouts' && c === 'extrema' && !d) startMapas({ tela: 'nome' });
  else if (a === 'mapas' && (b === 'fotos' || b === 'callouts') && isDificuldade(c) && !d)
    startMapas({ tela: 'jogo', variante: b === 'fotos' ? 'foto' : 'nome', dificuldade: c });
  else if (a === 'mapas' && b === 'chat' && !c) startMapasChat();
  else if (a === 'mapas' && b === 'semanal' && !c) startMapasSemanal();
  else if (a === 'mapas' && b === 'enviar' && !c) startMapasEnviar();
  else if (a === 'mapas' && b === 'chat' && c === 'overlay' && d && !parts[4]) startMapasOverlay(d, query);
  else if (a === 'jogador' && !b) startJogador('diaria');
  else if (a === 'jogador' && b === 'livre' && !c) startJogador('livre');
  else if (a === 'ranked' && b === 'ligas' && !d) {
    setTitle('Ranking das ligas');
    cleanup = mountRankedLigas(main, c);
  } else if (a === 'ranked' && b === 'partida' && c && (!d || d === 'replay') && !parts[4]) {
    setTitle('Partida do competitivo');
    cleanup = mountRankedPartida(main, c, d === 'replay');
  } else if (a === 'indique' && !b) {
    setTitle('Indique um amigo');
    cleanup = mountIndique(main);
  } else if (a === 'passe' && !b) {
    setTitle('Passe de Batalha');
    cleanup = mountPasse(main);
  } else if (a === 'convite' && b && !c) {
    setTitle('Convite de amigo');
    cleanup = mountConvite(main, b.toLowerCase());
  } else if (a === 'duplas' && !b) {
    setTitle('Duo (2v2)');
    cleanup = mountDuplasNova(main);
  } else if (a === 'duplas' && b === 'fila' && c && !d) {
    setTitle('Duo (2v2)');
    cleanup = mountDuplasNova(main, decodeURIComponent(c));
  } else if (a === 'duplas' && b && !c) {
    setTitle(`Sala ${b.toUpperCase()} · Duo`);
    cleanup = mountDuplasRoom(main, b);
  } else if (a === 'torneio' && !b) {
    setTitle('Campeonato');
    cleanup = mountTorneios(main);
  } else if (a === 'torneio' && /^[A-Za-z0-9]{6}$/.test(b ?? '') && (!c || c === 'telas') && !d) {
    setTitle(c ? 'Campeonato · partidas ao vivo' : 'Campeonato');
    cleanup = c ? mountTorneioTelas(main, b!.toUpperCase()) : mountTorneio(main, b!.toUpperCase());
  } else if (a === 'royale' && !b) {
    setTitle('Battle royale de Mapas');
    cleanup = mountRoyaleNovo(main);
  } else if (a === 'royale' && /^[A-Za-z0-9]{6}$/.test(b ?? '') && (!c || c === 'tela') && !d) {
    setTitle(c ? 'Battle royale · tela da live' : 'Battle royale de Mapas');
    cleanup = mountRoyale(main, b!.toUpperCase(), c === 'tela');
  } else if (a === 'assistir' && /^[A-Za-z0-9]{6}$/.test(b ?? '') && !c) {
    setTitle('Assistir partida');
    cleanup = mountAssistir(main, b!.toUpperCase());
  } else if (a === 'perfil' && b && c === 'partida' && d && (!parts[4] || parts[4] === 'replay') && !parts[5]) {
    // A partida de um jogador, aberta do perfil dele. No próprio perfil é a tela de sempre (com "Você" e a denúncia).
    setTitle(`Partida de ${b}`);
    const minha = getAccount()?.nickname.toLowerCase() === b.toLowerCase();
    cleanup = mountRankedPartida(main, d, parts[4] === 'replay', undefined, minha ? undefined : b);
  } else if (a === 'perfil' && b && !c) {
    setTitle(`Perfil de ${b}`);
    cleanup = mountRankedPerfil(main, b);
  } else if (a === 'ranked' && (!b || (b === 'discord' && c && !d))) {
    setTitle('Competitivo');
    cleanup = mountRanked(main, b === 'discord' ? c : undefined);
  } else if (a === '1x1' && !b) {
    setTitle('1x1 ao vivo');
    cleanup = mountLiveLobby(main);
  } else if (a === '1x1' && b === 'novo' && c) {
    setTitle(d === 'link' ? 'Novo desafio offline' : 'Nova sala 1x1');
    cleanup = mountLiveCreate(main, c, d === 'link' ? 'link' : 'live');
  } else if (a === '1x1' && b && !c) {
    setTitle(`Sala ${b.toUpperCase()} · 1x1`);
    cleanup = mountLiveRoom(main, b);
  } else if (a === 'stream' && !b) {
    setTitle('Modo streamer');
    cleanup = mountStreamLobby(main);
  } else if (a === 'stream' && b && !c) {
    setTitle(`Live ${b.toUpperCase()}`);
    cleanup = mountStreamHost(main, b);
  } else if (a === 'subathon' && !b) {
    setTitle('Modo subathon');
    cleanup = mountSubathonSetup(main);
  } else if (a === 'subathon' && b === 'overlay' && c && !d) {
    setTitle(`Overlay subathon ${c.toUpperCase()}`);
    cleanup = mountSubathonOverlay(main, c, query);
  } else if (a === 'subathon' && b && !c) {
    setTitle(`Subathon ${b.toUpperCase()}`);
    cleanup = mountSubathonPanel(main, b);
  } else if (a === 'streamer-vs-chat' && !b) {
    setTitle('x1 streamer vs chat');
    cleanup = mountVsSetup(main);
  } else if (a === 'streamer-vs-chat' && b === 'overlay' && c && !d) {
    setTitle(`Overlay x1 ${c.toUpperCase()}`);
    cleanup = mountVsOverlay(main, c, query);
  } else if (a === 'streamer-vs-chat' && b && !c) {
    setTitle(`x1 ${b.toUpperCase()}`);
    cleanup = mountVsPanel(main, b);
  } else if (a === 'palpite' && b && !c) {
    setTitle(`Palpite · ${b.toUpperCase()}`);
    cleanup = mountStreamViewer(main, b);
  } else if (a === 'overlay' && b && !c) {
    setTitle(`Overlay ${b.toUpperCase()}`);
    cleanup = mountStreamOverlay(main, b, query);
  } else if (a === 'desafio' && b) openChallenge(b);
  else if (a === 'desafio') viewChallengeHome();
  else if (a === 'arquivo' && b && c === 'respostas') viewArchiveAnswers(b);
  else if (a === 'arquivo' && b) startArchive(b);
  else if (a === 'arquivo') viewArchive();
  else if (a === 'ranking') {
    setTitle('Ranking');
    cleanup = mountRankingPage(main, b, c, d, /(^|&)eu(=|&|$)/.test(query));
  } else if (a === 'conta' && b === 'admin' && !c && isOwner()) {
    // A aba Admin da conta é a própria página do admin.
    location.replace('#/admin');
  } else if (a === 'conta' && (!b || (isProvider(b) && c && !d) || (isAbaConta(b) && !c))) {
    setTitle('Minha conta');
    cleanup = isAbaConta(b) ? mountConta(main, undefined, undefined, b) : mountConta(main, isProvider(b) ? b : undefined, c);
  } else if (isOwner() && a === 'admin' && b === 'denuncias' && /^\d{1,9}$/.test(c ?? '') && !d) {
    // A partida de uma denúncia, vista por quem denunciou.
    setTitle('Admin · denúncia');
    cleanup = mountRankedPartida(main, '', false, Number(c));
  } else if (isOwner() && a === 'admin' && b === 'usuarios' && c && !d) {
    // A ficha de uma conta, com as ações do dono.
    setTitle('Admin · usuário');
    cleanup = mountAdminPage(main, 'usuarios', c);
  } else if (isOwner() && ((a === 'admin' && !c && (!b || isAbaAdmin(b) || b === 'cameras')) || ((isAbaAdmin(a) || a === 'cameras') && !b && a !== 'usuarios'))) {
    // #/admin (números), #/admin/<aba>; #/detalhes e #/numeros (endereços antigos) abrem a mesma página.
    // A aba das câmeras saiu (a câmera se marca nos detalhes): #/cameras e #/admin/cameras abrem os detalhes.
    const alvo = a === 'admin' ? b : a;
    const aba: AbaAdmin = alvo === 'cameras' ? 'detalhes' : isAbaAdmin(alvo) ? alvo : 'numeros';
    setTitle(aba === 'numeros' ? 'Admin · números' : aba === 'usuarios' ? 'Admin · usuários' : aba === 'denuncias' ? 'Admin · denúncias' : aba === 'chat' ? 'Admin · chat' : aba === 'trivia' ? 'Admin · trivia' : 'Admin · detalhes');
    cleanup = mountAdminPage(main, aba);
  } else if (a === 'estatisticas') viewStats();
  else if (a === 'como-jogar') viewHelp(b);
  else if (a === 'apoie' && !b) {
    setTitle('Apoie o projeto');
    cleanup = mountApoie(main);
  } else viewNotFound();
  document.querySelector('.me-chip')?.toggleAttribute('aria-current', a === 'conta');
  document.querySelectorAll<HTMLAnchorElement>('a[href="#/apoie"]').forEach((el) => {
    if (a === 'apoie') el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  });
  window.scrollTo(0, 0);
}

let buscandoFoto = false;
/** Mostra no topo com qual apelido a pessoa está jogando no ranking (só com o ranking ativo). */
function drawMeChip() {
  const chip = document.querySelector<HTMLAnchorElement>('.me-chip');
  if (!chip) return;
  const acc = onlineEnabled() ? getAccount() : null;
  chip.hidden = !acc;
  // Sem conta: no lugar do botão da conta, o "Entrar".
  const entrar = document.querySelector<HTMLButtonElement>('.me-entrar');
  if (entrar) entrar.hidden = !!acc || !onlineEnabled();
  if (!acc) {
    chip.textContent = '';
    return;
  }
  const liga = ligaGuardada();
  const foto = fotoGuardada();
  // Sem foto (ou ainda não buscada): o boneco sorteado pelo apelido, o mesmo que os outros veem.
  const icone = `<span class="me-chip-ret">${avatarHtml(foto ?? null, acc.nickname, 'me-chip-foto')}${liga !== undefined ? emblemaHtml(liga, 'me-chip-emb') : ''}</span>`;
  chip.innerHTML = `${icone}<span class="me-chip-nick">${esc(acc.nickname)}</span>`;
  if (fotoVelha() && !buscandoFoto) {
    // Busca a foto em segundo plano (no máximo uma vez a cada 12 h); o evento da conta redesenha o botão.
    buscandoFoto = true;
    void getLoginInfo().then((r) => {
      buscandoFoto = false;
      if (r.ok) guardarFoto(r.data.avatar?.url ?? null, r.data.avatar?.pixel ?? null);
    });
  }
  chip.setAttribute('aria-label', `Jogando como ${acc.nickname} — abrir o menu da conta`);
  chip.title = `Jogando como ${acc.nickname} · menu da conta`;
}

/** Créditos das fontes e o aviso "Legal Jibber Jabber" da Riot: num modal aberto pelo link do rodapé. */
function setupCreditos() {
  const dlg = document.querySelector<HTMLDialogElement>('#creditos');
  if (!dlg) return;
  // "Enviar uma dica" (no rodapé): só com a API ligada.
  if (onlineEnabled()) {
    document.querySelectorAll<HTMLElement>('.footer [data-dica]').forEach((b) => (b.hidden = false));
    document.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest?.('[data-dica]')) abrirDica();
    });
  }
  document.querySelector('[data-creditos]')?.addEventListener('click', () => {
    if (typeof dlg.showModal === 'function') dlg.showModal();
    else dlg.setAttribute('open', '');
  });
  const fechar = () => (typeof dlg.close === 'function' ? dlg.close() : dlg.removeAttribute('open'));
  dlg.querySelector('[data-creditos-fechar]')?.addEventListener('click', fechar);
  // Clique fora da caixa (no fundo escurecido) fecha; Esc já fecha pelo próprio <dialog>.
  dlg.addEventListener('click', (e) => {
    if (e.target !== dlg) return;
    const r = dlg.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) fechar();
  });
}

setupCreditos();
window.addEventListener('hashchange', route);
const nickLogado = () => (onlineEnabled() ? (getAccount()?.nickname ?? null) : null);
// Os itens do topo que abrem lista (Singleplayer, Competitivo, Multiplayer, Streamer).
// Partida ao vivo rolando em outra página: o botão flutuante leva de volta.
if (onlineEnabled()) iniciarJogoRolando();
// "📍 Lugar errado?" na revelação das rodadas de detalhe.
if (onlineEnabled()) iniciarReporteLugar();
const fecharMenuTopo = iniciarMenuTopo(document.querySelector<HTMLElement>('.nav')!, { nick: nickLogado });
// Clicar no apelido abre o menu da conta (atalhos); sem conta, o botão nem aparece.
const fecharMenuConta = iniciarMenuConta(document.querySelector<HTMLAnchorElement>('.me-chip')!, {
  nick: () => (onlineEnabled() ? (getAccount()?.nickname ?? null) : null),
  owner: isOwner,
  acoes: {
    dica: abrirDica,
  },
});
window.addEventListener(ACCOUNT_EVENT, () => {
  fecharMenuConta();
  drawMeChip();
});
document.querySelector('.me-entrar')?.addEventListener('click', async () => {
  const { abrirEntrar } = await import('./ui/entrar');
  // Entrou: redesenha a tela aberta, para ela já aparecer com a conta.
  if (await abrirEntrar()) route();
});
// Outra aba criou/esqueceu o apelido.
window.addEventListener('storage', drawMeChip);
drawMeChip();
route();
iniciarBarraAmigos();
iniciarChat();
iniciarFogo();
iniciarAvisoDeSkins();
iniciarAvisoPasse();
iniciarPontoPasse();
// Convite de amigo aberto antes de ter conta: vira amizade assim que existir uma (criada ou logada).
window.addEventListener(ACCOUNT_EVENT, () => void resgatarPendente());
void resgatarPendente();
// Quem joga o competitivo e abre o site pelo início depois da virada da semana vê o resultado dela
// (em #/ranked a própria tela mostra; nas outras rotas, como overlays e partidas, nada aparece por cima).
if (/^#?\/?$/.test(location.hash) && onlineEnabled() && ligaGuardada() !== undefined) {
  void getRankedMe().then((r) => {
    if (r.ok && r.data.open && /^#?\/?$/.test(location.hash)) mostrarVirada(r.data);
  });
}
// Partidas diárias que ficaram na fila (API fora do ar, ou jogadas antes de criar o apelido).
void flushQueue();
