import { formatDateBR } from '../game/daily';
import { avatarHtml, emblemaHtml, hrefPerfil } from '../online/ranked';
import { formatPoints, formatRarity } from '../game/scoring';
import {
  createAccount,
  flushQueue,
  renameAccount,
  getAccount,
  getDayStats,
  getLeaderboard,
  isQueued,
  onlineEnabled,
  refreshMyDay,
  sentResult,
  type Leaderboard,
  type LeaderboardEntry,
  type LeaderboardMode,
  type Period,
  type ServerResult,
} from '../online/api';
import { MODE_LABEL, PELO_ACERTO, isPeloAcerto, type RankedMode } from '../online/payload';
import { esperarAcerto } from '../online/play';
import { LIVE_MODES, LIVE_MODE_LABEL, getDuelLeaderboard, type DuelBoard, type DuelEntry, type LiveMode } from '../online/live';
import { PROVIDER_NAME, getProviders, guardarVolta, loginWithPassword, startOAuth, type Provider } from '../online/auth';
import { esc } from './html';

/**
 * Telas do ranking global. Todas degradam em silêncio: sem VITE_API_URL o
 * painel nem aparece; com a API fora do ar, avisa e mantém a pontuação local.
 */

const NICK_MAX = 20;

export function nickForm(id: string, cta: string): string {
  return `<form class="guess rk-form" data-rk-nick autocomplete="off">
      <label class="sr-only" for="${id}">Seu apelido no ranking</label>
      <input id="${id}" type="text" placeholder="Seu apelido (3 a 20 letras)" minlength="3" maxlength="${NICK_MAX}"
        autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done" required />
      <button class="btn primary" type="submit">${esc(cta)}</button>
    </form>
    <p class="fine" role="status" data-rk-msg>Sem cadastro: a conta fica salva neste navegador (dá para pôr senha, Google ou Discord
      depois, em <a href="#/conta">Minha conta</a>).</p>
    <div class="entrar-conta">
      <p class="entrar-ou"><span>ou entre na sua conta</span></p>
      <div class="entrar-provs" data-entrar-provs></div>
      <details class="entrar-senha">
        <summary>Já tenho conta (usuário e senha)</summary>
        <form class="conta-form" data-entrar-senha>
          <label>Usuário ou e-mail
            <input name="login" type="text" maxlength="254" autocomplete="username" autocapitalize="off" spellcheck="false" required /></label>
          <label>Senha
            <input name="password" type="password" maxlength="128" autocomplete="current-password" required /></label>
          <button class="btn" type="submit">Entrar</button>
        </form>
      </details>
      <p class="fine" role="status" data-entrar-msg></p>
      <p class="fine">Tem só a chave de acesso? <a href="#/conta">Entre com ela</a>.</p>
    </div>`;
}

const ICONE_PROV: Record<Provider, string> = { google: 'G', discord: '💬' };

/** Liga a parte "ou entre na sua conta" da caixa: Google, Discord e usuário/senha. */
function wireEntrarConta(box: HTMLElement, onDone: () => void) {
  const msg = box.querySelector<HTMLElement>('[data-entrar-msg]');
  const provs = box.querySelector<HTMLElement>('[data-entrar-provs]');
  if (provs)
    void getProviders().then((on) => {
      if (!provs.isConnected) return;
      const ps = (['google', 'discord'] as Provider[]).filter((p) => on[p]);
      provs.innerHTML = ps
        .map((p) => `<button class="btn conta-prov conta-prov-${p}" type="button" data-entrar-prov="${p}"><span aria-hidden="true">${ICONE_PROV[p]}</span> Continuar com o ${PROVIDER_NAME[p]}</button>`)
        .join('');
      provs.querySelectorAll<HTMLButtonElement>('[data-entrar-prov]').forEach((b) =>
        b.addEventListener('click', async () => {
          const p = b.dataset.entrarProv as Provider;
          b.disabled = true;
          if (msg) msg.textContent = `Abrindo o ${PROVIDER_NAME[p]}…`;
          const r = await startOAuth(p, 'conta');
          if (!r.ok) {
            b.disabled = false;
            if (msg) msg.textContent = r.status === 0 ? 'Sem conexão com o servidor agora.' : 'Não deu para abrir o login agora. Tente de novo.';
            return;
          }
          // A volta do login cai na página da conta; ela devolve a pessoa para cá.
          guardarVolta(location.hash);
          location.href = r.data.url;
        }),
      );
    });
  const form = box.querySelector<HTMLFormElement>('[data-entrar-senha]');
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(form);
    const btn = form.querySelector('button')!;
    btn.disabled = true;
    if (msg) msg.textContent = 'Entrando…';
    const r = await loginWithPassword(String(f.get('login') ?? ''), String(f.get('password') ?? ''), false);
    btn.disabled = false;
    if (!r.ok) {
      if (msg) msg.textContent = r.error.charAt(0).toUpperCase() + r.error.slice(1) + (/[.!?]$/.test(r.error) ? '' : '.');
      return;
    }
    await flushQueue();
    onDone();
  });
}

