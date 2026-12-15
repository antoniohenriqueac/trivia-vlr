import { formatPoints, formatRarity, pointsForRarity, tierFor, TIERS } from '../game/scoring';
import { onlineEnabled } from '../online/api';
import type { PublicAnswer } from '../online/play';

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export function tierBadge(rarity: number): string {
  const t = tierFor(rarity);
  return `<span class="tier tier-${t.id}">${t.name}</span>`;
}

/**
 * Tabela com todas as respostas de um prompt, das mais comuns (mais óbvias) para as mais raras.
 * O gabarito vem do servidor só depois que a rodada termina.
 */
export function answersTable(answers: PublicAnswer[] | undefined | null, highlightId: string | null, open = false): string {
  if (!answers) return '<p class="fine muted">A lista de respostas não carregou (sem conexão?). Ela aparece quando a internet voltar.</p>';
  const sorted = [...answers].sort((a, b) => b.rarity - a.rarity);
  // A barra atrás de cada resposta: quantos a deram, perto da mais comum (a mais comum enche a barra).
  const topo = Math.max(sorted[0]?.rarity ?? 0, 0.0001);
  const row = (a: (typeof sorted)[number]) => {
    const t = tierFor(a.rarity);
    const mine = a.id === highlightId;
    return `<li class="ans tier-bg-${t.id}${mine ? ' mine' : ''}" style="--pop:${Math.max(3, Math.round((a.rarity / topo) * 100))}%">
        <span class="ans-name">${esc(a.name)}${mine ? ' <span class="you">você</span>' : ''}</span>
        <span class="ans-meta"><span class="ans-pct">${formatRarity(a.rarity)}</span>
        <span class="ans-pts">${formatPoints(pointsForRarity(a.rarity))}<small> pts</small></span></span>
      </li>`;
  };
  // Listas grandes (ex.: skins com 100+ coleções): mostra as 20 mais comuns
  // (mais a resposta do jogador, se estiver fora delas) e esconde o resto.
  const LIMIT = 20;
  let visible = sorted;
  let hidden: typeof sorted = [];
  if (sorted.length > LIMIT + 4) {
    visible = sorted.slice(0, LIMIT);
    hidden = sorted.slice(LIMIT);
    const mineIdx = hidden.findIndex((a) => a.id === highlightId);
    if (mineIdx !== -1) visible = [...visible, ...hidden.splice(mineIdx, 1)];
  }
  const more = hidden.length
    ? `<details class="ans-more"><summary>Mostrar mais ${hidden.length} respostas (mais raras)</summary>
        <ul class="ans-list">${hidden.map(row).join('')}</ul></details>`
    : '';
  return `<details class="answers"${open ? ' open' : ''}>
    <summary>Ver todas as ${answers.length} respostas válidas</summary>
    <ul class="ans-list">${visible.map(row).join('')}</ul>${more}
    <p class="fine">% = quantos jogadores deram essa resposta, somando todo mundo que já jogou a pergunta (no começo, misturado com uma estimativa).</p>
  </details>`;
}

/** Legenda com as zonas de pontuação. */
export function zonesLegend(compact = false): string {
  let lower = 0;
  const items = TIERS.map((t) => {
    const range = t.id === 'comum' ? `mais de ${lower}%` : `${lower === 0 ? 'até' : `${lower}–`}${lower === 0 ? ' ' : ''}${t.maxRarity}%`;
    lower = t.maxRarity;
    return `<li class="zone tier-bg-${t.id}">
      <span class="tier tier-${t.id}">${t.name}</span>
      <span class="zone-range">${range}</span>
      <span class="zone-pts">${t.pointsLow}–${formatPoints(t.pointsHigh)} pts</span>
    </li>`;
  }).join('');
  return `<ul class="zones${compact ? ' compact' : ''}" aria-label="Zonas de pontuação">${items}</ul>`;
}

export const REPO_URL = 'https://github.com/antoniohenriqueac/trivia-vlr';

/**
 * Link "Faltou uma resposta?" que abre um issue no GitHub já preenchido com a
 * pergunta e o que o jogador digitou. Assim as listas vão sendo completadas com o uso.
 */
