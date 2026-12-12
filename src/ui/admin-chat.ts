import { adminAct } from '../online/admin';
import { getChatAdmin, resolverDenunciaChat, type ChatAdmin } from '../online/chat';
import { fmtQuando, hrefPerfil } from '../online/ranked';
import { esc } from './html';

/** #/admin/chat — só o dono: as mensagens denunciadas no chat geral (a punição é banir a conta do site). */

export function adminChatHtml(d: ChatAdmin | null, erro = '', now = Date.now()): string {
  if (erro) return `<p class="muted">${esc(erro)}</p>`;
  if (!d) return '<p class="muted">Carregando…</p>';
  const den = d.reports.length
    ? `<ul class="adm-papo-lista">${d.reports
        .map(
          (r) => `<li class="adm-papo-item">
        <p><a href="${hrefPerfil(r.reporter)}">${esc(r.reporter)}</a> denunciou <a href="${hrefPerfil(r.author)}"><b>${esc(r.author)}</b></a> <span class="muted">· ${esc(fmtQuando(r.at, now))}${r.total > 1 ? ` · ${r.total} denúncias contra ${esc(r.author)}` : ''}</span></p>
        <blockquote>${esc(r.text)}</blockquote>
        <div class="adm-papo-acoes"><button type="button" class="btn small" data-ac-ok="${r.id}">Não é nada</button>
          <span class="muted">Banir ${esc(r.author)} do site:</span>
          ${[1, 7, 0].map((n) => `<button type="button" class="btn small${n === 1 ? ' primary' : ''}" data-ac-banir="${n}" data-ac-quem="${esc(r.author)}">${n ? `${n} dia${n === 1 ? '' : 's'}` : 'para sempre'}</button>`).join('')}</div>
      </li>`,
        )
        .join('')}</ul>`
    : '<p class="muted">Nenhuma denúncia aberta. 🎉</p>';
  return `<section class="adm-papo"><h2>🚩 Mensagens denunciadas no chat</h2>${den}<p class="muted">Banir tira a conta do chat e do resto do site; para desfazer, abra a conta em Usuários.</p><p class="muted" data-ac-fb role="status"></p></section>`;
}

export function mountAdminChatPage(el: HTMLElement): () => void {
  let alive = true;
  async function load() {
    const r = await getChatAdmin();
    if (!alive) return;
    el.innerHTML = r.ok ? adminChatHtml(r.data) : adminChatHtml(null, r.status === 0 ? 'Sem conexão com o servidor agora.' : r.error);
  }
  const clique = async (e: Event) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
    if (!b) return;
    const r = b.dataset.acOk
      ? await resolverDenunciaChat(Number(b.dataset.acOk))
      : b.dataset.acBanir && b.dataset.acQuem
        ? await adminAct(b.dataset.acQuem, 'ban', { days: Number(b.dataset.acBanir) })
        : null;
    if (!r || !alive) return;
    if (!r.ok) {
      const fb = el.querySelector('[data-ac-fb]');
      if (fb) fb.textContent = r.error;
      return;
    }
    void load();
  };
  el.addEventListener('click', clique);
  el.innerHTML = adminChatHtml(null);
  void load();
  return () => {
    alive = false;
    el.removeEventListener('click', clique);
  };
}
