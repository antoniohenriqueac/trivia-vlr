import { nomeJogoDica } from '../game/dicas';
import { fmtQuando } from '../online/ranked';
import { getDicas, marcarDicaLida, type Dica } from './dica';
import { formatDateBR } from '../game/daily';
import { formatPoints } from '../game/scoring';
import { getAccount, getOnlineAgora, getPublicStats, onlineEnabled, type OnlineAgora, type PublicDay, type PublicStats } from '../online/api';
import { esc } from './html';

/**
 * Contador público de crescimento: a faixa no topo do hub e a página #/numeros
 * (cards grandes + partidas por dia, pensada para print e stream). Tudo some em
 * silêncio sem API: o site continua 100% jogável.
 *
 * Só conta o que chegou ao servidor: diárias enviadas por quem tem apelido e duelos
 * do 1x1 ao vivo. Partidas jogadas sem apelido (ou no modo livre) não entram.
 */

const REFRESH_MS = 60_000;
const ONLINE_MS = 30_000;

const plural = (n: number, one: string, many: string) => `${formatPoints(n)} ${n === 1 ? one : many}`;

/** Texto da faixa do hub (também usado como rótulo acessível). */
export function hubStatsText(s: PublicStats): string {
  return [
    plural(s.totals.matches, 'partida jogada', 'partidas jogadas'),
    plural(s.activePlayers.today, 'jogador hoje', 'jogadores hoje'),
    plural(s.totals.duels, 'duelo 1x1', 'duelos 1x1'),
  ].join(' · ');
}

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Valor da animação de contagem no instante `t` (0–1), com desaceleração no fim. */
export function countValue(to: number, t: number): number {
  const k = Math.min(1, Math.max(0, t));
  return Math.round(to * (1 - Math.pow(1 - k, 3)));
}

/** Anima de 0 até o valor de cada `[data-count]` dentro de `root`. */
export function animateCounts(root: HTMLElement, durationMs = 1200): () => void {
  const els = [...root.querySelectorAll<HTMLElement>('[data-count]')];
  const targets = els.map((el) => Number(el.dataset.count) || 0);
  const paint = (t: number) => els.forEach((el, i) => (el.textContent = formatPoints(countValue(targets[i], t))));
  if (reducedMotion() || typeof requestAnimationFrame !== 'function') {
    paint(1);
    return () => {};
  }
  let raf = 0;
  const start = performance.now();
  const step = (now: number) => {
    const t = (now - start) / durationMs;
    paint(t);
    if (t < 1) raf = requestAnimationFrame(step);
  };
  paint(0);
  raf = requestAnimationFrame(step);
  return () => cancelAnimationFrame(raf);
}

const num = (n: number) => `<b data-count="${n}">${formatPoints(n)}</b>`;

// ---------------------------------------------------------------- faixa do hub

/** Só o dono do site vê os números: a página #/numeros (link na conta) (o servidor também confere). */
const OWNER_NICK = 'opalatv';
export const isOwner = () => getAccount()?.nickname.toLowerCase() === OWNER_NICK;

// ---------------------------------------------------------------- gráfico

const CHART = { w: 720, h: 260, top: 28, right: 8, bottom: 30, left: 54 };

/** Teto "redondo" do eixo e as linhas de grade (3 divisões). */
export function niceMax(max: number): number {
  if (max <= 3) return 3;
  const raw = max / 3;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 3, 4, 5, 6, 8, 10].map((m) => m * pow).find((s) => s >= raw)!;
  return step * 3;
}

const shortDate = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;

export function dayTooltip(d: PublicDay): string {
  return `${formatDateBR(d.date)}: ${plural(d.total, 'partida', 'partidas')} (${plural(d.daily, 'diária', 'diárias')} · ${plural(d.duels, 'duelo 1x1', 'duelos 1x1')})`;
}

/**
 * Barras das partidas por dia (uma série só: o título nomeia, sem legenda).
 * Rótulos seletivos: o maior dia e hoje. Cada dia tem uma área de toque da altura toda.
 */