export function wireNickForm(box: HTMLElement, onDone: () => void) {
  const form = box.querySelector<HTMLFormElement>('[data-rk-nick]');
  if (!form) return;
  wireEntrarConta(box, onDone);
  const msg = box.querySelector<HTMLElement>('[data-rk-msg]')!;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = form.querySelector('input')!;
    const btn = form.querySelector('button')!;
    btn.disabled = true;
    msg.textContent = 'Criando…';
    const r = await createAccount(input.value);
    btn.disabled = false;
    if (!r.ok) {
      msg.textContent = r.error.charAt(0).toUpperCase() + r.error.slice(1) + '.';
      return;
    }
    if (r.changed) msg.textContent = `Esse apelido já existia — você ficou como “${r.account.nickname}”.`;
    await flushQueue();
    onDone();
  });
}

/** Formulário "Trocar apelido" (fica escondido até clicar no botão ao lado do apelido). */
export function renameForm(current: string): string {
  return `<form class="guess rk-form" data-rk-rename-form autocomplete="off">
      <label class="sr-only" for="rk-rename-input">Novo apelido</label>
      <input id="rk-rename-input" type="text" value="${esc(current)}" minlength="3" maxlength="${NICK_MAX}"
        autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done" required />
      <button class="btn primary" type="submit">Salvar</button>
    </form>
    <p class="fine" role="status" data-rk-rename-msg>Você continua o mesmo jogador: pontos, histórico e 1x1 ficam. Dá para trocar uma vez a cada 24 horas.</p>`;
}

/** Quando dá para trocar de novo, em texto ("amanhã às 15:04", "hoje às 22:10"). */
export function nextChangeText(iso: string, now = new Date()): string {
  const at = new Date(iso);
  const hm = at.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
  const day = (d: Date) => d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  const tomorrow = new Date(now.getTime() + 86_400_000);
  const when = day(at) === day(now) ? 'hoje' : day(at) === day(tomorrow) ? 'amanhã' : `em ${day(at)}`;
  return `${when} às ${hm}`;
}

export function wireRenameForm(box: HTMLElement, onDone: () => void) {
  const toggle = box.querySelector<HTMLButtonElement>('[data-rk-rename]');
  const wrap = box.querySelector<HTMLElement>('#rk-rename');
  const form = box.querySelector<HTMLFormElement>('[data-rk-rename-form]');
  if (!toggle || !wrap || !form) return;
  const msg = box.querySelector<HTMLElement>('[data-rk-rename-msg]')!;
  const input = form.querySelector('input')!;
  toggle.addEventListener('click', () => {
    const open = wrap.hidden;
    wrap.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    toggle.textContent = open ? 'Cancelar' : 'Trocar apelido';
    if (open) {
      input.focus();
      input.select();
    }
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button')!;
    btn.disabled = true;
    msg.textContent = 'Salvando…';
    const r = await renameAccount(input.value);
    btn.disabled = false;
    if (!r.ok) {
      const err = r.error.charAt(0).toUpperCase() + r.error.slice(1);
      msg.textContent = r.nextChangeAt ? `${err}. Você poderá trocar de novo ${nextChangeText(r.nextChangeAt)}.` : `${err}.`;
      return;
    }
    onDone();
    const done = box.querySelector<HTMLElement>('.rk-me .fine');
    if (done) done.insertAdjacentHTML('beforeend', ` <span class="rk-saved" role="status">Apelido trocado ✓</span>`);
  });
}

const rankLine = (r: ServerResult) =>
  r.rank
    ? `<b>#${r.rank}</b> de ${formatPoints(r.totalPlayers)} jogador${r.totalPlayers === 1 ? '' : 'es'} hoje`
    : 'posição ainda sendo calculada';

