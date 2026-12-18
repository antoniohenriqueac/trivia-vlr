import { apagarRecusaTrivia, getTriviaAdmin, votarTrivia, zerarVotosTrivia, type TriviaAdmin, type TriviaAdminPrompt } from '../online/admin-trivia';
import { esc } from './html';

/**
 * #/admin/trivia — só o dono: cada pergunta da Trivia com as respostas à mostra. Cada clique numa resposta é um
 * voto de "a galera falaria esta"; com votos suficientes, a divisão deles vira a raridade estimada da pergunta
 * (no lugar da estimativa do catálogo). Ao lado, quantos jogadores deram cada resposta de verdade, e, em cada
 * pergunta, o que digitaram e o jogo recusou.
 */

const pct = (n: number) => `${n.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;

/** O que a galera digitou nesta pergunta e o jogo recusou, do mais frequente para o menos. */
function recusasHtml(p: TriviaAdminPrompt): string {
  const lista = p.rejected ?? [];
  if (!lista.length) return '';
  const total = p.rejectedTotal ?? 0;
  return `<details class="at-recusas"><summary>🚫 Digitaram e foi recusado: <b>${total}</b> ${total === 1 ? 'vez' : 'vezes'}</summary>
      <ul>${lista
        .map(
          (r) => `<li><b>${esc(r.text)}</b> <span class="muted">× ${r.n}${r.suggested ? ` · o jogo sugeriu "${esc(r.suggested)}"` : ''}</span>
            <button type="button" class="link-btn" data-at-recusa="${esc(r.key)}" title="Tirar da lista (já vi)">já vi</button></li>`,
        )
        .join('')}</ul>
      <p class="muted">Se alguma for uma resposta certa ou um jeito comum de escrever, me avise para entrar no catálogo.</p></details>`;
}

export function perguntaHtml(p: TriviaAdminPrompt, minVotes: number): string {
  const vale = p.votes >= minVotes;
  const maior = Math.max(1, ...p.answers.map((a) => a.votes));
  // A ordem é sempre a do catálogo: se as respostas trocassem de lugar a cada voto, o botão fugiria do clique.
  const ordem = p.answers;
  const estado = vale
    ? `<b class="at-vale">✓ Valendo</b> · ${p.votes} votos`
    : p.votes
      ? `${p.votes} de ${minVotes} votos · faltam ${minVotes - p.votes} para valer`
      : `Sem votos: vale a estimativa do catálogo`;
  return `<li class="at-pergunta${vale ? ' at-ok' : ''}" data-at-pergunta="${esc(p.id)}">
      <div class="at-topo"><h3>${esc(p.question)}</h3>
        <p class="muted">${estado}${p.plays ? ` · ${p.plays} ${p.plays === 1 ? 'jogador respondeu' : 'jogadores responderam'} de verdade` : ''}</p></div>
      <ul class="at-respostas">${ordem
        .map((a) => {
          const real = p.plays ? ` · real ${pct((100 * a.given) / p.plays)} (${a.given})` : '';
          return `<li class="at-resposta">
            <button type="button" class="at-votar" data-at-mais="${esc(a.id)}" title="Clique para votar: a galera falaria esta">
              <i class="at-barra" style="width:${Math.round((100 * a.votes) / maior)}%"></i>
              <span class="at-nome">${esc(a.name)}</span>
              <span class="at-num"><b>${a.votes}</b>${a.voted === null ? '' : ` · ${pct(a.voted)}`}</span>
            </button>
            <button type="button" class="at-menos" data-at-menos="${esc(a.id)}" aria-label="Tirar um voto de ${esc(a.name)}" title="Tirar um voto"${a.votes ? '' : ' disabled'}>−</button>
            <small class="muted">catálogo ${pct(a.estimated)}${real}</small>
          </li>`;
        })
        .join('')}</ul>
      ${recusasHtml(p)}
      ${p.votes ? '<p class="at-rodape"><button type="button" class="link-btn" data-at-zerar>Zerar os votos desta pergunta</button></p>' : ''}
    </li>`;
}

export function adminTriviaHtml(d: TriviaAdmin | null, erro = ''): string {
  if (erro) return `<p class="muted">${esc(erro)}</p>`;
  if (!d) return '<p class="muted">Carregando…</p>';
  const cats = d.categories
    .map((c) => `<button type="button" class="rk-tab" data-at-cat="${esc(c.id)}"${c.id === d.category ? ' aria-current="page"' : ''}>${esc(c.emoji)} ${esc(c.name)} <small>${c.voted}/${c.prompts}</small></button>`)
    .join('');
  const total = d.categories.reduce((s, c) => s + c.prompts, 0);
  const feitas = d.categories.reduce((s, c) => s + c.voted, 0);
  return `<section class="adm-papo at">
      <h2>🎯 Trivia: o que a galera falaria</h2>
      <p class="muted">Clique nas respostas que a galera mais falaria: cada clique é um voto (o <b>−</b> tira um). Com <b>${d.minVotes} votos</b> numa pergunta, a divisão deles passa a valer como a raridade dela, no lugar da estimativa do catálogo. Quem tem mais voto é mais comum e vale menos pontos. O que os jogadores respondem de verdade continua contando por cima.</p>
      <p class="muted"><b>${feitas}</b> de ${total} perguntas com votos valendo.</p>
      <nav class="at-cats" aria-label="Categorias">${cats}</nav>
      <p class="muted" data-at-fb role="status"></p>
      <ol class="at-lista">${d.prompts.map((p) => perguntaHtml(p, d.minVotes)).join('')}</ol>
    </section>`;
}

export function mountAdminTriviaPage(el: HTMLElement): () => void {
  let alive = true;
  let dados: TriviaAdmin | null = null;
  const avisar = (t: string) => {
    const fb = el.querySelector('[data-at-fb]');
    if (fb) fb.textContent = t;
  };
  async function carregar(cat = '') {
    const r = await getTriviaAdmin(cat);
    if (!alive) return;
    dados = r.ok ? r.data : null;
    el.innerHTML = r.ok ? adminTriviaHtml(r.data) : adminTriviaHtml(null, r.status === 0 ? 'Sem conexão com o servidor agora.' : r.error);
  }
  /** Troca só a pergunta que mudou (a página não pula) e atualiza a conta da categoria. */
  function trocar(p: TriviaAdminPrompt) {
    if (!dados) return;
    const antes = dados.prompts.find((x) => x.id === p.id);
    const cat = dados.categories.find((c) => c.id === dados!.category);
    if (antes && cat) cat.voted += Number(p.votes >= dados.minVotes) - Number(antes.votes >= dados.minVotes);
    dados.prompts = dados.prompts.map((x) => (x.id === p.id ? p : x));
    const li = el.querySelector<HTMLElement>(`[data-at-pergunta="${CSS.escape(p.id)}"]`);
    // A lista de recusados continua aberta se estava aberta.
    const aberta = !!li?.querySelector('.at-recusas[open]');
    if (li) li.outerHTML = perguntaHtml(p, dados.minVotes);
    if (aberta) el.querySelector(`[data-at-pergunta="${CSS.escape(p.id)}"] .at-recusas`)?.setAttribute('open', '');
    const aba = el.querySelector(`[data-at-cat="${CSS.escape(dados.category)}"] small`);
    if (aba && cat) aba.textContent = `${cat.voted}/${cat.prompts}`;
  }
  // Os cliques de uma pergunta vão um de cada vez, na ordem: clicar rápido não perde voto.
  let fila: Promise<unknown> = Promise.resolve();
  const clique = (e: Event) => {
    const alvo = e.target as HTMLElement;
    const cat = alvo.closest<HTMLElement>('[data-at-cat]');
    if (cat) return void carregar(cat.dataset.atCat);
    const li = alvo.closest<HTMLElement>('[data-at-pergunta]');
    const b = alvo.closest<HTMLButtonElement>('[data-at-mais], [data-at-menos], [data-at-zerar], [data-at-recusa]');
    if (!li || !b) return;
    const id = li.dataset.atPergunta!;
    const pedido = () => (b.dataset.atRecusa ? apagarRecusaTrivia(id, b.dataset.atRecusa) : b.dataset.atMais ? votarTrivia(id, b.dataset.atMais, 1) : b.dataset.atMenos ? votarTrivia(id, b.dataset.atMenos, -1) : zerarVotosTrivia(id));
    fila = fila.then(async () => {
      const r = await pedido();
      if (!alive) return;
      if (!r.ok) return avisar(r.status === 0 ? 'Sem conexão com o servidor agora.' : r.error);
      avisar('');
      trocar(r.data.prompt);
    });
  };
  el.addEventListener('click', clique);
  el.innerHTML = adminTriviaHtml(null);
  void carregar();
  return () => {
    alive = false;
    el.removeEventListener('click', clique);
  };
}