export function chartSvg(days: PublicDay[]): string {
  const { w, h, top, right, bottom, left } = CHART;
  const ih = h - top - bottom;
  const iw = w - left - right;
  const max = niceMax(Math.max(0, ...days.map((d) => d.total)));
  const slot = iw / Math.max(1, days.length);
  const gap = 2;
  const bw = Math.max(2, slot - gap);
  const y = (v: number) => top + ih - (v / max) * ih;
  const grid = [0, 1, 2, 3]
    .map((i) => {
      const v = (max / 3) * i;
      return `<line class="ch-grid${i === 0 ? ' ch-base' : ''}" x1="${left}" x2="${w - right}" y1="${y(v)}" y2="${y(v)}"/>
        <text class="ch-axis" x="${left - 8}" y="${y(v) + 4}" text-anchor="end">${formatPoints(Math.round(v))}</text>`;
    })
    .join('');
  const peak = days.reduce((best, d, i) => (d.total > (days[best]?.total ?? -1) ? i : best), 0);
  const last = days.length - 1;
  const bars = days
    .map((d, i) => {
      const x = left + i * slot + gap / 2;
      const bh = Math.max(0, (d.total / max) * ih);
      const r = Math.min(4, bw / 2, bh);
      // Topo arredondado (4px), base reta apoiada no eixo.
      const bar =
        d.total > 0
          ? `<path class="ch-bar" d="M${x},${top + ih} V${top + ih - bh + r} Q${x},${top + ih - bh} ${x + r},${top + ih - bh} H${x + bw - r} Q${x + bw},${top + ih - bh} ${x + bw},${top + ih - bh + r} V${top + ih} Z"/>`
          : '';
      const label =
        (i === peak && d.total > 0) || i === last
          ? `<text class="ch-val" x="${x + bw / 2}" y="${top + ih - bh - 8}" text-anchor="middle">${formatPoints(d.total)}</text>`
          : '';
      const tick =
        (last - i) % 7 === 0 // uma data por semana, terminando em "hoje"
          ? `<text class="ch-axis" x="${x + bw / 2}" y="${h - 8}" text-anchor="middle">${i === last ? 'hoje' : shortDate(d.date)}</text>`
          : '';
      return `<g class="ch-day" data-i="${i}" tabindex="0" role="listitem" aria-label="${esc(dayTooltip(d))}">
          <rect class="ch-hit" x="${left + i * slot}" y="${top}" width="${slot}" height="${ih}"/>${bar}${label}${tick}</g>`;
    })
    .join('');
  return `<svg class="ch" viewBox="0 0 ${w} ${h}" role="img" aria-label="Partidas por dia nos últimos ${days.length} dias">
    ${grid}<g role="list">${bars}</g></svg>`;
}

function wireTooltip(box: HTMLElement, days: PublicDay[]) {
  const tip = box.querySelector<HTMLElement>('[data-ch-tip]');
  if (!tip) return;
  const show = (g: Element) => {
    const d = days[Number((g as HTMLElement).dataset.i)];
    if (!d) return;
    box.querySelectorAll('.ch-day.on').forEach((x) => x.classList.remove('on'));
    g.classList.add('on');
    tip.innerHTML = `<b>${esc(formatDateBR(d.date))}</b><span>${plural(d.total, 'partida', 'partidas')}</span>
      <span class="muted">${plural(d.daily, 'diária', 'diárias')} · ${plural(d.duels, 'duelo 1x1', 'duelos 1x1')}</span>`;
    const r = (g.querySelector('.ch-hit') as SVGGraphicsElement).getBoundingClientRect();
    const b = box.getBoundingClientRect();
    const x = Math.min(Math.max(r.left + r.width / 2 - b.left, 70), b.width - 70);
    tip.style.left = `${x}px`;
    tip.hidden = false;
  };
  const hide = () => {
    tip.hidden = true;
    box.querySelectorAll('.ch-day.on').forEach((x) => x.classList.remove('on'));
  };
  box.querySelectorAll('.ch-day').forEach((g) => {
    g.addEventListener('pointerenter', () => show(g));
    g.addEventListener('focus', () => show(g));
    g.addEventListener('blur', hide);
  });
  box.addEventListener('pointerleave', hide);
}

// ---------------------------------------------------------------- página #/numeros

