import { api, getAccount, onlineEnabled } from '../online/api';
import { marcarCopiado, urlDoConvite } from '../online/convite';
import { avatarHtml, carregarPessoas, fotoGuardada, hrefPerfil } from '../online/ranked';
import { bonecoDe } from '../game/avatar';
import { DIAS_INDICADO, NOME_RARIDADE, SKINS_INDICACAO } from '../game/skins';
import { esc } from './html';

/**
 * #/indique — Indique um amigo: o link de convite da conta, as skins que se ganha (1, 5 e 20 amigos)
 * e a lista de quem já entrou pelo link. A indicação vale quando o amigo joga 3 dias de diário.
 */

export interface Indicacoes {
  code: string;
  valid: number;
  needDays: number;
  list: { nickname: string; avatar: string | null; at: number; days: number; valid: boolean }[];
}
export const getIndicacoes = () => api<Indicacoes>('/api/me/referrals');

/** As três recompensas, com o que falta. `boneco(i)`: o desenho do avatar com a skin (vazio enquanto o desenho baixa). */
export function recompensasHtml(valid: number, boneco: (i: number) => string): string {
  return `<ol class="ind-premios">${SKINS_INDICACAO.map((x, i) => {
    const n = x.item.meta!.n;
    const ok = valid >= n;
    return `<li class="ind-premio ind-${x.item.raridade}${ok ? ' ind-ok' : ''}">
        <span class="ind-boneco">${boneco(i)}</span>
        <b>${esc(x.item.nome)}</b><small>${NOME_RARIDADE[x.item.raridade!]}</small>
        <span class="ind-meta">${n} amigo${n === 1 ? '' : 's'}</span>
        <span class="ind-barra" aria-hidden="true"><i style="width:${Math.round((Math.min(valid, n) / n) * 100)}%"></i></span>
        <span class="ind-quanto">${ok ? '✓ Liberada' : `${Math.min(valid, n)} de ${n}`}</span>
      </li>`;
  }).join('')}</ol>`;
}

export function indicadosHtml(d: Indicacoes): string {
  if (!d.list.length) return '<p class="muted">Ninguém entrou pelo seu link ainda. Mande para a galera!</p>';
  return `<ul class="ind-lista">${d.list
    .map(
      (x) => `<li><a class="ind-quem" href="${hrefPerfil(x.nickname)}">${avatarHtml(x.avatar, x.nickname)}<b>${esc(x.nickname)}</b></a>
        <span class="${x.valid ? 'ind-valeu' : 'muted'}">${x.valid ? '✓ valeu' : `jogou ${x.days} de ${d.needDays} dias`}</span></li>`,
    )
    .join('')}</ul>`;
}

export function mountIndique(main: HTMLElement): () => void {
  let alive = true;
  const casca = (corpo: string) => `<section class="card ind"><p class="eyebrow">Indique um amigo</p><h1>🎁 Chame a galera e ganhe skins</h1>${corpo}</section>`;
  const acc = onlineEnabled() ? getAccount() : null;
  if (!acc) {
    main.innerHTML = casca(`<p class="lead">Com uma conta você ganha um link só seu. Cada amigo que entrar por ele e jogar ${DIAS_INDICADO} dias conta para skins exclusivas do avatar.</p>
      <p class="hero-actions"><button type="button" class="btn primary" data-ind-entrar>Entrar para pegar o meu link</button></p>`);
    main.querySelector('[data-ind-entrar]')?.addEventListener('click', () => document.querySelector<HTMLButtonElement>('.me-entrar')?.click());
    return () => {};
  }
  main.innerHTML = casca('<p class="muted">Carregando…</p>');
  let desenho: typeof import('./avatar-pessoa') | null = null;
  // O avatar pixel dele (ou o sorteado pelo apelido), com cada borda de indicação.
  const eu = bonecoDe(fotoGuardada(), acc.nickname);

  function draw(d: Indicacoes) {
    const url = urlDoConvite(d.code);
    const boneco = (i: number) => (desenho ? desenho.pixelComBordaHtml({ ...eu, borda: SKINS_INDICACAO[i].i }, 'ind-av') : '');
    main.innerHTML = casca(`<p class="lead">Mande o seu link. Quando o amigo criar a conta por ele e jogar <b>${d.needDays} dias</b> de jogos diários, a indicação vale, e vocês já ficam amigos no site.</p>
      <div class="ind-link"><input type="text" readonly value="${esc(url)}" aria-label="Seu link de convite" data-ind-url />
        <button type="button" class="btn primary" data-ind-copiar>Copiar link</button>
        ${typeof navigator !== 'undefined' && 'share' in navigator ? '<button type="button" class="btn" data-ind-mandar>Compartilhar</button>' : ''}</div>
      <h2>Borda Anfitrião <small>${d.valid} indicaç${d.valid === 1 ? 'ão valendo' : 'ões valendo'}</small></h2>
      ${recompensasHtml(d.valid, boneco)}
      <h2>Quem entrou pelo seu link</h2>
      ${indicadosHtml(d)}
      <p class="muted ind-regra">Só conta quem cria a conta agora (contas antigas viram amigas, mas não valem como indicação). A borda liberada aparece no botão 🖼️ Borda, na sua conta.</p>`);
    const campo = main.querySelector<HTMLInputElement>('[data-ind-url]')!;
    campo.addEventListener('focus', () => campo.select());
    main.querySelector<HTMLButtonElement>('[data-ind-copiar]')!.addEventListener('click', async (e) => {
      const b = e.currentTarget as HTMLButtonElement;
      try {
        await navigator.clipboard.writeText(url);
        marcarCopiado(b);
      } catch {
        campo.focus();
      }
    });
    main.querySelector<HTMLButtonElement>('[data-ind-mandar]')?.addEventListener('click', () => {
      void navigator.share({ title: 'Trivia VLR', text: 'Bora jogar Trivia VLR comigo?', url }).catch(() => {});
    });
  }

  void Promise.all([getIndicacoes(), import('./avatar-pessoa').catch(() => null), carregarPessoas().catch(() => {})]).then(([r, m]) => {
    if (!alive) return;
    desenho = m;
    if (!r.ok) return void (main.innerHTML = casca(`<p class="bad">${r.status === 0 ? 'Sem conexão com o servidor agora.' : esc(r.error)}</p>`));
    draw(r.data);
  });
  return () => {
    alive = false;
  };
}
