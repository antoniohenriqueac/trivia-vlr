import { lerAvatar, lerPessoa, lerSkin, pixelDoNick } from '../game/avatar';
import { ROTULO_SOM, definirSom, ligarSomDoAviso, modoSom, somDoAviso, tocar, type ModoSom } from './som';
import { lerPixel } from '../game/avatar-pixel';
import { avisarSkins } from './skin-nova';
import { formatPoints } from '../game/scoring';
import {
  ACCOUNT_EVENT,
  createAccount,
  flushQueue,
  forgetAccount,
  getAccount,
  getLeaderboard,
  loginWithKey,
  onlineEnabled,
  type Period,
} from '../online/api';
import {
  PASSWORD_MIN,
  PROVIDER_NAME,
  codigoDaVolta,
  guardarVolta,
  pegarVolta,
  getLoginInfo,
  unlinkProvider,
  setAvatarCustom,
  setAvatarHidden,
  setAvatarSource,
  removeUploadedAvatar,
  uploadAvatar,
  getMinhasSkins,
  getProviders,
  loginWithPassword,
  mensagemOAuth,
  oauthLogin,
  oauthPending,
  oauthSignup,
  registerWithPassword,
  saveEmail,
  savePassword,
  startOAuth,
  type LoginInfo,
  type OAuthPendente,
  type Provider,
} from '../online/auth';
import { escolherERecortar } from './foto-recorte';
import { avatarHtml, emblemaHtml, fotoGuardada, getRankedMe, guardarFoto, nomeLiga, rankedOpen } from '../online/ranked';
import { esc } from './html';
import { renameForm, wireRenameForm } from './ranking';
import { confirmar } from './confirmar';
import { abrirTrocaBorda } from './trocar-borda';
import { isOwner } from './numeros';

/**
 * "Minha conta" (#/conta), aberta ao clicar no apelido no topo.
 *
 * A conta do ranking é o apelido + uma CHAVE DE ACESSO secreta (o token que o servidor gerou; ele
 * só guarda o hash) salva neste navegador. Para não depender só da chave, a conta pode ter também
 * senha (o usuário é o apelido; e-mail opcional), Google e Discord: cada um entra na conta em qualquer
 * aparelho. Esta página cria a conta, entra nela, gerencia essas formas de entrar, mostra as posições,
 * troca o apelido, mostra a chave e sai deste aparelho.
 *
 *   #/conta                            a página
 *   #/conta/<google|discord>/<volta>   volta do login externo (ok, cancelado, entrar-<código>, novo-<código>…)
 */

const NICK_MAX = 20;

const PERIODOS: { period: Period; slug: string; label: string }[] = [
  { period: 'day', slug: 'hoje', label: 'Hoje' },
  { period: 'week', slug: 'semana', label: 'Semana' },
  { period: 'all', slug: 'sempre', label: 'Desde o início' },
];

/** Link do ranking que já rola até a sua linha. */
export const hrefMinhaPosicao = (slug: string) => `#/ranking/geral/${slug}?eu`;

const PROVIDERS: Provider[] = ['google', 'discord'];
const ICONE: Record<Provider, string> = { google: 'G', discord: '💬' };
const erroFrase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1) + (/[.!?]$/.test(s) ? '' : '.');

function entrarComChaveHtml(): string {
  return `<form class="guess rk-form" data-conta-login autocomplete="off">
      <label class="sr-only" for="conta-chave">Chave de acesso</label>
      <input id="conta-chave" type="password" placeholder="Cole a sua chave de acesso" autocomplete="off" autocapitalize="off"
        spellcheck="false" required />
      <button class="btn" type="submit">Entrar</button>
    </form>
    <p class="fine" role="status" data-conta-login-msg>A chave fica em “Minha conta”, no aparelho em que você já joga.</p>`;
}

/** Usuário (apelido ou e-mail) + senha. `juntar` mostra a opção de levar o histórico da conta deste aparelho. */
function senhaLoginHtml(juntar: string | null): string {
  return `<form class="conta-form" data-senha-login>
      <label>Usuário ou e-mail
        <input name="login" type="text" autocomplete="username" autocapitalize="off" spellcheck="false" required /></label>
      <label>Senha
        <input name="password" type="password" autocomplete="current-password" required /></label>
      ${
        juntar
          ? `<label class="conta-check"><input name="merge" type="checkbox" /><span>Levar o histórico de <b>${esc(juntar)}</b> para a conta em que vou entrar
              (não dá para desfazer; o apelido ${esc(juntar)} deixa de existir)</span></label>`
          : ''
      }
      <button class="btn primary" type="submit">Entrar</button>
      <p class="feedback" role="status" data-senha-login-msg></p>
    </form>`;
}

function provedoresHtml(on: Record<Provider, boolean>, rotulo: (p: Provider) => string): string {
  const ps = PROVIDERS.filter((p) => on[p]);
  if (!ps.length) return '';
  return `<div class="conta-provs">${ps
    .map((p) => `<button class="btn conta-prov conta-prov-${p}" type="button" data-oauth="${p}"><span aria-hidden="true">${ICONE[p]}</span> ${esc(rotulo(p))}</button>`)
    .join('')}</div>
    <p class="feedback" role="status" data-oauth-msg></p>`;
}

const OLHO = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
const OLHO_FECHADO =
  '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.6 5.1A10.4 10.4 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-2.9 3.9M6.6 6.6C3.7 8.4 2 12 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/><path d="m2 2 20 20"/></svg>';

/** Põe o "olho" (mostrar/esconder o que está digitado) em cada campo de senha dos formulários da conta. */
function olhos(root: HTMLElement) {
  root.querySelectorAll<HTMLInputElement>('.conta-form input[type="password"]').forEach((input) => {
    if (input.parentElement?.classList.contains('conta-senha')) return;
    const box = document.createElement('span');
    box.className = 'conta-senha';
    input.replaceWith(box);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'conta-olho';
    const set = (mostrar: boolean) => {
      input.type = mostrar ? 'text' : 'password';
      btn.innerHTML = mostrar ? OLHO_FECHADO : OLHO;
      btn.setAttribute('aria-label', mostrar ? 'Esconder a senha' : 'Mostrar a senha');
      btn.setAttribute('aria-pressed', String(mostrar));
      btn.title = mostrar ? 'Esconder a senha' : 'Mostrar a senha';
    };
    set(false);
    btn.addEventListener('click', () => {
      set(input.type === 'password');
      input.focus();
    });
    // Ao enviar, volta a esconder (o navegador não guarda a senha visível no histórico do campo).
    input.form?.addEventListener('submit', () => set(false));
    box.append(input, btn);
  });
}

