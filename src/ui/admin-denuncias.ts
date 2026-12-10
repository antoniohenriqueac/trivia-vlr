import { ROTULO_MOTIVO, fmtQuando, getAdminReports, hrefPerfil, judgeReport, type AdminReport, type AdminReports, type StatusDenuncia } from '../online/ranked';
import { esc } from './html';

/**
 * #/admin/denuncias — a fila de revisão do competitivo (só o dono): cada denúncia com quem denunciou,
 * quem foi denunciado, o motivo e o histórico do denunciado. Dá para abrir a partida rodada a rodada,
 * julgar (procedente ou improcedente) e suspender o jogador da fila do competitivo.
 */

const ROTULO_STATUS: Record<StatusDenuncia, string> = { aberta: 'Aberta', procedente: 'Procedente', improcedente: 'Improcedente' };

export const fmtAte = (ms: number) => new Date(ms).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });

/** O cartão de uma denúncia, com os botões de julgar. `verPartida`: mostra o link para a partida. */
export function denunciaHtml(r: AdminReport, dias: number[], o: { verPartida?: boolean; now?: number } = {}): string {
  const now = o.now ?? Date.now();
  const historico =
    r.reportedTotal > 1 || r.reportedUpheld > 0
      ? `${esc(r.reported)} já recebeu <b>${r.reportedTotal}</b> denúncia${r.reportedTotal === 1 ? '' : 's'}${r.reportedUpheld ? `, <b>${r.reportedUpheld}</b> procedente${r.reportedUpheld === 1 ? '' : 's'}` : ''}.`
      : `Primeira denúncia contra ${esc(r.reported)}.`;
  const suspenso = r.suspendedUntil && r.suspendedUntil > now ? `<p class="den-susp">⛔ Suspenso do competitivo até ${esc(fmtAte(r.suspendedUntil))}. <button type="button" class="link-btn" data-den-acao="liberar">Tirar a suspensão</button></p>` : '';
  const opcoes = dias.filter((d) => d > 0).map((d) => `<option value="${d}"${d === 7 ? ' selected' : ''}>${d} dia${d === 1 ? '' : 's'}</option>`).join('');
  const acoes =
    r.status === 'aberta'
      ? `<button type="button" class="btn small" data-den-acao="improcedente">Improcedente</button>
         <button type="button" class="btn small" data-den-acao="procedente">Procedente, sem suspender</button>
         <span class="den-suspender"><button type="button" class="btn small primary" data-den-acao="suspender">Procedente e suspender por</button>
           <select data-den-dias aria-label="Dias de suspensão">${opcoes}</select></span>`
      : `<span class="den-status den-${r.status}">${ROTULO_STATUS[r.status]}${r.resolvedAt ? ` · ${esc(fmtQuando(r.resolvedAt, now))}` : ''}</span>
         <button type="button" class="btn small" data-den-acao="reabrir">Reabrir</button>`;
  return `<article class="den" data-den-id="${r.id}" data-den-status="${r.status}">
      <p class="den-topo"><span class="muted">#${r.id} · ${esc(fmtQuando(r.at, now))}</span>
        ${o.verPartida ? `<a class="btn small" href="#/admin/denuncias/${r.id}">▶ Ver a partida</a>` : ''}</p>
      <p class="den-quem"><a href="${hrefPerfil(r.reporter)}">${esc(r.reporter)}</a> denunciou <a href="${hrefPerfil(r.reported)}"><b>${esc(r.reported)}</b></a></p>
      <p class="den-motivo">${esc(ROTULO_MOTIVO[r.reason] ?? r.reason)}</p>
      ${r.note ? `<blockquote class="den-nota">${esc(r.note)}</blockquote>` : ''}
      <p class="den-hist muted">${historico}</p>
      ${suspenso}
      <div class="den-acoes">${acoes}</div>
      <p class="den-fb" role="status" data-den-fb></p>
    </article>`;
}