export function reportLink(prompt: { id: string; question: string }, guesses: string[]): string {
  const title = `Resposta faltando: ${prompt.id}`;
  const body = [
    `**Pergunta:** ${prompt.question} (\`${prompt.id}\`)`,
    '',
    `**O que eu digitei:** ${guesses.length ? guesses.map((g) => `\`${g}\``).join(', ') : '(escreva aqui)'}`,
    '',
    '**Por que deveria valer (fonte, se tiver):**',
    '',
  ].join('\n');
  const url = `${REPO_URL}/issues/new?${new URLSearchParams({ title, body, labels: 'resposta-faltando' })}`;
  return `<p class="report">Achou que sua resposta devia valer?
    <a href="${esc(url)}" target="_blank" rel="noopener">Avise aqui</a> — a lista é atualizada.</p>`;
}

/**
 * Aviso dos jogos com dados do VCT: valem até o Champions 2026, com os times do Stage 2. As trocas da
 * janela de transferências (offseason 2026→2027) só entram quando ela fechar.
 */
export function avisoTemporadaHtml(): string {
  return `<p class="aviso-temporada" role="note"><span aria-hidden="true">📅</span><span>Dados da <b>temporada VCT 2026, até o Champions</b>, com os times do Stage 2.
    Estamos esperando a <b>janela de transferências</b> fechar para atualizar os elencos de 2027.</span></p>`;
}

/** Compartilha pelo menu nativo (celular) ou copia para a área de transferência, avisando em `status`. */
export async function shareOrCopy(text: string, status: HTMLElement): Promise<void> {
  try {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      await navigator.share({ text });
      return;
    }
    await navigator.clipboard.writeText(text);
    status.textContent = 'Copiado! Cole onde quiser.';
  } catch {
    status.textContent = 'Não deu para copiar automaticamente — selecione o texto acima.';
  }
}

/**
 * Linha "só o link": o endereço num campo de leitura (toque seleciona tudo) e um botão
 * "Copiar link" — para quem quer colar só o link, sem a mensagem do convite.
 * Ligue com `wireCopyLink(root)`.
 */
export function copyLinkRow(url: string, label = 'Link do convite'): string {
  return `<div class="copy-link" data-copy-link>
    <input class="copy-link-url" type="text" readonly value="${esc(url)}" aria-label="${esc(label)}" spellcheck="false" />
    <button class="btn small" type="button" data-act="copy-link">Copiar link</button>
  </div>`;
}

/** Liga todas as linhas de `copyLinkRow` dentro de `root`. `status` recebe o aviso (opcional). */
export function wireCopyLink(root: HTMLElement, status?: HTMLElement | null) {
  root.querySelectorAll<HTMLElement>('[data-copy-link]').forEach((row) => {
    const input = row.querySelector<HTMLInputElement>('input')!;
    const btn = row.querySelector<HTMLButtonElement>('[data-act="copy-link"]')!;
    input.addEventListener('focus', () => input.select());
    btn.addEventListener('click', async () => {
      const say = (msg: string) => {
        if (status) status.textContent = msg;
      };
      try {
        await navigator.clipboard.writeText(input.value);
        btn.textContent = 'Link copiado ✓';
        say('Link copiado! Cole onde quiser.');
        window.setTimeout(() => (btn.textContent = 'Copiar link'), 2500);
      } catch {
        input.focus();
        input.select();
        say('Não deu para copiar automaticamente — o link está selecionado, é só copiar.');
      }
    });
  });
}

/**
 * Tela de "sem conexão": os jogos precisam do servidor (é lá que ficam perguntas e respostas).
 * O botão [data-act="retry"] fica por conta de quem chama.
 */
export function offlineHtml(detail?: string): string {
  const configured = onlineEnabled();
  return `<section class="card offline-card" role="alert">
    <p class="eyebrow">${configured ? 'Sem conexão' : 'Servidor indisponível'}</p>
    <h1>Os jogos precisam de internet 📡</h1>
    <p class="lead">${
      configured
        ? 'Não conseguimos falar com o servidor do Trivia VLR. As perguntas e as respostas ficam guardadas lá — assim ninguém espia o gabarito antes de jogar. Confira a sua conexão e tente de novo.'
        : 'Esta versão do site está sem o servidor do Trivia VLR configurado, e é lá que ficam as perguntas e as respostas dos jogos.'
    }</p>
    ${detail ? `<p class="fine">${esc(detail)}</p>` : ''}
    <div class="hero-actions">
      ${configured ? '<button class="btn primary" data-act="retry">Tentar de novo</button>' : ''}
      <a class="btn" href="#/">Voltar ao início</a>
    </div>
    <p class="fine">Seu progresso, sequências e estatísticas continuam salvos neste navegador.</p>
  </section>`;
}

/** Mensagem curta para erros que não são de conexão (ex.: limite de requisições). */
export function errorHtml(message: string): string {
  return `<section class="card" role="alert"><p class="eyebrow">Ops</p><h1>Não deu para carregar agora</h1>
    <p class="lead">${esc(message)}</p>
    <div class="hero-actions"><button class="btn primary" data-act="retry">Tentar de novo</button><a class="btn" href="#/">Voltar ao início</a></div></section>`;
}

export const loadingHtml = (text = 'Carregando…') =>
  `<section class="card loading-card" aria-busy="true"><p class="lead muted">${esc(text)}</p></section>`;

/**
 * Mostra a falha de uma chamada da API em `root` (sem conexão ou outro erro) com um botão
 * "Tentar de novo" que roda `retry`.
 */
export function showFailure(root: HTMLElement, r: { offline: boolean; error: string }, retry: () => void) {
  root.innerHTML = r.offline ? offlineHtml() : errorHtml(capitalize(r.error));
  root.querySelector('[data-act="retry"]')?.addEventListener('click', retry);
}

const capitalize = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) + (/[.!?]$/.test(s) ? '' : '.') : s);
