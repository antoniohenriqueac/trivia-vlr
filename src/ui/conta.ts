import { formatPoints } from '../game/scoring';
import {
  ACCOUNT_EVENT,
  flushQueue,
  forgetAccount,
  getAccount,
  getLeaderboard,
  loginWithKey,
  onlineEnabled,
  type Period,
} from '../online/api';
import { emblemaHtml, getRankedMe, nomeLiga, rankedOpen } from '../online/ranked';
import { esc } from './html';
import { nickForm, renameForm, wireNickForm, wireRenameForm } from './ranking';

/**
 * "Minha conta" (#/conta), aberta ao clicar no apelido no topo.
 *
 * A conta do ranking não tem e-mail nem senha: é uma CHAVE DE ACESSO secreta (o token que o
 * servidor gerou; ele só guarda o hash) salva neste navegador. Esta página deixa isso claro e dá
 * as ferramentas para não perder a conta: ver as posições, trocar o apelido (o jogador continua o
 * mesmo), copiar a chave e entrar com ela em outro aparelho/navegador, e sair deste aparelho.
 */

const PERIODOS: { period: Period; slug: string; label: string }[] = [
  { period: 'day', slug: 'hoje', label: 'Hoje' },
  { period: 'week', slug: 'semana', label: 'Semana' },
  { period: 'all', slug: 'sempre', label: 'Desde o início' },
];

/** Link do ranking que já rola até a sua linha. */
export const hrefMinhaPosicao = (slug: string) => `#/ranking/geral/${slug}?eu`;

function entrarComChaveHtml(): string {
  return `<form class="guess rk-form" data-conta-login autocomplete="off">
      <label class="sr-only" for="conta-chave">Chave de acesso</label>
      <input id="conta-chave" type="password" placeholder="Cole a sua chave de acesso" autocomplete="off" autocapitalize="off"
        spellcheck="false" required />
      <button class="btn" type="submit">Entrar</button>
    </form>
    <p class="fine" role="status" data-conta-login-msg>A chave fica em “Minha conta”, no aparelho em que você já joga.</p>`;
}