/**
 * Painel "Ranking global" no fim de uma diária (Trivia, Jogador do dia, Top 5).
 * `onResult` recebe o resultado oficial do servidor (a Trivia usa para mostrar o % real de cada resposta).
 */
export function mountRankingPanel(
  el: HTMLElement | null,
  mode: RankedMode,
  date: string,
  onResult?: (r: ServerResult) => void,
  /**
   * Jogos que entram pelo fim da diária (Linha do tempo, Conexões, Trajetória, Maior ou menor, Flash): manda a partida
   * de novo depois de a pessoa criar o apelido aqui (sem conta, ela não foi).
   */
  reenviar?: () => void,
) {
  if (!el) return;
  if (!onlineEnabled()) {
    el.remove();
    return;
  }
  el.classList.add('rk-panel');
  const title = `<p class="rk-title"><span aria-hidden="true">🏆</span> Ranking global · ${esc(MODE_LABEL[mode])}</p>`;

  const render = async () => {
    const acc = getAccount();
    if (!acc) {
      el.innerHTML = `${title}
        <p class="muted">Escolha um apelido para entrar no ranking de hoje${
          isQueued(mode, date) || (isPeloAcerto(mode) && reenviar) ? ' — sua partida já está guardada e vai junto' : ''
        }.</p>
        ${nickForm(`rk-nick-${mode}`, 'Entrar no ranking')}`;
      wireNickForm(el, () => {
        reenviar?.();
        void render();
      });
      return;
    }
    const cached = sentResult(mode, date);
    el.innerHTML = `${title}<p class="muted" data-rk-body>${cached ? body(cached) : 'Enviando sua partida…'}</p>`;
    await flushQueue();
    if (isPeloAcerto(mode)) await esperarAcerto(PELO_ACERTO[mode], date);
    const day = await refreshMyDay(date);
    const fresh = day?.results.find((r) => r.mode === mode) ?? sentResult(mode, date);
    const target = el.querySelector<HTMLElement>('[data-rk-body]')!;
    if (fresh) {
      target.innerHTML = body(fresh, day?.overall);
      onResult?.(fresh);
    } else if (isQueued(mode, date)) {
      target.textContent = 'Ranking fora do ar agora. Sua pontuação local está salva e a partida será enviada depois.';
    } else {
      target.textContent = 'Esta partida não entrou no ranking (foi jogada antes do ranking existir, ou fora do prazo).';
    }
  };

  const body = (r: ServerResult, overall?: { rank: number | null; totalPlayers: number }) => {
    const pts =
      mode === 'trivia_daily'
        ? `${formatPoints(r.rawScore ?? 0)} pts com a raridade real (${formatPoints(r.score)}/1.000 no ranking)`
        : `${formatPoints(r.score)}/1.000 pts no ranking`;
    const prov =
      mode === 'trivia_daily' && !r.final
        ? '<br><span class="fine">Provisório: a raridade real muda conforme mais gente joga e fecha à meia-noite (com 2h de tolerância).</span>'
        : '';
    const geral = overall?.rank ? `<br>Geral do dia (todos os jogos): <b>#${overall.rank}</b> de ${formatPoints(overall.totalPlayers)}.` : '';
    return `${rankLine(r)} · ${pts}.${geral}${prov}
      <br><a href="#/ranking/${tabOf(mode)}">Ver ranking completo →</a> <span class="fine">· jogando como ${esc(getAccount()?.nickname ?? '')}</span>`;
  };

  void render();
}

/** Mostra, em cada round do resultado da Trivia, o % REAL de quem deu a mesma resposta. */
export function annotateTriviaRounds(root: HTMLElement, r: ServerResult) {
  for (const round of r.rounds ?? []) {
    const slot = root.querySelector<HTMLElement>(`[data-real="${CSS.escape(round.promptId)}"]`);
    if (!slot) continue;
    if (!round.answerId) {
      slot.innerHTML = round.flag ? `<span class="fine">Não contou no ranking: ${esc(round.flag)}.</span>` : '';
      continue;
    }
    const n = r.submissions ?? 0;
    const pct = round.pct ?? 0;
    const txt = r.usingEstimate
      ? `📊 ${formatPoints(round.count)} de ${formatPoints(n)} jogadores deram essa resposta hoje (ainda são poucos: vale a raridade de todos que já jogaram a pergunta).`
      : `📊 ${pct < 10 ? 'Só ' : ''}<b>${formatRarity(Math.round(pct * 10) / 10)}</b> dos ${formatPoints(n)} jogadores de hoje responderam isso → <b>${formatPoints(round.points)} pts</b> no ranking.`;
    slot.innerHTML = txt;
  }
}