function card(label: string, value: number, sub = '', big = false): string {
  return `<div class="nm-card${big ? ' nm-big' : ''}"><span class="nm-label">${esc(label)}</span>
    <span class="nm-value">${num(value)}</span>${sub ? `<span class="nm-sub">${sub}</span>` : ''}</div>`;
}

export function renderNumbers(s: PublicStats): string {
  const t = s.totals;
  const by = s.todayByMode;
  const table = s.matchesPerDay
    .slice()
    .reverse()
    .map((d) => `<tr><td>${esc(formatDateBR(d.date))}</td><td>${formatPoints(d.daily)}</td><td>${formatPoints(d.duels)}</td><td><b>${formatPoints(d.total)}</b></td></tr>`)
    .join('');
  return `
    <div class="nm-grid">
      ${card('Partidas jogadas', t.matches, `${plural(t.dailyMatches, 'diária', 'diárias')} · ${plural(t.duels, 'duelo 1x1', 'duelos 1x1')}`, true)}
      ${card('Jogadores', t.players, 'com apelido no ranking', true)}
      ${card('Jogadores hoje', s.activePlayers.today)}
      ${card('Últimos 7 dias', s.activePlayers.last7Days, 'jogadores únicos')}
      ${card('Duelos 1x1', t.duels, 'ao vivo')}
      ${
        s.record
          ? card('Recorde num dia', s.record.players, `jogadores em ${esc(formatDateBR(s.record.date))}`)
          : card('Recorde num dia', 0, 'ainda sem recorde')
      }
    </div>
    <h2 class="nm-h">Diária de hoje</h2>
    <div class="nm-grid nm-modes">
      ${card('🎯 Trivia', by.trivia_daily ?? 0, 'jogadores')}
      ${card('🕵️ Jogador do dia', by.jogador_do_dia ?? 0, 'jogadores')}
      ${card('🏆 Top 5', by.top5 ?? 0, 'jogadores')}
      ${card('🗺️ Mapas', by.mapas_daily ?? 0, 'jogadores')}
      ${card('📅 Linha do tempo', by.linha_do_tempo ?? 0, 'jogadores')}
      ${card('🧩 Conexões', by.conexoes ?? 0, 'jogadores')}
      ${card('🧭 Trajetória', by.trajetoria ?? 0, 'jogadores')}
      ${card('⚖️ Maior ou menor', by.maior_ou_menor ?? 0, 'jogadores')}
      ${card('⚡ Flash', by.flash ?? 0, 'jogadores')}
      ${card('🧑‍🚀 Agente do dia', by.agente_do_dia ?? 0, 'jogadores')}
      ${card('✨ Habilidade do dia', by.habilidade_do_dia ?? 0, 'jogadores')}
      ${card('🔫 Arma do dia', by.arma_do_dia ?? 0, 'jogadores')}
      ${card('💬 Frase do dia', by.frase_do_dia ?? 0, 'jogadores')}
      ${card('📊 Ranking do dia', by.ranking_do_dia ?? 0, 'jogadores')}
    </div>
    <h2 class="nm-h">Partidas por dia <span class="muted">· últimos ${s.matchesPerDay.length} dias</span></h2>
    <div class="nm-chart" data-ch>
      ${chartSvg(s.matchesPerDay)}
      <div class="ch-tip" data-ch-tip hidden></div>
    </div>
    <details class="nm-table"><summary>Ver em tabela</summary>
      <table><thead><tr><th>Dia</th><th>Diárias</th><th>Duelos 1x1</th><th>Total</th></tr></thead><tbody>${table}</tbody></table>
    </details>`;
}

/** Quem está com o site aberto agora (só contas: é quem bate presença). */
export function renderOnline(o: OnlineAgora): string {
  return `<div class="nm-online"><i class="nm-online-ponto" aria-hidden="true"></i><b>${formatPoints(o.total)}</b>
    <span>online agora</span><span class="muted"><b>${formatPoints(o.fila)}</b> na fila do competitivo · <b>${formatPoints(o.competitivo ?? 0)}</b> jogando o competitivo · <b>${formatPoints(o.partida)}</b> em partida 1x1</span></div>`;
}