/** As abas da página da conta (`#/conta/<aba>`). */
export const ABAS_CONTA = ['perfil', 'login', 'sons', 'trocar', 'admin'] as const;
export const isAbaConta = (s: string | undefined): s is (typeof ABAS_CONTA)[number] => (ABAS_CONTA as readonly string[]).includes(s ?? '');

export function mountConta(main: HTMLElement, provider?: Provider, motivo?: string, abaInicial?: (typeof ABAS_CONTA)[number]): () => void {
  let alive = true;
  let aviso: { ok: boolean; text: string } | null = null;
  /** Volta do Google/Discord com código: entrar numa conta que já existe, ou criar uma. */
  let volta = provider ? codigoDaVolta(motivo) : null;
  if (provider && motivo && !volta) aviso = mensagemOAuth(provider, motivo);
  // A volta não fica no endereço (recarregar não repete).
  if (provider) history.replaceState(null, '', '#/conta');

  type Aba = (typeof ABAS_CONTA)[number];
  let aba: Aba = abaInicial && abaInicial !== 'admin' ? abaInicial : 'perfil';
  const abas = () =>
    [
      { id: 'perfil', ico: '👤', label: 'Perfil' },
      { id: 'login', ico: '🔐', label: 'Login', title: 'Formas de entrar, senha, e-mail e chave de acesso' },
      { id: 'sons', ico: '🔊', label: 'Sons', title: 'Som do jogo e dos avisos de amigos' },
      { id: 'trocar', ico: '🔁', label: 'Trocar conta', title: 'Entrar em outra conta ou sair deste aparelho' },
      ...(isOwner() ? [{ id: 'admin', ico: '🛠️', label: 'Admin' }] : []),
    ] as { id: Aba; ico: string; label: string; title?: string }[];
  /** Mostra só o painel da aba escolhida (os outros continuam montados, só escondidos). */
  const mostrarAba = (a: Aba) => {
    main.querySelectorAll<HTMLElement>('[data-painel]').forEach((el) => (el.hidden = el.dataset.painel !== a));
    main.querySelectorAll<HTMLElement>('[data-conta-aba]').forEach((b) => {
      const on = b.dataset.contaAba === a;
      b.setAttribute('aria-selected', String(on));
      b.toggleAttribute('aria-current', on);
    });
  };

  /** Quem veio logar a partir de outra tela (caixa de Entrar) volta para ela; false se não veio de lugar nenhum. */
  const voltarParaOndeEstava = (): boolean => {
    const h = pegarVolta();
    if (!h) return false;
    location.hash = h;
    return true;
  };

  const avisoHtml = () => (aviso ? `<p class="rk-aviso ${aviso.ok ? 'rk-aviso-ok' : 'rk-aviso-erro'}" role="status">${esc(aviso.text)}</p>` : '');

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
      if (atual && !(await confirmar(`Trocar a conta deste aparelho de “${atual.nickname}” para a da chave colada? Copie antes a chave de “${atual.nickname}” se ainda quiser usá-la.`, { ok: 'Trocar de conta' }))) return;
      const btn = form.querySelector('button')!;
      btn.disabled = true;
      msg.textContent = 'Conferindo a chave…';
      const r = await loginWithKey(input.value);
      btn.disabled = false;
      if (!r.ok) {
        msg.textContent = erroFrase(r.error);
        return;
      }
      await flushQueue();
      onDone();
    });
  };

  const wireSenhaLogin = () => {
    const form = main.querySelector<HTMLFormElement>('[data-senha-login]');
    if (!form) return;
    const msg = form.querySelector<HTMLElement>('[data-senha-login-msg]')!;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = new FormData(form);
      const merge = f.get('merge') === 'on';
      const atual = getAccount();
      if (atual && !merge && !(await confirmar(`Entrar em outra conta neste aparelho? “${atual.nickname}” sai daqui (para voltar a ela, você vai precisar da senha, do Google/Discord ou da chave).`, { ok: 'Entrar na outra conta' }))) return;
      const btn = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
      btn.disabled = true;
      msg.textContent = 'Entrando…';
      const r = await loginWithPassword(String(f.get('login') ?? ''), String(f.get('password') ?? ''), merge);
      if (!alive) return;
      btn.disabled = false;
      if (!r.ok) {
        msg.innerHTML = `<span class="bad">${esc(r.error)}</span>`;
        return;
      }
      aviso = { ok: true, text: r.merged ? `Pronto: você entrou como ${r.account.nickname} e o histórico foi juntado.` : `Pronto: você entrou como ${r.account.nickname}.` };
      await flushQueue();
      render();
    });
  };

  /** Botões do Google/Discord: o login abre nesta aba e volta para #/conta/<provedor>/<motivo>. */
  const wireOAuth = () => {
    main.querySelectorAll<HTMLButtonElement>('[data-oauth]').forEach((b) =>
      b.addEventListener('click', async () => {
        const p = b.dataset.oauth as Provider;
        const msg = b.closest('.conta-bloco, [data-conta-foto]')?.querySelector<HTMLElement>('[data-oauth-msg]');
        b.disabled = true;
        if (msg) msg.textContent = `Abrindo o ${PROVIDER_NAME[p]}…`;
        guardarVolta(''); // login começado aqui fica aqui
        const r = await startOAuth(p, 'conta', b.dataset.foto === '1');
        if (!alive) return;
        if (!r.ok) {
          b.disabled = false;
          if (msg) msg.innerHTML = `<span class="bad">${esc(r.status === 0 ? 'Sem conexão com o servidor agora.' : erroFrase(r.error))}</span>`;
          return;
        }
        location.href = r.data.url;
      }),
    );
  };

  // ---------------------------------------------------------------- sem conta neste aparelho

  async function semConta() {
    main.innerHTML = `<section class="card conta">
      <p class="eyebrow">Conta</p>
      <h1>👤 Minha conta</h1>
      ${avisoHtml()}
      <p class="lead">Você ainda não está numa conta neste navegador.</p>
      <div class="conta-bloco">
        <h2>Já tenho conta</h2>
        <p class="muted">Entre para continuar com o mesmo apelido, os mesmos pontos e o mesmo histórico aqui.</p>
        <div data-conta-provs></div>
        ${senhaLoginHtml(null)}
        <details class="conta-outra">
          <summary>Tenho só a chave de acesso</summary>
          ${entrarComChaveHtml()}
        </details>
      </div>
      <div class="conta-bloco">
        <h2>Criar conta</h2>
        <p class="muted">Suas diárias passam a entrar no ranking global. Com uma <b>senha</b> (ou com o Google ou o Discord, acima),
          você entra na conta em qualquer aparelho. Sem senha, a conta fica só neste navegador.</p>
        <form class="conta-form" data-criar>
          <label>Apelido <small>(3 a ${NICK_MAX} caracteres; é o seu usuário)</small>
            <input name="nickname" type="text" minlength="3" maxlength="${NICK_MAX}" autocomplete="username" autocapitalize="off" spellcheck="false" required /></label>
          <label>Senha <small>(opcional, mínimo ${PASSWORD_MIN} caracteres)</small>
            <input name="password" type="password" minlength="${PASSWORD_MIN}" maxlength="128" autocomplete="new-password" /></label>
          <label>E-mail <small>(opcional, também serve para entrar)</small>
            <input name="email" type="email" maxlength="254" autocomplete="email" autocapitalize="off" spellcheck="false" /></label>
          <button class="btn primary" type="submit">Criar conta</button>
          <p class="feedback" role="status" data-criar-msg></p>
        </form>
      </div>
    </section>`;
    wireLogin(render);
    wireSenhaLogin();
    olhos(main);

    const form = main.querySelector<HTMLFormElement>('[data-criar]')!;
    const msg = form.querySelector<HTMLElement>('[data-criar-msg]')!;
    const email = form.querySelector<HTMLInputElement>('input[name="email"]')!;
    const senha = form.querySelector<HTMLInputElement>('input[name="password"]')!;
    // Sem senha, o e-mail não serve para nada: só aceita com senha.
    const syncEmail = () => {
      email.disabled = senha.value === '';
      if (email.disabled) email.value = '';
    };
    senha.addEventListener('input', syncEmail);
    syncEmail();
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = new FormData(form);
      const nick = String(f.get('nickname') ?? '');
      const pw = String(f.get('password') ?? '');
      const btn = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
      btn.disabled = true;
      msg.textContent = 'Criando…';
      const r = pw ? await registerWithPassword(nick, pw, String(f.get('email') ?? '')) : await createAccount(nick);
      if (!alive) return;
      btn.disabled = false;
      if (!r.ok) {
        msg.innerHTML = `<span class="bad">${esc(erroFrase(r.error))}</span>`;
        return;
      }
      aviso = {
        ok: true,
        text:
          'changed' in r && r.changed
            ? `Conta criada! Esse apelido já existia, então você ficou como “${r.account.nickname}”.`
            : pw
              ? `Conta criada! Para entrar em outro aparelho, use “${r.account.nickname}” e a sua senha.`
              : 'Conta criada! Ela fica salva só neste navegador: defina uma senha abaixo para não perdê-la.',
      };
      await flushQueue();
      render();
    });

    const on = await getProviders();
    const box = main.querySelector<HTMLElement>('[data-conta-provs]');
    if (!alive || !box) return;
    box.innerHTML = provedoresHtml(on, (p) => `Continuar com ${PROVIDER_NAME[p]}`);
    wireOAuth();
  }

  // ---------------------------------------------------------------- volta do Google/Discord com código

  async function drawVolta(p: Provider, v: { tipo: 'entrar' | 'novo'; code: string }) {
    const casca = (corpo: string) => `<section class="card conta"><p class="eyebrow">Conta · ${PROVIDER_NAME[p]}</p>${corpo}</section>`;
    main.innerHTML = casca('<h1>👤 Minha conta</h1><p class="muted">Conferindo o login…</p>');
    const r = await oauthPending(p, v.code);
    if (!alive) return;
    if (!r.ok) {
      volta = null;
      aviso = mensagemOAuth(p, r.status === 0 ? 'erro' : 'expirou');
      return render();
    }
    const pend = r.data;
    const sair = () => {
      volta = null;
      render();
    };
    if (pend.isNew) return drawNovo(p, v.code, pend, casca, sair);
    // Já tem conta e este aparelho está sem conta: é só entrar.
    if (!pend.current) return entrarPorCodigo(p, v.code, false, pend, casca);
    drawEntrar(p, v.code, pend, casca, sair);
  }

  async function entrarPorCodigo(p: Provider, code: string, merge: boolean, pend: OAuthPendente, casca: (c: string) => string) {
    main.innerHTML = casca(`<h1>👤 Entrando como ${esc(pend.nickname ?? '')}…</h1>`);
    const r = await oauthLogin(p, code, merge);
    if (!alive) return;
    volta = null;
    aviso = r.ok
      ? { ok: true, text: r.merged ? `Pronto: você entrou como ${r.account.nickname} e o histórico foi juntado.` : `Pronto: você entrou como ${r.account.nickname}.` }
      : { ok: false, text: r.error };
    if (r.ok) await flushQueue();
    if (r.ok && voltarParaOndeEstava()) return;
    render();
  }

  /** Esse login já é de outra conta, e este aparelho está numa conta: entrar, juntando ou não. */
  function drawEntrar(p: Provider, code: string, pend: OAuthPendente, casca: (c: string) => string, sair: () => void) {
    const tem = pend.history > 0;
    const nome = PROVIDER_NAME[p];
    main.innerHTML = casca(`<h1>👤 Esse ${nome} já tem conta</h1>
      <p class="lead">${pend.name ? `O ${nome} <b>${esc(pend.name)}</b>` : `O seu ${nome}`} está vinculado à conta <b>${esc(pend.nickname ?? '')}</b>.
        Neste aparelho você está como <b>${esc(pend.current ?? '')}</b>${tem ? `, com ${pend.history} resultado${pend.history === 1 ? '' : 's'} no ranking` : ''}.</p>
      <div class="actions">
        ${tem ? `<button class="btn primary" data-entrar="juntar">Entrar e juntar o histórico</button>` : ''}
        <button class="btn ${tem ? '' : 'primary'}" data-entrar="so">${tem ? 'Só entrar' : `Entrar como ${esc(pend.nickname ?? '')}`}</button>
        <button class="btn" data-entrar="nao">Agora não</button>
      </div>
      ${
        tem
          ? `<p class="fine"><b>Juntar</b>: as diárias e os 1x1 de <b>${esc(pend.current ?? '')}</b> passam para <b>${esc(pend.nickname ?? '')}</b> e o apelido
              ${esc(pend.current ?? '')} deixa de existir (não dá para desfazer). Onde as duas contas jogaram a mesma diária, vale a de ${esc(pend.nickname ?? '')}.
              <b>Só entrar</b>: ${esc(pend.current ?? '')} fica como está, mas sai deste aparelho. Se este aparelho ou essa conta não são seus, não junte.</p>`
          : ''
      }`);
    main.querySelectorAll<HTMLButtonElement>('[data-entrar]').forEach((b) =>
      b.addEventListener('click', async () => {
        const modo = b.dataset.entrar;
        if (modo === 'nao') return sair();
        if (modo === 'juntar' && !(await confirmar(`Juntar o histórico de “${pend.current}” em “${pend.nickname}”? Não dá para desfazer.`, { ok: 'Juntar', perigo: true }))) return;
        void entrarPorCodigo(p, code, modo === 'juntar', pend, casca);
      }),
    );
  }

  /** Login novo num aparelho sem conta: escolher o apelido e criar. */
  function drawNovo(p: Provider, code: string, pend: OAuthPendente, casca: (c: string) => string, sair: () => void) {
    const nome = PROVIDER_NAME[p];
    main.innerHTML = casca(`<h1>👤 Criar conta com ${nome}</h1>
      <p class="lead">${pend.name ? `O ${nome} <b>${esc(pend.name)}</b> ainda` : `Esse ${nome} ainda`} não tem conta no Trivia VLR. Escolha o seu apelido no ranking:</p>
      <form class="conta-form" data-novo>
        <label>Apelido <small>(3 a ${NICK_MAX} caracteres)</small>
          <input name="nickname" type="text" minlength="3" maxlength="${NICK_MAX}" autocomplete="off" autocapitalize="off" spellcheck="false" required /></label>
        <div class="actions"><button class="btn primary" type="submit">Criar conta</button><button class="btn" type="button" data-cancelar>Cancelar</button></div>
        <p class="feedback" role="status" data-novo-msg></p>
      </form>
      <p class="fine">Já joga com um apelido em outro aparelho? Cancele, entre nele (com a senha ou a chave) e vincule o ${nome} em “Minha conta”.
        O apelido aparece no ranking; ${p === 'google' ? 'o seu e-mail do Google não aparece para ninguém' : 'o nome do Discord não aparece para ninguém'}.</p>`);
    main.querySelector('[data-cancelar]')!.addEventListener('click', sair);
    const form = main.querySelector<HTMLFormElement>('[data-novo]')!;
    const msg = form.querySelector<HTMLElement>('[data-novo-msg]')!;
    form.querySelector('input')!.focus();
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
      btn.disabled = true;
      msg.textContent = 'Criando…';
      const r = await oauthSignup(p, code, String(new FormData(form).get('nickname') ?? ''));
      if (!alive) return;
      btn.disabled = false;
      if (!r.ok) {
        msg.innerHTML = `<span class="bad">${esc(r.error)}</span>`;
        return;
      }
      volta = null;
      aviso = { ok: true, text: `Conta criada! Da próxima vez, é só entrar com o ${nome}.` };
      await flushQueue();
      if (voltarParaOndeEstava()) return;
      render();
    });
  }

  // ---------------------------------------------------------------- com conta

  function comConta() {
    const acc = getAccount()!;
    main.innerHTML = `<section class="card conta">
      <p class="eyebrow">Conta</p>
      ${avisoHtml()}
      <div class="conta-topo">
        <div class="conta-foto-cx"><span data-conta-h1-foto>${avatarHtml(fotoGuardada() ?? null, acc.nickname, 'conta-h1-foto')}</span><button type="button" class="conta-lapis" data-foto-editar aria-haspopup="dialog" aria-expanded="false" aria-label="Trocar a foto de perfil" title="Trocar a foto de perfil"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" /></svg></button></div>
        <div class="conta-quem">
          <h1 class="conta-h1"><span data-rk-me-nick>${esc(acc.nickname)}</span></h1>
          <div class="conta-foto-linha" data-conta-foto></div>
        </div>
        <div class="rk-me conta-nick">
          <p class="fine"><button class="btn small" type="button" data-rk-rename aria-expanded="false" aria-controls="rk-rename">Trocar apelido</button></p>
          <div id="rk-rename" hidden>${renameForm(acc.nickname)}</div>
        </div>
      </div>

      <nav class="conta-abas" aria-label="Seções da conta"><div class="conta-abas-lista" role="tablist">${abas()
        .map((a) => `<button type="button" class="conta-aba" role="tab" data-conta-aba="${a.id}"${a.title ? ` title="${a.title}"` : ''} aria-selected="${a.id === aba}"${a.id === aba ? ' aria-current="true"' : ''}><span aria-hidden="true">${a.ico}</span>${a.label}</button>`)
        .join('')}</div></nav>

      <div class="conta-painel" data-painel="perfil">
      <div class="conta-bloco" data-conta-ranked hidden></div>

      <div class="conta-bloco">
        <h2>🏆 Ranking das diárias</h2>
        <ul class="conta-pos" data-conta-pos>${PERIODOS.map(
          (p) => `<li><span class="conta-pos-per">${p.label}</span><span class="muted" data-pos="${p.period}">…</span>
            <a href="${hrefMinhaPosicao(p.slug)}">ver no ranking →</a></li>`,
        ).join('')}</ul>
      </div>

      </div>

      <div class="conta-painel" data-painel="login">
      <div class="conta-bloco" data-formas>
        <h2>🔐 Formas de entrar</h2>
        <p class="muted">Carregando…</p>
      </div>

      <div class="conta-bloco">
        <h2>🔑 Chave de acesso</h2>
        <p class="muted">É o que mantém este navegador conectado à conta. Se a conta não tiver senha, Google nem Discord, a chave é o
          <b>único</b> jeito de entrar em outro aparelho: se você limpar os dados do navegador sem ela, a conta se perde.</p>
        <p class="muted">Não compartilhe: quem tem a chave joga como você.</p>
        <div class="conta-chave">
          <input type="password" readonly value="${esc(acc.token)}" aria-label="Sua chave de acesso" data-chave />
          <button class="btn small" type="button" data-mostrar>Mostrar</button>
          <button class="btn small primary" type="button" data-copiar>Copiar chave</button>
        </div>
        <p class="fine" role="status" data-chave-msg></p>
      </div>

      </div>

      <div class="conta-painel" data-painel="sons">
      <div class="conta-bloco">
        <h2>🔊 Som do jogo</h2>
        <p class="muted">Vale para as partidas (contagem, GO!, golpe, vitória…) e para a música das rodadas valendo. Fica salvo neste navegador.</p>
        <div class="conta-sons" role="radiogroup" aria-label="Som do jogo">${(['tudo', 'efeitos', 'mudo'] as ModoSom[])
          .map((m) => `<label class="conta-check"><input type="radio" name="modo-som" value="${m}" data-modo-som${modoSom() === m ? ' checked' : ''} /><span>${ROTULO_SOM[m]}</span></label>`)
          .join('')}</div>
      </div>
      <div class="conta-bloco">
        <h2>🔔 Avisos de amigos</h2>
        <p class="muted">Também dá para ligar e desligar na própria barra de amigos. No modo mudo, nada toca.</p>
        <label class="ab-chave"><input type="checkbox" role="switch" data-som-aviso="mensagem"${somDoAviso('mensagem') ? ' checked' : ''} /><span>Som de mensagem privada e pedido de amizade</span></label>
        <label class="ab-chave"><input type="checkbox" role="switch" data-som-aviso="convite"${somDoAviso('convite') ? ' checked' : ''} /><span>Som de convite de partida</span></label>
      </div>
      </div>

      <div class="conta-painel" data-painel="trocar">
      <div class="conta-bloco">
        <h2>Entrar em outra conta</h2>
        <div class="conta-sub">
          <h3>Com usuário e senha</h3>
          ${senhaLoginHtml(acc.nickname)}
        </div>
        <div class="conta-sub">
          <h3>Com a chave de outra conta</h3>
          ${entrarComChaveHtml()}
        </div>
      </div>

      <div class="conta-bloco">
        <h2>Sair deste aparelho</h2>
        <p class="muted">A conta continua existindo no ranking; só deixa de estar salva neste navegador. Para voltar, entre com a senha,
          o Google, o Discord ou a chave.</p>
        <button class="btn small" type="button" data-sair>Sair deste aparelho</button>
      </div>
      </div>

    </section>`;
    mostrarAba(aba);
    // Sons: modo do jogo e cada aviso de amigos (tocam uma vez ao ligar, para ouvir como soa).
    main.querySelector<HTMLElement>('[data-painel="sons"]')?.addEventListener('change', (e) => {
      const t = e.target as HTMLInputElement;
      if (t.matches('[data-modo-som]') && t.checked) {
        if (definirSom(t.value as ModoSom) !== 'mudo') tocar('conta');
      } else if (t.dataset.somAviso) {
        const qual = t.dataset.somAviso === 'convite' ? 'convite' : 'mensagem';
        ligarSomDoAviso(qual, t.checked);
        if (t.checked) tocar(qual);
      }
    });
    // O lápis na foto abre o mini modal de trocar a foto; fecha com Esc, clique fora ou ao escolher.
    const lapis = main.querySelector<HTMLButtonElement>('[data-foto-editar]')!;
    const menuFoto = (abrir: boolean) => {
      const m = main.querySelector<HTMLElement>('[data-foto-menu]');
      if (!m) return;
      m.hidden = !abrir;
      lapis.setAttribute('aria-expanded', String(abrir));
      if (abrir) m.querySelector<HTMLElement>('button')?.focus();
    };
    lapis.addEventListener('click', () => menuFoto(main.querySelector<HTMLElement>('[data-foto-menu]')?.hidden ?? false));
    const topo = main.querySelector<HTMLElement>('.conta-topo')!;
    topo.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || lapis.getAttribute('aria-expanded') !== 'true') return;
      menuFoto(false);
      lapis.focus();
    });
    main.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (lapis.getAttribute('aria-expanded') === 'true' && !t.closest('[data-foto-editar]') && !t.closest('[data-foto-menu]')) menuFoto(false);
    });
    main.querySelectorAll<HTMLButtonElement>('[data-conta-aba]').forEach((b) =>
      b.addEventListener('click', () => {
        // Admin não tem painel aqui: vai direto para as ferramentas do dono.
        if (b.dataset.contaAba === 'admin') return void (location.hash = '#/admin');
        aba = b.dataset.contaAba as Aba;
        mostrarAba(aba);
        history.replaceState(null, '', `#/conta/${aba}`);
      }),
    );

    wireRenameForm(main, () => {
      const n = getAccount()?.nickname ?? '';
      main.querySelectorAll('[data-rk-me-nick]').forEach((el) => (el.textContent = n));
      const t = main.querySelector<HTMLButtonElement>('[data-rk-rename]');
      if (t) t.textContent = 'Trocar apelido';
      main.querySelector<HTMLElement>('#rk-rename')!.hidden = true;
      void carregarFormas(); // o usuário do login é o apelido novo
    });
    wireLogin(render);
    wireSenhaLogin();
    olhos(main);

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
        await navigator.clipboard.writeText(getAccount()?.token ?? acc.token);
        msg.textContent = 'Chave copiada ✓ Guarde num lugar seguro.';
      } catch {
        chave.type = 'text';
        chave.select();
        msg.textContent = 'Não deu para copiar automaticamente: a chave está selecionada, copie com Ctrl+C / Copiar.';
      }
    });
    main.querySelector('[data-sair]')!.addEventListener('click', async () => {
      if (!(await confirmar(`Sair de “${acc.nickname}” neste aparelho? Para voltar, você vai precisar da senha, do Google/Discord vinculado ou da chave de acesso.`, { titulo: 'Sair da conta', ok: 'Sair', perigo: true }))) return;
      aviso = null;
      forgetAccount();
      render();
    });

    void carregarPosicoes();
    void carregarRanked();
    void carregarFormas();
  }

  /** Senha, e-mail, Google e Discord da conta. */
  async function carregarFormas() {
    const r = await getLoginInfo();
    const el = main.querySelector<HTMLElement>('[data-formas]');
    if (!alive || !el) return;
    if (!r.ok) {
      el.innerHTML = `<h2>🔐 Formas de entrar</h2><p class="muted">${esc(r.status === 0 ? 'Sem conexão com o servidor agora.' : erroFrase(r.error))}</p>`;
      main.querySelector('[data-conta-foto]')?.remove();
      return;
    }
    drawFormas(el, r.data);
  }

  function drawFormas(el: HTMLElement, info: LoginInfo) {
    const pedeAtual = info.hasPassword
      ? `<label>Senha atual
          <input name="currentPassword" type="password" autocomplete="current-password" required /></label>`
      : '';
    const linha = (p: Provider) => {
      const l = info[p];
      if (l.linked)
        return `<li><span class="conta-forma-nome">${ICONE[p]} ${PROVIDER_NAME[p]}</span><span class="conta-forma-ok">✓ vinculado${l.name ? ` · ${esc(l.name)}` : ''}</span>${
          p === 'discord' ? '<small class="muted">libera o competitivo</small>' : ''
        }<button class="btn small conta-desvincular" type="button" data-desvincular="${p}">Desvincular</button></li>`;
      if (!l.configured) return '';
      return `<li><span class="conta-forma-nome">${ICONE[p]} ${PROVIDER_NAME[p]}</span>
        <button class="btn small" type="button" data-oauth="${p}">Vincular ${PROVIDER_NAME[p]}</button>${p === 'discord' ? '<small class="muted">necessário para o competitivo</small>' : ''}</li>`;
    };
    const algum = info.hasPassword || info.google.linked || info.discord.linked;
    // Foto de perfil: a do Discord ou do Google vinculado (vale a atualizada por último). Dá para atualizar ou esconder.
    const foto = info.avatar ?? { url: null, has: false, hidden: false };
    const vinculados = PROVIDERS.filter((p) => info[p].linked);
    const meu = lerAvatar(foto.custom) ?? lerPessoa(foto.custom) ?? lerPixel(foto.custom);
    // Foto enviada pelo próprio jogador: vem na frente da do login vinculado (que só volta ao removê-la).
    const enviada = !!foto.upload;
    const podeEnviar = !!info.photoUpload && !foto.uploadBlocked;
    const envio = `${
      podeEnviar
        ? `<button class="conta-op" type="button" data-foto-enviar><span aria-hidden="true">📤</span><span>${enviada ? 'Trocar a foto enviada' : 'Enviar uma foto'}</span></button>`
        : ''
    }${enviada ? `<button class="conta-op" type="button" data-foto-remover><span aria-hidden="true">🗑</span><span>Remover a foto enviada</span></button>` : ''}${
      info.photoUpload && foto.uploadBlocked ? '<p class="fine">O envio de foto foi bloqueado nesta conta.</p>' : ''
    }`;
    // Foto do login vinculado: usa a que já está guardada, sem abrir o login do provedor. Só quem está vinculado mas
    // sem foto guardada (vínculo antigo, ou o provedor não informou) precisa entrar de novo para o site buscar a foto.
    const comFoto = new Set(foto.linkPhotos ?? []);
    const daRede = !meu && !enviada && !!foto.url && vinculados.some((p) => p === foto.source) ? (foto.source as Provider) : null;
    const semFoto = vinculados.filter((p) => !comFoto.has(p));
    const redes = `${vinculados
      .map((p) =>
        comFoto.has(p)
          ? `<button class="conta-op" type="button" data-foto-usar="${p}"${daRede === p ? ' disabled' : ''}><span aria-hidden="true">${daRede === p ? '✓' : ICONE[p]}</span><span>${daRede === p ? 'Usando' : 'Usar'} a foto do ${PROVIDER_NAME[p]}</span></button>`
          : `<button class="conta-op" type="button" data-oauth="${p}" data-foto="1"><span aria-hidden="true">${ICONE[p]}</span><span>Buscar a foto do ${PROVIDER_NAME[p]}</span></button>`,
      )
      .join('')}${
      semFoto.length
        ? `<p class="fine">O site ainda não tem a foto do ${semFoto.map((p) => PROVIDER_NAME[p]).join(' nem do ')}: para buscar, é preciso entrar nele de novo (só desta vez).</p>`
        : ''
    }${meu ? `<button class="conta-op" type="button" data-av-tirar><span aria-hidden="true">↩</span><span>${foto.has ? 'Voltar para a foto das redes' : 'Tirar o avatar'}</span></button>` : ''}`;
    // A foto fica ao lado do apelido. Colado nela: o lápis (abre o mini modal de trocar) e os atalhos de avatar, borda e esconder.
    // Borda: em volta da foto do login vinculado ou, com o avatar do site (o montado ou o sorteado pelo apelido), como peça dele.
    const bordaNaFoto = !!foto.url && /^https:/.test(foto.url) && !meu;
    const bordaNoAvatar = !bordaNaFoto && (!!lerPessoa(foto.custom) || !!lerPixel(foto.custom) || (!foto.url && !meu));
    const fotoHtml = `<p class="conta-foto-acoes"><button class="conta-chip conta-chip-px" type="button" data-px-abrir>👾 ${lerPixel(foto.custom) || !bordaNaFoto ? 'Editar avatar' : 'Avatar pixel'}</button>${
      bordaNaFoto || bordaNoAvatar ? `<button class="conta-chip" type="button" data-foto-borda-abrir aria-haspopup="dialog">🖼️ Borda</button>` : ''
    }${foto.has && !meu ? `<button class="conta-chip" type="button" data-foto-esconder="${foto.hidden ? '0' : '1'}">${foto.hidden ? '👁 Mostrar a foto' : '🙈 Esconder'}</button>` : ''}</p>
      <div class="conta-foto-menu" data-foto-menu role="dialog" aria-label="Foto de perfil" hidden>
        <p class="conta-foto-menu-tit">📷 Foto de perfil</p>
        <p class="fine">${
          meu
            ? 'Você está usando um avatar do site. Ele aparece ao lado do seu apelido no competitivo e para os amigos.'
            : enviada
              ? foto.hidden
                ? 'A sua foto está escondida: os outros veem um boneco sorteado pelo apelido.'
                : 'Aparece ao lado do seu apelido. É a foto que você enviou.'
            : !vinculados.length
              ? `Você está com um boneco sorteado pelo apelido. Para usar uma foto, ${podeEnviar ? 'envie uma ou ' : ''}vincule o Discord ou o Google.`
              : foto.hidden
                ? 'A sua foto está escondida: os outros veem um boneco sorteado pelo apelido.'
                : foto.url
                  ? `Aparece ao lado do seu apelido. É a foto do seu ${daRede ? PROVIDER_NAME[daRede] : 'Discord ou Google'}.`
                  : 'Você está com um boneco sorteado pelo apelido. Dá para buscar a foto do login vinculado.'
        }</p>
        ${envio}${redes}${vinculados.length || enviada ? '' : '<button class="conta-op" type="button" data-foto-ir-login><span aria-hidden="true">🔐</span><span>Vincular Discord ou Google</span></button>'}
      </div>
      <p class="feedback" role="status" data-oauth-msg></p>`;
    guardarFoto(foto.url, foto.pixel ?? null);
    const h1Foto = main.querySelector<HTMLElement>('[data-conta-h1-foto]');
    if (h1Foto) h1Foto.innerHTML = avatarHtml(foto.url, info.nickname, 'conta-h1-foto');
    const fotoEl = main.querySelector<HTMLElement>('[data-conta-foto]') ?? el;
    fotoEl.innerHTML = fotoHtml;
    el.innerHTML = `<h2>🔐 Formas de entrar</h2>
      <p class="muted">${
        algum
          ? 'Você entra nesta conta em qualquer aparelho com:'
          : '<b>Esta conta só existe neste navegador.</b> Defina uma senha ou vincule o Google/Discord para entrar nela em outros aparelhos e não perdê-la.'
      }</p>
      <ul class="conta-formas">
        <li><span class="conta-forma-nome">🔒 Senha</span>${
          info.hasPassword ? `<span class="conta-forma-ok">✓ definida</span><small class="muted">usuário: <b>${esc(info.nickname)}</b>${info.email ? ` ou ${esc(info.email)}` : ''}</small>` : '<span class="muted">não definida</span>'
        }</li>
        ${PROVIDERS.map(linha).join('')}
      </ul>
      <p class="feedback" role="status" data-oauth-msg></p>

      <div class="conta-sub">
        <h3>${info.hasPassword ? 'Trocar a senha' : 'Definir uma senha'}</h3>
        <form class="conta-form" data-senha-form>
          <input type="text" name="username" value="${esc(info.nickname)}" autocomplete="username" hidden />
          ${pedeAtual}
          <label>${info.hasPassword ? 'Nova senha' : 'Senha'} <small>(mínimo ${PASSWORD_MIN} caracteres)</small>
            <input name="password" type="password" minlength="${PASSWORD_MIN}" maxlength="128" autocomplete="new-password" required /></label>
          <button class="btn primary" type="submit">${info.hasPassword ? 'Trocar senha' : 'Salvar senha'}</button>
          <p class="fine">O usuário é o seu apelido (<b>${esc(info.nickname)}</b>): se você trocar de apelido, passa a entrar com o novo.${
            info.hasPassword ? ' Trocar a senha desconecta os outros aparelhos.' : ''
          }</p>
          <p class="feedback" role="status" data-senha-msg></p>
        </form>
      </div>

      <div class="conta-sub">
        <h3>${info.email ? `E-mail: ${esc(info.email)}` : 'Adicionar e-mail'}</h3>
        <form class="conta-form" data-email-form>
          <label>E-mail <small>(serve para entrar no lugar do apelido; deixe vazio para tirar)</small>
            <input name="email" type="email" maxlength="254" value="${esc(info.email ?? '')}" autocomplete="email" autocapitalize="off" spellcheck="false" /></label>
          ${pedeAtual}
          <button class="btn" type="submit">Salvar e-mail</button>
          <p class="fine">Ainda não mandamos e-mail nenhum, nem para recuperar a senha: se esquecer a senha, entre pelo Google/Discord
            vinculado ou com a chave de acesso e defina outra.</p>
          <p class="feedback" role="status" data-email-msg></p>
        </form>
      </div>`;

    wireOAuth();
    olhos(el);
    el.querySelectorAll<HTMLButtonElement>('[data-desvincular]').forEach((b) =>
      b.addEventListener('click', async () => {
        const p = b.dataset.desvincular as Provider;
        const aviso =
          p === 'discord'
            ? 'Sem o Discord a conta sai do competitivo até vincular de novo.'
            : 'Você deixa de entrar nesta conta com o Google.';
        const resto = info.hasPassword || info[p === 'discord' ? 'google' : 'discord'].linked ? '' : ' Sem senha nem outro login, só a chave de acesso entra nesta conta: guarde a chave antes.';
        if (!(await confirmar(`Desvincular o ${PROVIDER_NAME[p]} desta conta? ${aviso}${resto}`, { titulo: `Desvincular ${PROVIDER_NAME[p]}`, ok: 'Desvincular' }))) return;
        b.disabled = true;
        const r = await unlinkProvider(p);
        if (!alive) return;
        if (!r.ok) {
          b.disabled = false;
          b.insertAdjacentHTML('afterend', `<span class="bad">${esc(r.status === 0 ? 'Sem conexão com o servidor agora.' : erroFrase(r.error))}</span>`);
          return;
        }
        void carregarFormas();
      }),
    );
    fotoEl.querySelector<HTMLButtonElement>('[data-foto-ir-login]')?.addEventListener('click', () => main.querySelector<HTMLButtonElement>('[data-conta-aba="login"]')?.click());
    const gravarAvatar = async (b: HTMLButtonElement, code: string | null) => {
      b.disabled = true;
      const r = await setAvatarCustom(code);
      if (!alive) return;
      if (r.ok) drawFormas(el, { ...info, avatar: r.data.avatar });
      else b.disabled = false;
    };
    // Avatar em pixel art: o editor dele (as camadas do PixelLab), começando pelo salvo ou pelo padrão.
    fotoEl.querySelector<HTMLButtonElement>('[data-px-abrir]')?.addEventListener('click', async (e) => {
      const b = e.currentTarget as HTMLButtonElement;
      b.disabled = true;
      try {
        // As skins da conta: os personagens exclusivos (liberados pelo dono) só aparecem para quem tem.
        const [m, sk] = await Promise.all([import('./avatar-pixel'), getMinhasSkins()]);
        b.disabled = false;
        // Abrir o editor também descobre skins recém-ganhas: avisa do mesmo jeito.
        if (sk.ok) avisarSkins(sk.data.novas);
        // Quem já tinha borda (no avatar montado ou na foto) continua com ela no avatar pixel.
        const borda = lerSkin(foto.custom)?.borda || (bordaNaFoto ? foto.photoBorder : 0) || undefined;
        // Sem avatar pixel: começa pelo boneco que já aparece para ele (o sorteado pelo apelido).
        const code = await m.abrirEditorPixel(lerPixel(foto.custom) ?? (lerPixel(foto.pixel) ? { ...lerPixel(foto.pixel)!, borda } : { ...pixelDoNick(info.nickname), borda }), sk.ok ? sk.data.owned : [], sk.ok ? (sk.data.passe ?? null) : null);
        if (code && alive) await gravarAvatar(b, code);
      } catch {
        b.disabled = false;
        const msg = fotoEl.querySelector<HTMLElement>('[data-oauth-msg]');
        if (msg) msg.innerHTML = '<span class="bad">Não deu para abrir o editor agora. Recarregue a página e tente de novo.</span>';
      }
    });
    // Enviar foto: escolhe o arquivo, recorta em quadrado (prévia no recorte) e manda já reduzida (256x256).
    const fotoMsg = (texto: string) => {
      const msg = fotoEl.querySelector<HTMLElement>('[data-oauth-msg]');
      if (msg) msg.innerHTML = texto ? `<span class="bad">${esc(texto)}</span>` : '';
    };
    fotoEl.querySelector<HTMLButtonElement>('[data-foto-enviar]')?.addEventListener('click', async (e) => {
      const b = e.currentTarget as HTMLButtonElement;
      fotoMsg('');
      const foto = await escolherERecortar(fotoMsg);
      if (!foto || !alive) return;
      b.disabled = true;
      const r = await uploadAvatar(foto);
      if (!alive) return;
      b.disabled = false;
      if (r.ok) drawFormas(el, { ...info, avatar: r.data.avatar });
      else fotoMsg(r.status === 0 ? 'Sem conexão com o servidor agora.' : erroFrase(r.error));
    });
    fotoEl.querySelector<HTMLButtonElement>('[data-foto-remover]')?.addEventListener('click', async (e) => {
      const b = e.currentTarget as HTMLButtonElement;
      b.disabled = true;
      const r = await removeUploadedAvatar();
      if (!alive) return;
      if (r.ok) drawFormas(el, { ...info, avatar: r.data.avatar });
      else {
        b.disabled = false;
        fotoMsg(erroFrase(r.error));
      }
    });
    // Foto de um login já vinculado: troca na hora, com a foto guardada (mostra de novo se estava escondida).
    fotoEl.querySelectorAll<HTMLButtonElement>('[data-foto-usar]').forEach((b) =>
      b.addEventListener('click', async () => {
        b.disabled = true;
        fotoMsg('');
        const r = await setAvatarSource(b.dataset.fotoUsar as Provider);
        if (!alive) return;
        if (r.ok) drawFormas(el, { ...info, avatar: r.data.avatar });
        else {
          b.disabled = false;
          fotoMsg(r.status === 0 ? 'Sem conexão com o servidor agora.' : erroFrase(r.error));
        }
      }),
    );
    fotoEl.querySelector<HTMLButtonElement>('[data-av-tirar]')?.addEventListener('click', (e) => void gravarAvatar(e.currentTarget as HTMLButtonElement, null));
    // Borda: a mesma janela do competitivo (prévia grande de um lado, as bordas ganhas do outro, e "Salvar").
    fotoEl.querySelector<HTMLButtonElement>('[data-foto-borda-abrir]')?.addEventListener('click', async () => {
      if (!(await abrirTrocaBorda(info.nickname)) || !alive) return;
      const r = await getLoginInfo();
      if (alive && r.ok) drawFormas(el, r.data);
    });
    fotoEl.querySelector<HTMLButtonElement>('[data-foto-esconder]')?.addEventListener('click', async (e) => {
      const b = e.currentTarget as HTMLButtonElement;
      b.disabled = true;
      const r = await setAvatarHidden(b.dataset.fotoEsconder === '1');
      if (!alive) return;
      if (r.ok) drawFormas(el, { ...info, avatar: r.data.avatar });
      else b.disabled = false;
    });

    const senhaForm = el.querySelector<HTMLFormElement>('[data-senha-form]')!;
    senhaForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = new FormData(senhaForm);
      const m = senhaForm.querySelector<HTMLElement>('[data-senha-msg]')!;
      const btn = senhaForm.querySelector<HTMLButtonElement>('button[type="submit"]')!;
      btn.disabled = true;
      m.textContent = 'Salvando…';
      const r = await savePassword(String(f.get('password') ?? ''), String(f.get('currentPassword') ?? ''));
      if (!alive) return;
      btn.disabled = false;
      if (!r.ok) {
        m.innerHTML = `<span class="bad">${esc(r.error)}</span>`;
        return;
      }
      aviso = { ok: true, text: r.changed ? 'Senha trocada. Os outros aparelhos foram desconectados.' : 'Senha salva! Agora você entra nesta conta em qualquer aparelho.' };
      render();
    });

    const emailForm = el.querySelector<HTMLFormElement>('[data-email-form]')!;
    emailForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = new FormData(emailForm);
      const m = emailForm.querySelector<HTMLElement>('[data-email-msg]')!;
      const btn = emailForm.querySelector<HTMLButtonElement>('button[type="submit"]')!;
      btn.disabled = true;
      m.textContent = 'Salvando…';
      const r = await saveEmail(String(f.get('email') ?? ''), String(f.get('currentPassword') ?? ''));
      if (!alive) return;
      btn.disabled = false;
      if (!r.ok) {
        m.innerHTML = `<span class="bad">${esc(r.error)}</span>`;
        return;
      }
      void carregarFormas();
    });
  }

  /** Elo do ranked (só com o ranked aberto neste servidor). */
  async function carregarRanked() {
    if (!(await rankedOpen())) return;
    const r = await getRankedMe();
    const el = main.querySelector<HTMLElement>('[data-conta-ranked]');
    if (!alive || !el || !r.ok) return;
    const m = r.data;
    const linha = !m.discord.linked
      ? '<p class="muted">Vincule o seu Discord para jogar o competitivo e ganhar o seu elo.</p>'
      : !m.placement.done
        ? `<p class="muted">Partidas de colocação: <b>${m.placement.played} de ${m.placement.total}</b>.</p>`
        : `<p class="muted"><b>${m.record.wins} V · ${m.record.losses} D</b> no competitivo${m.entry ? ` · ${formatPoints(m.entry.points)} pts nesta semana` : ''}.</p>`;
    el.innerHTML = `<h2>🏅 Competitivo</h2>
      <a class="conta-elo" href="#/ranked">${emblemaHtml(m.placement.done ? m.league : null, 'conta-emblema', m.division)}
        <span><b class="conta-elo-nome">${esc(m.placement.done ? nomeLiga(m.league, m.division) : 'Sem elo ainda')}</b>${linha}</span></a>`;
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
    if (volta && provider) void drawVolta(provider, volta);
    else if (getAccount()) comConta();
    else void semConta();
    window.scrollTo(0, 0);
  }

  // Outra aba entrou/saiu da conta.
  const onAccount = () => {
    if (!volta) render();
  };
  window.addEventListener(ACCOUNT_EVENT, onAccount);
  render();
  return () => {
    alive = false;
    window.removeEventListener(ACCOUNT_EVENT, onAccount);
  };
}