/** Respostas mais dadas hoje em cada round (só depois de jogar — o servidor bloqueia antes). */
export async function annotateTriviaStats(root: HTMLElement, date: string) {
  const r = await getDayStats(date);
  if (!r.ok) return;
  for (const round of r.data.rounds) {
    const slot = root.querySelector<HTMLElement>(`[data-top="${CSS.escape(round.promptId)}"]`);
    if (!slot || !r.data.submissions) continue;
    const top = round.answers.filter((a) => a.count > 0).slice(0, 3);
    if (!top.length) continue;
    slot.innerHTML = `Mais respondidas hoje: ${top.map((a) => `${esc(a.name)} <b>${formatRarity(Math.round(a.pct))}</b>`).join(' · ')}`;
  }
}

// ------------------------------------------------------------------ página Ranking

const TABS: { slug: string; mode: LeaderboardMode; label: string; short?: string; duel?: true }[] = [
  { slug: 'geral', mode: 'all', label: 'Geral', short: 'Geral (soma)' },
  { slug: 'trivia', mode: 'trivia_daily', label: 'Trivia' },
  { slug: 'jogador', mode: 'jogador_do_dia', label: 'Jogador do dia', short: 'Jogador' },
  { slug: 'top5', mode: 'top5', label: 'Top 5' },
  { slug: 'mapas', mode: 'mapas_daily', label: 'Mapas' },
  { slug: 'linha-do-tempo', mode: 'linha_do_tempo', label: 'Linha do tempo' },
  { slug: 'conexoes', mode: 'conexoes', label: 'Conexões' },
  { slug: 'trajetoria', mode: 'trajetoria', label: 'Trajetória' },
  { slug: 'maior-ou-menor', mode: 'maior_ou_menor', label: 'Maior ou menor' },
  { slug: 'flash', mode: 'flash', label: 'Flash' },
  { slug: 'agente', mode: 'agente_do_dia', label: 'Agente do dia', short: 'Agente' },
  { slug: 'habilidade', mode: 'habilidade_do_dia', label: 'Habilidade do dia', short: 'Habilidade' },
  { slug: 'arma', mode: 'arma_do_dia', label: 'Arma do dia', short: 'Arma' },
  { slug: 'frase', mode: 'frase_do_dia', label: 'Frase do dia', short: 'Frase' },
  { slug: 'ranking-do-dia', mode: 'ranking_do_dia', label: 'Ranking do dia', short: 'Ranking' },
  // 1x1 ao vivo: ranking à parte (vitórias e taxa de vitória), que NÃO entra no Geral.
  { slug: '1x1', mode: 'all', label: '1x1', duel: true },
];
/** Recorte do ranking do 1x1 por jogo (4º segmento da rota: #/ranking/1x1/<período>/<jogo>). */
const DUEL_MODES: { slug: string; mode: LiveMode | 'all'; label: string }[] = [
  { slug: 'todos', mode: 'all', label: 'Todos os jogos' },
  ...LIVE_MODES.map((m) => ({ slug: m, mode: m, label: LIVE_MODE_LABEL[m] })),
];
const PERIODS: { slug: string; period: Period; label: string; short?: string }[] = [
  { slug: 'hoje', period: 'day', label: 'Hoje' },
  { slug: 'semana', period: 'week', label: 'Semana' },
  { slug: 'sempre', period: 'all', label: 'Desde o início', short: 'Sempre' },
];
/** Como cada jogo que entra pelo fim da diária vira pontos no ranking (a conta fica em server/src/core/puzzles.ts). */
const EXPLICA_NOVOS = {
  conexoes: 'Achar os 4 grupos sem errar vale 1.000; cada erro tira 200. Perdendo, vale 100 por grupo achado.',
  trajetoria: 'Acertar o jogador no 1º palpite vale 1.000; cada palpite a mais tira 150 (6º palpite = 250). Errar vale 0.',
  maior_ou_menor: 'Cada acerto vale 100: chegar ao fim das 10 rodadas sem errar vale 1.000.',
  agente_do_dia: 'Acertar o agente no 1º palpite vale 1.000; cada palpite a mais tira 150 (6º palpite = 250). Errar vale 0.',
  arma_do_dia: 'Acertar a arma no 1º palpite vale 1.000; cada palpite a mais tira 150 (6º palpite = 250). Errar vale 0.',
  frase_do_dia:
    'Acertar o agente no 1º palpite vale 850; cada palpite a mais tira 150 (6º = 100). O bônus (situação da fala certa) soma 150. Errar vale 0.',
  ranking_do_dia:
    'Montar o top 5 certo na 1ª tentativa vale 1.000; cada tentativa a mais tira 150 (5ª = 400). Sem acertar, 50 por posição verde na melhor tentativa (até 200).',
  habilidade_do_dia:
    'Acertar o agente no 1º palpite vale 850; cada palpite a mais tira 150 (6º = 100). O bônus (nome da habilidade certo) soma 150. Errar vale 0.',
  flash: 'Cada uma das 5 cartas vale até 200: acertando o mapa de primeira, 200; cada erro antes tira 40. Carta errada vale 0.',
} as const;