/** As dicas recebidas: as não lidas primeiro (a ordem já vem do servidor). */
export function renderDicas(ds: Dica[]): string {
  const novas = ds.filter((d) => !d.lida).length;
  const item = (d: Dica) => `<li class="nm-dica${d.lida ? ' nm-dica-lida' : ''}">
      <p class="nm-dica-topo"><b>${esc(d.nickname)}</b><span class="nm-dica-tipo">${d.tipo === 'jogo-novo' ? '✨ Jogo novo' : `🛠️ ${esc(nomeJogoDica(d.jogo) || 'Melhoria')}`}</span><span class="muted">${esc(fmtQuando(d.createdAt))}</span></p>
      <p class="nm-dica-texto">${esc(d.texto)}</p>
      <button type="button" class="btn small ghost" data-dica-lida="${esc(d.id)}" data-para="${d.lida ? 0 : 1}">${d.lida ? 'Marcar como não lida' : 'Marcar como lida'}</button></li>`;
  return `<h2 class="nm-dicas-tit">💡 Dicas recebidas${novas ? ` <span class="nm-dicas-n">${novas} nova${novas === 1 ? '' : 's'}</span>` : ''}</h2>
    ${ds.length ? `<ul class="nm-dicas">${ds.map(item).join('')}</ul>` : '<p class="muted">Nenhuma dica ainda.</p>'}`;
}

export function mountNumbersPage(main: HTMLElement): () => void {
  main.innerHTML = `<section class="card nm">
    <p class="eyebrow">Trivia VLR em números</p>
    <h1>📊 Números</h1>
    <div data-nm-online></div>
    <div data-nm aria-live="polite"><p class="muted">Carregando…</p></div>
    <div data-nm-dicas></div>
    <p class="fine nm-foot">Contam só as partidas registradas no servidor: diárias enviadas por quem tem apelido no ranking e
      duelos do 1x1 ao vivo (cada duelo conta como uma partida). Partidas jogadas sem apelido, no modo livre, ilimitado,
      arquivo ou categoria não entram. Atualiza sozinho a cada minuto. O "online agora" conta quem está numa conta
      com o site aberto na frente (visitante sem apelido não aparece) e atualiza a cada 30 s. <a href="#/ranking">Ver o ranking →</a></p>
  </section>`;
  const box = main.querySelector<HTMLElement>('[data-nm]')!;
  if (!onlineEnabled()) {
    box.innerHTML = `<p class="muted">Os números do site não estão ativos nesta versão. Todos os jogos funcionam normalmente.
      <a href="#/">Jogar →</a></p>`;
    return () => {};
  }
  let alive = true;
  let stop = () => {};
  let first = true;
  const load = async () => {
    const r = await getPublicStats();
    if (!alive) return;
    if (!r.ok) {
      if (first) box.innerHTML = '<p class="muted">Os números estão fora do ar agora. Os jogos continuam funcionando — tente de novo em instantes.</p>';
      return;
    }
    stop();
    box.innerHTML = renderNumbers(r.data);
    wireTooltip(box.querySelector<HTMLElement>('[data-ch]')!, r.data.matchesPerDay);
    // Conta do zero só na primeira vez; nas atualizações os números só trocam.
    stop = first ? animateCounts(box, 1400) : () => {};
    first = false;
  };
  const onlineBox = main.querySelector<HTMLElement>('[data-nm-online]')!;
  const loadOnline = async () => {
    const r = await getOnlineAgora();
    if (alive && r.ok) onlineBox.innerHTML = renderOnline(r.data);
  };
  // Dicas dos jogadores (só o dono recebe a lista).
  const dicasBox = main.querySelector<HTMLElement>('[data-nm-dicas]')!;
  const loadDicas = async () => {
    const r = await getDicas();
    if (alive && r.ok) dicasBox.innerHTML = renderDicas(r.data.dicas);
  };
  dicasBox.addEventListener('click', async (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-dica-lida]');
    if (!b) return;
    b.disabled = true;
    await marcarDicaLida(b.dataset.dicaLida!, b.dataset.para === '1');
    void loadDicas();
  });
  void loadDicas();
  void load();
  void loadOnline();
  const timer = window.setInterval(() => void load(), REFRESH_MS);
  const timerOnline = window.setInterval(() => void loadOnline(), ONLINE_MS);
  return () => {
    alive = false;
    stop();
    window.clearInterval(timer);
    window.clearInterval(timerOnline);
  };
}