/** Liga os botões dos cartões dentro de `raiz`; `mudou` recebe a denúncia depois de cada ação. */
export function wireDenuncias(raiz: HTMLElement, mudou: (r: AdminReport) => void): () => void {
  const clique = async (e: Event) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-den-acao]');
    const card = b?.closest<HTMLElement>('[data-den-id]');
    if (!b || !card || !raiz.contains(card)) return;
    const id = Number(card.dataset.denId);
    const atual = card.dataset.denStatus as StatusDenuncia;
    const dias = Number(card.querySelector<HTMLSelectElement>('[data-den-dias]')?.value ?? 7);
    const acao = b.dataset.denAcao;
    card.querySelectorAll<HTMLButtonElement>('button').forEach((x) => (x.disabled = true));
    const r =
      acao === 'improcedente'
        ? await judgeReport(id, 'improcedente')
        : acao === 'procedente'
          ? await judgeReport(id, 'procedente')
          : acao === 'suspender'
            ? await judgeReport(id, 'procedente', dias)
            : acao === 'liberar'
              ? await judgeReport(id, atual, 0)
              : await judgeReport(id, 'aberta');
    if (!r.ok || !r.data.report) {
      card.querySelectorAll<HTMLButtonElement>('button').forEach((x) => (x.disabled = false));
      const fb = card.querySelector<HTMLElement>('[data-den-fb]');
      if (fb) fb.innerHTML = `<span class="bad">${esc(r.ok ? 'Não deu para gravar.' : r.status === 0 ? 'Sem conexão agora.' : r.error)}</span>`;
      return;
    }
    mudou(r.data.report);
  };
  raiz.addEventListener('click', clique);
  return () => raiz.removeEventListener('click', clique);
}

export function listaHtml(d: AdminReports | null, julgadas: boolean, erro = ''): string {
  const abas = `<div class="rk-seletor den-abas" role="tablist" aria-label="Denúncias">
      <button type="button" role="tab" aria-selected="${!julgadas}" data-den-aba="abertas">Abertas${d?.open ? ` <b class="rk-conta">${d.open}</b>` : ''}</button>
      <button type="button" role="tab" aria-selected="${julgadas}" data-den-aba="julgadas">Julgadas</button>
    </div>`;
  const corpo = erro
    ? `<p class="bad">${esc(erro)}</p>`
    : !d
      ? '<p class="muted">Carregando…</p>'
      : d.reports.length
        ? d.reports.map((r) => denunciaHtml(r, d.suspendDays, { verPartida: true })).join('')
        : `<p class="muted">${julgadas ? 'Nenhuma denúncia julgada ainda.' : 'Nenhuma denúncia esperando revisão. 🎉'}</p>`;
  return `<section class="card den-pagina"><h1>🚩 Denúncias do competitivo</h1>
      <p class="muted">Quem joga uma partida pode denunciar o adversário. Abra a partida para ver os palpites e o tempo de cada rodada antes de julgar. A suspensão só tira o jogador da fila do competitivo; o resto do site continua liberado.</p>
      ${abas}<div class="den-lista">${corpo}</div></section>`;
}

export function mountDenunciasPage(el: HTMLElement): () => void {
  let alive = true;
  let julgadas = false;
  let dados: AdminReports | null = null;

  const draw = (erro = '') => {
    el.innerHTML = listaHtml(dados, julgadas, erro);
    el.querySelectorAll<HTMLButtonElement>('[data-den-aba]').forEach((b) =>
      b.addEventListener('click', () => {
        julgadas = b.dataset.denAba === 'julgadas';
        dados = null;
        draw();
        void load();
      }),
    );
  };
  async function load() {
    const era = julgadas;
    const r = await getAdminReports(julgadas);
    if (!alive || era !== julgadas) return;
    if (!r.ok) return draw(r.status === 0 ? 'Sem conexão com o servidor agora.' : r.error);
    dados = r.data;
    draw();
  }
  const desligar = wireDenuncias(el, () => void load());
  draw();
  void load();
  return () => {
    alive = false;
    desligar();
  };
}