const tabOf = (mode: RankedMode) => TABS.find((t) => t.mode === mode && !t.duel)!.slug;

export function rankingTabs(tabSlug?: string, periodSlug?: string, duelSlug?: string) {
  const tab = TABS.find((t) => t.slug === tabSlug) ?? TABS[0];
  const per = PERIODS.find((p) => p.slug === periodSlug) ?? PERIODS[0];
  const duel = DUEL_MODES.find((d) => d.slug === duelSlug) ?? DUEL_MODES[0];
  return { tab, per, duel };
}

function row(e: LeaderboardEntry): string {
  const medal = e.rank === 1 ? '🥇' : e.rank === 2 ? '🥈' : e.rank === 3 ? '🥉' : '';
  return `<li class="rk-row${e.me ? ' rk-me' : ''}">
    <span class="rk-pos">${medal || `#${e.rank}`}</span>
    <span class="rk-nick"><a class="rk-row-jog" href="${hrefPerfil(e.nickname)}">${avatarHtml(e.avatar, e.nickname, 'rk-row-foto')}<span class="rk-nick-txt">${esc(e.nickname)}</span></a>${e.me ? ' <span class="you">você</span>' : ''}</span>
    <span class="rk-days">${e.days} dia${e.days === 1 ? '' : 's'}</span>
    <b class="rk-pts">${formatPoints(e.score)}</b>
  </li>`;
}

/**
 * Quadro que separa as duas coisas: o Ranking (esta página, pontos das diárias) e o Ranked
 * (duelos valendo elo, com ranking próprio por liga).
 */
export function rankingVsRankedHtml(): string {
  return `<aside class="card rk-vs" aria-label="Ranking e Competitivo são coisas diferentes">
    <div class="rk-vs-lado">
      <p class="rk-vs-tit">🏆 Ranking <span class="rk-vs-aqui">você está aqui</span></p>
      <p>Pontos das <b>diárias</b> (Trivia, Jogador, Top 5, Mapas) e vitórias no 1x1. Todo mundo entra só jogando.</p>
    </div>
    <div class="rk-vs-lado rk-vs-ranked">
      <p class="rk-vs-tit">${emblemaHtml(8)} Competitivo</p>
      <p>Duelo de Mapas <b>valendo elo</b>, de Ferro a Radiante, com liga semanal e ranking próprio, que fica só no Competitivo. Precisa vincular o Discord.</p>
      <p class="rk-vs-acoes"><a class="btn primary small" href="#/ranked">Jogar competitivo</a><a class="btn small" href="#/ranked/ligas">Ranking do competitivo</a></p>
    </div>
  </aside>`;
}

/** `focoEu`: veio de "ver no ranking" (Minha conta) — rola até a sua linha e destaca. */
/** Controle segmentado com rótulo (tipo de ranking, jogo, período). */
const seg = (rot: string, ops: { href: string; label: string; on: boolean }[], cls = '') =>
  `<div class="rk-seg-grupo ${cls}"><span class="rk-seg-rot" aria-hidden="true">${rot}</span><nav class="rk-seg" aria-label="${rot}">${ops
    .map((o) => `<a class="rk-seg-op" href="${o.href}"${o.on ? ' aria-current="true"' : ''}>${esc(o.label)}</a>`)
    .join('')}</nav></div>`;

/** "Ranking de": Diárias | 1x1. O ranking do competitivo mora só no Competitivo; aqui fica o link para lá. */
export function rankingTipoHtml(atual: 'diarias' | '1x1', href: { diarias?: string; duelo?: string } = {}): string {
  const op = (h: string, ico: string, nome: string, sub: string, on: boolean) =>
    `<a class="rk-tipo-op" href="${h}"${on ? ' aria-current="true"' : ''}><span class="rk-tipo-ico" aria-hidden="true">${ico}</span><span class="rk-tipo-txt"><b>${nome}</b><small>${sub}</small></span></a>`;
  return `<div class="rk-tipo-linha"><nav class="rk-tipo" aria-label="Ranking de">${op(href.diarias ?? '#/ranking', '📅', 'Diárias', 'pontos dos jogos do dia', atual === 'diarias')}${op(
    href.duelo ?? '#/ranking/1x1',
    '⚔️',
    '1x1',
    'vitórias nos duelos',
    atual === '1x1',
  )}</nav><a class="rk-tipo-op rk-tipo-comp" href="#/ranked/ligas"><span class="rk-tipo-ico" aria-hidden="true">🏅</span><span class="rk-tipo-txt"><b>Competitivo</b><small>ranking das ligas, no Competitivo</small></span><span class="rk-tipo-seta" aria-hidden="true">→</span></a></div>`;
}

export function mountRankingPage(main: HTMLElement, tabSlug?: string, periodSlug?: string, duelSlug?: string, focoEu = false): () => void {
  const { tab, per, duel } = rankingTabs(tabSlug, periodSlug, duelSlug);
  let alive = true;
  // Três escolhas, cada uma num controle segmentado com rótulo: tipo (Diárias | 1x1), jogo e período.
  const tipoHtml = rankingTipoHtml(tab.duel ? '1x1' : 'diarias', {
    diarias: `#/ranking/${tab.duel ? 'geral' : tab.slug}/${per.slug}`,
    duelo: `#/ranking/1x1/${per.slug}/${duel.slug}`,
  });
  const jogoHtml = tab.duel
    ? seg('Jogo', DUEL_MODES.map((d) => ({ href: `#/ranking/1x1/${per.slug}/${d.slug}`, label: d.label, on: d === duel })))
    : // Nove jogos e o Geral não cabem lado a lado: uma lista de escolha.
      `<label class="rk-seg-grupo rk-jogo"><span class="rk-seg-rot">Jogo</span><select class="rk-jogo-sel" data-rk-jogo>${TABS.filter((t) => !t.duel)
        .map((t) => `<option value="#/ranking/${t.slug}/${per.slug}"${t === tab ? ' selected' : ''}>${esc(t.short ?? t.label)}</option>`)
        .join('')}</select></label>`;
  const perHtml = seg(
    'Período',
    PERIODS.map((p) => ({ href: `#/ranking/${tab.slug}/${p.slug}${tab.duel ? `/${duel.slug}` : ''}`, label: p.short ?? p.label, on: p === per })),
  );
  const explain = tab.duel
    ? 'Partidas do 1x1 (ao vivo e offline): ordem por vitórias, depois taxa de vitória. Abandono, desistência e tempo esgotado contam como derrota. Fica separado do Geral, que soma só as diárias.'
    : tab.mode === 'all'
      ? 'Soma dos nove jogos diários. Cada jogo vale de 0 a 1.000 pontos por dia, para nenhum dominar o outro.'
      : tab.mode === 'trivia_daily'
        ? 'Pontos da Trivia diária com a raridade REAL: quanto menos gente deu a sua resposta, mais ela vale (0 a 1.000 por dia; 1.000 = 7.000 pts na partida).'
        : tab.mode === 'jogador_do_dia'
          ? 'Acertar o jogador em 1 palpite vale 1.000; cada palpite a mais tira 100 (8 palpites = 300). Errar vale 0.'
          : tab.mode === 'top5' || tab.mode === 'linha_do_tempo'
            ? 'São 3 tentativas: acertar a ordem na 1ª vale 1.000, na 2ª, 800 e na 3ª, 600. Errar vale 50 por posição certa na melhor tentativa.'
            : (EXPLICA_NOVOS[tab.mode as keyof typeof EXPLICA_NOVOS] ?? '');

  main.innerHTML = `<section class="card">
    <p class="eyebrow">${tab.duel ? 'Ranking do 1x1' : 'Ranking das diárias'}</p>
    <div class="rk-topo"><h1>🏆 Ranking</h1>
    <details class="rk-info"><summary>Como funciona</summary>
      <p class="fine">${tab.duel ? 'As vitórias nas partidas 1x1 contra amigos.' : 'Os pontos dos jogos do dia.'} É só jogar com um apelido que você entra — sem elo, sem liga. ${esc(explain)}${tab.duel ? ' <a href="#/1x1">Desafiar alguém →</a>' : ' Só as diárias contam — modo livre, ilimitado, arquivo e categoria ficam de fora.'}</p>
      ${tab.duel ? '' : `<p class="fine"><b>Parcial</b>: ${tab.mode === 'all' || tab.mode === 'trivia_daily' ? 'enquanto o dia não fecha, a raridade real da Trivia ainda muda — os pontos de hoje podem subir ou descer.' : 'o dia ainda está aberto — a posição pode mudar até ele fechar.'}</p>`}</details></div>
    ${tipoHtml}
    <div class="rk-filtros">${jogoHtml}${perHtml}</div>
    <div data-rk-account></div>
    <div data-rk-board aria-live="polite"><p class="muted">Carregando…</p></div>
    ${tab.mode === 'mapas_daily' ? '<p class="fine">Tem também o <a href="#/mapas/semanal">🏆 Desafio semanal de mapas</a>, com ranking próprio (fora do Geral).</p>' : ''}
  </section>
  ${rankingVsRankedHtml()}`;
  main.querySelector<HTMLSelectElement>('[data-rk-jogo]')?.addEventListener('change', (e) => {
    location.hash = (e.target as HTMLSelectElement).value;
  });
  const board = main.querySelector<HTMLElement>('[data-rk-board]')!;
  const accountBox = main.querySelector<HTMLElement>('[data-rk-account]')!;

  if (!onlineEnabled()) {
    board.innerHTML = `<p class="muted">O ranking global não está ativo nesta versão do site. Todos os jogos funcionam
      normalmente, com a pontuação salva no seu navegador. <a href="#/estatisticas">Ver suas estatísticas →</a></p>`;
    return () => {};
  }

  const drawAccount = () => {
    const acc = getAccount();
    accountBox.innerHTML = acc
      ? `<div class="rk-me">
          <p class="fine rk-eu"><b data-rk-me-nick>${esc(acc.nickname)}</b><span class="rk-eu-pos" data-rk-me-pos></span>
            <span class="rk-eu-acoes"><button class="link-btn" type="button" data-rk-rename aria-expanded="false" aria-controls="rk-rename">Trocar apelido</button>
            · <a href="#/conta">Conta</a></span></p>
          <div id="rk-rename" hidden>${renameForm(acc.nickname)}</div>
        </div>`
      : `<div class="rk-panel"><p class="rk-title">Entre no ranking</p>
          <p class="muted">Escolha um apelido. Suas próximas diárias (e as de hoje que ainda estão no prazo) entram automaticamente.</p>
          ${nickForm('rk-nick-page', 'Criar apelido')}</div>`;
    wireNickForm(accountBox, () => {
      drawAccount();
      void load().then(posNaFaixa);
    });
    wireRenameForm(accountBox, () => {
      drawAccount();
      void load().then(posNaFaixa);
    });
  };

  /** A posição de quem está logado sobe para a faixa do apelido (uma linha só, em vez de duas). */
  const posNaFaixa = () => {
    const pos = accountBox.querySelector<HTMLElement>('[data-rk-me-pos]');
    const mine = board.querySelector<HTMLElement>('[data-rk-mine]');
    if (!pos || !mine) return;
    pos.innerHTML = mine.innerHTML;
    mine.remove();
  };

  const load = async () => {
    if (tab.duel) {
      const d = await getDuelLeaderboard(duel.mode, per.period);
      if (!alive) return;
      board.innerHTML = d.ok ? renderDuelBoard(d.data) : '<p class="muted">Ranking fora do ar agora. Tente de novo em instantes.</p>';
      return;
    }
    await flushQueue();
    const r = await getLeaderboard(tab.mode, per.period);
    if (!alive) return;
    if (!r.ok) {
      board.innerHTML = `<p class="muted">Ranking fora do ar agora. Os jogos continuam funcionando — sua pontuação fica salva e
        é enviada depois.</p>`;
      return;
    }
    board.innerHTML = renderBoard(r.data);
    if (focoEu) {
      focoEu = false;
      const eu = board.querySelector<HTMLElement>('li.rk-row.rk-me');
      if (eu) {
        eu.classList.add('rk-flash');
        eu.scrollIntoView({ block: 'center', behavior: 'smooth' });
      } else board.querySelector<HTMLElement>('.rk-mine, .fine')?.scrollIntoView({ block: 'center' });
    }
  };

  drawAccount();
  void load().then(posNaFaixa);
  return () => {
    alive = false;
  };
}