export function mountConta(main: HTMLElement): () => void {
  let alive = true;

  const semApi = () => {
    main.innerHTML = `<section class="card prose"><p class="eyebrow">Conta</p><h1>👤 Minha conta</h1>
      <p class="lead">O ranking global não está ativo nesta versão do site, então não há conta: os jogos funcionam e a
      pontuação fica salva só neste navegador.</p><a class="btn" href="#/">Voltar aos jogos</a></section>`;
  };

  const wireLogin = (onDone: () => void) => {
    const form = main.querySelector<HTMLFormElement>('[data-conta-login]');
    if (!form) return;
    const msg = main.querySelector<HTMLElement>('[data-conta-login-msg]')!;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = form.querySelector('input')!;
      const atual = getAccount();
      if (atual && !confirm(`Trocar a conta deste aparelho de “${atual.nickname}” para a da chave colada? Copie antes a chave de “${atual.nickname}” se ainda quiser usá-la.`)) return;
      const btn = form.querySelector('button')!;
      btn.disabled = true;
      msg.textContent = 'Conferindo a chave…';
      const r = await loginWithKey(input.value);
      btn.disabled = false;
      if (!r.ok) {
        msg.textContent = r.error.charAt(0).toUpperCase() + r.error.slice(1) + '.';
        return;
      }
      await flushQueue();
      onDone();
    });
  };

  function semConta() {
    main.innerHTML = `<section class="card">
      <p class="eyebrow">Conta</p>
      <h1>👤 Minha conta</h1>
      <p class="lead">Você ainda não tem apelido neste navegador.</p>
      <div class="conta-bloco">
        <h2>Criar um apelido</h2>
        <p class="muted">Suas diárias passam a entrar no ranking global. Sem cadastro nem e-mail.</p>
        ${nickForm('conta-nick', 'Criar apelido')}
      </div>
      <div class="conta-bloco">
        <h2>Já jogo em outro aparelho</h2>
        <p class="muted">Use a <b>chave de acesso</b> da sua conta para continuar com o mesmo apelido, os mesmos pontos e o mesmo
          histórico aqui. Não crie um apelido novo — senão vira outra conta.</p>
        ${entrarComChaveHtml()}
      </div>
    </section>`;
    wireNickForm(main, render);
    wireLogin(render);
  }

  function comConta() {
    const acc = getAccount()!;
    main.innerHTML = `<section class="card conta">
      <p class="eyebrow">Conta</p>
      <div class="conta-topo">
        <h1>👤 <span data-rk-me-nick>${esc(acc.nickname)}</span></h1>
        <div class="rk-me conta-nick">
          <p class="fine"><button class="btn small" type="button" data-rk-rename aria-expanded="false" aria-controls="rk-rename">Trocar apelido</button></p>
          <div id="rk-rename" hidden>${renameForm(acc.nickname)}</div>
        </div>
      </div>

      <div class="conta-bloco" data-conta-ranked hidden></div>

      <div class="conta-bloco">
        <h2>Suas posições no ranking geral</h2>
        <ul class="conta-pos" data-conta-pos>${PERIODOS.map(
          (p) => `<li><span class="conta-pos-per">${p.label}</span><span class="muted" data-pos="${p.period}">…</span>
            <a href="${hrefMinhaPosicao(p.slug)}">ver no ranking →</a></li>`,
        ).join('')}</ul>
      </div>

      <div class="conta-bloco">
        <h2>🔑 Chave de acesso</h2>
        <p class="muted">Sua conta <b>não tem e-mail nem senha</b>: ela é esta chave, guardada só neste navegador. Se você limpar os
          dados do navegador, usar aba anônima ou trocar de aparelho sem a chave, a conta se perde. <b>Guarde a chave</b> (num
          bloco de notas ou gerenciador de senhas) e use-a para entrar em outro aparelho.</p>
        <p class="muted">Não compartilhe: quem tem a chave joga como você.</p>
        <div class="conta-chave">
          <input type="password" readonly value="${esc(acc.token)}" aria-label="Sua chave de acesso" data-chave />
          <button class="btn small" type="button" data-mostrar>Mostrar</button>
          <button class="btn small primary" type="button" data-copiar>Copiar chave</button>
        </div>
        <p class="fine" role="status" data-chave-msg></p>
      </div>

      <div class="conta-bloco">
        <h2>Entrar em outro aparelho</h2>
        <ol class="conta-passos">
          <li>Copie a chave acima.</li>
          <li>No outro aparelho, abra <b>triviavlr.com.br/#/conta</b>.</li>
          <li>Em “Já jogo em outro aparelho”, cole a chave e toque em <b>Entrar</b>.</li>
        </ol>
        <details class="conta-outra">
          <summary>Tenho a chave de outra conta e quero usar ela aqui</summary>
          ${entrarComChaveHtml()}
        </details>
      </div>

      <div class="conta-bloco">
        <h2>Sair deste aparelho</h2>
        <p class="muted">A conta continua existindo no ranking; só deixa de estar salva neste navegador. Para voltar, você vai
          precisar da chave.</p>
        <button class="btn small" type="button" data-sair>Sair deste aparelho</button>
      </div>
    </section>`;

    wireRenameForm(main, () => {
      const n = getAccount()?.nickname ?? '';
      main.querySelectorAll('[data-rk-me-nick]').forEach((el) => (el.textContent = n));
      const t = main.querySelector<HTMLButtonElement>('[data-rk-rename]');
      if (t) t.textContent = 'Trocar apelido';
      main.querySelector<HTMLElement>('#rk-rename')!.hidden = true;
    });
    wireLogin(render);

    const chave = main.querySelector<HTMLInputElement>('[data-chave]')!;
    const msg = main.querySelector<HTMLElement>('[data-chave-msg]')!;
    main.querySelector('[data-mostrar]')!.addEventListener('click', (e) => {
      const b = e.currentTarget as HTMLButtonElement;
      const mostrar = chave.type === 'password';
      chave.type = mostrar ? 'text' : 'password';
      b.textContent = mostrar ? 'Esconder' : 'Mostrar';
    });
    main.querySelector('[data-copiar]')!.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(acc.token);
        msg.textContent = 'Chave copiada ✓ Guarde num lugar seguro.';
      } catch {
        chave.type = 'text';
        chave.select();
        msg.textContent = 'Não deu para copiar automaticamente: a chave está selecionada, copie com Ctrl+C / Copiar.';
      }
    });
    main.querySelector('[data-sair]')!.addEventListener('click', () => {
      if (!confirm(`Sair de “${acc.nickname}” neste aparelho? Sem a chave de acesso não dá para voltar a esta conta.`)) return;
      forgetAccount();
      render();
    });

    void carregarPosicoes();
    void carregarRanked();
  }

  /** Elo do ranked (só com o ranked aberto neste servidor). */
  async function carregarRanked() {
    if (!(await rankedOpen())) return;
    const r = await getRankedMe();
    const el = main.querySelector<HTMLElement>('[data-conta-ranked]');
    if (!alive || !el || !r.ok) return;
    const m = r.data;
    const linha = !m.discord.linked
      ? '<p class="muted">Vincule o seu Discord para jogar o ranked e ganhar o seu elo.</p>'
      : !m.placement.done
        ? `<p class="muted">Partidas de colocação: <b>${m.placement.played} de ${m.placement.total}</b>.</p>`
        : `<p class="muted"><b>${m.record.wins} V · ${m.record.losses} D</b> no ranked${m.entry ? ` · ${formatPoints(m.entry.points)} pts nesta semana` : ''}.</p>`;
    el.innerHTML = `<h2>🏅 Ranked</h2>
      <a class="conta-elo" href="#/ranked">${emblemaHtml(m.placement.done ? m.league : null, 'conta-emblema')}
        <span><b class="conta-elo-nome">${esc(m.placement.done ? nomeLiga(m.league) : 'Sem elo ainda')}</b>${linha}</span></a>`;
    el.hidden = false;
  }

  async function carregarPosicoes() {
    await flushQueue();
    const rs = await Promise.all(PERIODOS.map((p) => getLeaderboard('all', p.period)));
    if (!alive) return;
    rs.forEach((r, i) => {
      const el = main.querySelector<HTMLElement>(`[data-pos="${PERIODOS[i].period}"]`);
      if (!el) return;
      if (!r.ok) el.textContent = 'ranking fora do ar agora';
      else if (r.data.me) {
        el.className = '';
        el.innerHTML = `<b>#${r.data.me.rank}</b> de ${formatPoints(r.data.totalPlayers)} · ${formatPoints(r.data.me.score)} pts`;
      } else el.textContent = 'ainda sem pontos neste período';
    });
  }

  function render() {
    if (!alive) return;
    if (!onlineEnabled()) return semApi();
    if (getAccount()) comConta();
    else semConta();
    window.scrollTo(0, 0);
  }

  // Outra aba entrou/saiu da conta.
  const onAccount = () => render();
  window.addEventListener(ACCOUNT_EVENT, onAccount);
  render();
  return () => {
    alive = false;
    window.removeEventListener(ACCOUNT_EVENT, onAccount);
  };
}
