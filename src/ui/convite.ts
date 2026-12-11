import { getAccount, onlineEnabled } from '../online/api';
import { getConvite, guardarPendente, limparPendente, resgatarConvite, resgatarPendente, type Convite } from '../online/convite';
import { avatarHtml, hrefPerfil } from '../online/ranked';
import { esc } from './html';
import { withAccount } from './live';

/**
 * Tela do link de convite (#/convite/<código>): mostra quem convidou e o botão de adicionar.
 * Quem não tem conta cria o apelido aqui mesmo e já sai amigo de quem convidou.
 */
export function mountConvite(main: HTMLElement, code: string): () => void {
  let alive = true;
  const casca = (corpo: string) => `<section class="card cv"><p class="eyebrow">Convite de amigo</p>${corpo}</section>`;
  const fim = '<p class="hero-actions"><a class="btn" href="#/">Ver os jogos</a><a class="btn" href="#/1x1">Jogar um 1x1</a></p>';

  if (!onlineEnabled()) {
    main.innerHTML = casca('<h1>Convite</h1><p class="muted">Os amigos não estão ativos nesta versão do site.</p>');
    return () => {};
  }

  /** O que a amizade dá: mostra para quem chega por que vale aceitar. */
  const vantagens = `<ul class="cv-vantagens">
      <li><span aria-hidden="true">🟢</span> Veja quando está online</li>
      <li><span aria-hidden="true">⚔️</span> Chame para um 1x1</li>
      <li><span aria-hidden="true">💬</span> Converse no chat de amigos</li>
    </ul>`;
  const topo = (c: Convite, texto: string, comVantagens = false) =>
    `<div class="cv-topo"><span class="cv-aro">${avatarHtml(c.avatar, c.nickname, 'cv-foto')}</span><h1>${esc(c.nickname)}</h1><p class="lead">${texto}</p></div>${comVantagens ? vantagens : ''}<div data-cv></div>`;

  function amigos(c: Convite) {
    main.innerHTML = casca(`${topo(c, 'Vocês agora são amigos no Trivia VLR. ✓')}
      <p class="muted">Ele aparece na sua barra de amigos: dá para ver quando está online e chamar para um 1x1.</p>
      <p class="hero-actions"><a class="btn primary" href="${hrefPerfil(c.nickname)}">Ver o perfil de ${esc(c.nickname)}</a><a class="btn" href="#/1x1">Jogar um 1x1</a></p>`);
  }

  function falhou(c: Convite, erro: string) {
    main.innerHTML = casca(`${topo(c, 'te convidou para ser amigo no Trivia VLR.')}<p class="bad">${esc(erro.charAt(0).toUpperCase() + erro.slice(1))}.</p>${fim}`);
  }

  async function adicionar(c: Convite) {
    const r = await resgatarConvite(code);
    if (!alive) return;
    if (r.ok) {
      limparPendente();
      return amigos(c);
    }
    falhou(c, r.status === 0 ? 'sem conexão agora; tente de novo em instantes' : r.error);
  }

  function draw(c: Convite) {
    const eu = getAccount();
    if (eu && eu.nickname === c.nickname) {
      main.innerHTML = casca(`<h1>Este é o seu link de convite</h1><p class="lead">Mande para a galera: quem abrir já vira seu amigo, e quem não tem conta cria uma na hora.</p>${fim}`);
      return;
    }
    main.innerHTML = casca(topo(c, 'te convidou para ser amigo no Trivia VLR.', true));
    const box = main.querySelector<HTMLElement>('[data-cv]')!;
    if (eu) {
      box.innerHTML = `<p class="hero-actions"><button type="button" class="btn primary" data-cv-add>Adicionar amigo</button><a class="btn" href="${hrefPerfil(c.nickname)}">Ver o perfil</a></p>`;
      box.querySelector<HTMLButtonElement>('[data-cv-add]')!.addEventListener('click', (e) => {
        (e.currentTarget as HTMLButtonElement).disabled = true;
        void adicionar(c);
      });
      return;
    }
    // Sem conta: o convite fica guardado; qualquer jeito de criar ou entrar numa conta resgata depois.
    guardarPendente(code);
    withAccount(box, `<p class="rk-title">Crie sua conta para aceitar</p>`, 'Criar conta e adicionar', async () => {
      const nick = await resgatarPendente();
      if (!alive) return;
      if (nick) amigos(c);
      else void adicionar(c);
    });
  }

  async function load() {
    main.innerHTML = casca('<h1>Convite</h1><p class="muted">Carregando…</p>');
    const r = await getConvite(code);
    if (!alive) return;
    if (!r.ok) {
      main.innerHTML = casca(`<h1>Convite</h1><p class="muted">${esc(r.status === 404 ? 'Esse link de convite não existe mais.' : r.status === 0 ? 'Sem conexão com o servidor agora.' : r.error)}</p>${fim}`);
      return;
    }
    draw(r.data);
  }

  void load();
  return () => {
    alive = false;
  };
}