function renderBoard(b: Leaderboard): string {
  const range = b.from === b.to ? formatDateBR(b.to) : `${formatDateBR(b.from)} a ${formatDateBR(b.to)}`;
  if (!b.entries.length) {
    return `<p class="muted">Ninguém pontuou ainda em ${esc(range)}. Seja o primeiro!</p>`;
  }
  const meOutside = b.me && !b.entries.some((e) => e.me) ? `<li class="rk-gap" aria-hidden="true">…</li>${row(b.me)}` : '';
  const mine = b.me
    ? `<p class="rk-mine" data-rk-mine><b>#${b.me.rank}</b> de ${formatPoints(b.totalPlayers)} · ${formatPoints(b.me.score)} pts</p>`
    : getAccount()
      ? '<p class="rk-mine" data-rk-mine>sem pontos neste período</p>'
      : '';
  return `${mine}
    <p class="fine rk-meta">${b.from === b.to ? '' : `${esc(range)} · `}${formatPoints(b.totalPlayers)} jogador${b.totalPlayers === 1 ? '' : 'es'}${
      !b.provisional
        ? ''
        : ` · <span class="rk-parcial" title="${
            b.mode === 'jogador_do_dia' || b.mode === 'top5' || b.mode === 'mapas_daily' ? 'O dia ainda está aberto' : 'A raridade real da Trivia muda até o dia fechar'
          }">parcial</span>`
    }</p>
    <ol class="rk-list">${b.entries.map(row).join('')}${meOutside}</ol>`;
}

function duelRow(e: DuelEntry): string {
  const medal = e.rank === 1 ? '🥇' : e.rank === 2 ? '🥈' : e.rank === 3 ? '🥉' : '';
  const rate = e.winRate.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
  return `<li class="rk-row${e.me ? ' rk-me' : ''}">
    <span class="rk-pos">${medal || `#${e.rank}`}</span>
    <span class="rk-nick"><a class="rk-row-jog" href="${hrefPerfil(e.nickname)}">${avatarHtml(e.avatar, e.nickname, 'rk-row-foto')}<span class="rk-nick-txt">${esc(e.nickname)}</span></a>${e.me ? ' <span class="you">você</span>' : ''}</span>
    <span class="rk-days" title="vitórias-derrotas-empates">${e.wins}V ${e.losses}D${e.draws ? ` ${e.draws}E` : ''} · ${rate}%</span>
    <b class="rk-pts">${formatPoints(e.wins)} <small>vit.</small></b>
  </li>`;
}

function renderDuelBoard(b: DuelBoard): string {
  const range = b.from === b.to ? formatDateBR(b.to) : `${formatDateBR(b.from)} a ${formatDateBR(b.to)}`;
  if (!b.entries.length) {
    return `<p class="muted">Nenhuma partida de 1x1 em ${esc(range)}. <a href="#/1x1">Crie uma sala e desafie alguém!</a></p>`;
  }
  const meOutside = b.me && !b.entries.some((e) => e.me) ? `<li class="rk-gap" aria-hidden="true">…</li>${duelRow(b.me)}` : '';
  const mine = b.me
    ? `<p class="rk-mine" data-rk-mine><b>#${b.me.rank}</b> de ${formatPoints(b.totalPlayers)} · ${b.me.wins} vitória${b.me.wins === 1 ? '' : 's'} em ${b.me.played} partida${b.me.played === 1 ? '' : 's'}</p>`
    : '';
  return `${mine}
    <p class="fine rk-meta">${b.from === b.to ? '' : `${esc(range)} · `}${formatPoints(b.totalPlayers)} jogador${b.totalPlayers === 1 ? '' : 'es'}</p>
    <ol class="rk-list">${b.entries.map(duelRow).join('')}${meOutside}</ol>`;
}
