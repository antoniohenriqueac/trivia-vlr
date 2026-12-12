import { ACCOUNT_EVENT, getAccount, onlineEnabled } from '../online/api';
import { CHAT_MAX, conectarChat, denunciarMsg, type ChatEvento, type ChatMsg } from '../online/chat';
import type { RoomSocket } from '../online/live';
import { avatarHtml, emblemaHtml, hrefPerfil } from '../online/ranked';
import { adminAct, hrefAdminUser } from '../online/admin';
import { esc } from './html';

/**
 * Chat geral do site: uma janela no canto de baixo, à esquerda, que acompanha a pessoa por todas as
 * páginas (some nos overlays e durante as partidas). Em tela larga começa aberta; minimizada, vira um
 * botão. Só conecta com a janela aberta. Sem conta dá para ler; escrever pede conta (e as regras do servidor).
 */

/** Só guarda a escolha da pessoa (abrir ou minimizar); sem escolha, a janela começa aberta em tela larga. */
const CHAVE_ABERTO = 'triviavlr:chat-janela';
const CHAVE_BLOQ = 'triviavlr:chat-bloqueados';
const MAX_NA_TELA = 150;

const hora = (at: number) => new Date(at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const chave = (nick: string) => nick.trim().toLowerCase();

export function lerBloqueados(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE_BLOQ) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 200) : [];
  } catch {
    return [];
  }
}

export interface VisaoChat {
  msgs: ChatMsg[];
  meuNick: string | null;
  dono: boolean;
  bloqueados: string[];
  /** id da mensagem com o menu de ações aberto. */
  menu: number | null;
}

/** Tamanhos da letra do chat (rem); a pessoa escolhe com A− / A+ e a escolha fica guardada. */
export const LETRAS = [0.8, 0.9, 1, 1.12, 1.26];
export const LETRA_PADRAO = 1;
const CHAVE_LETRA = 'triviavlr:chat-letra';

/**
 * Resposta = menção: a mensagem começa com "@apelido ". Como apelido pode ter espaço, a menção só é
 * reconhecida quando bate com um apelido conhecido (quem já falou no chat, ou o seu).
 */
export function mencaoInicial(text: string, nicks: string[]): string | null {
  if (!text.startsWith('@')) return null;
  const t = text.slice(1).toLowerCase();
  let achou: string | null = null;
  for (const n of nicks) {
    const k = n.toLowerCase();
    if (t.startsWith(k) && (t.length === k.length || /[\s,.:!?]/.test(t[k.length])) && (!achou || n.length > achou.length)) achou = n;
  }
  return achou;
}

/** Uma mensagem. O texto vai sempre escapado: link não vira clicável e nada de HTML passa. */
export function msgHtml(m: ChatMsg, v: Pick<VisaoChat, 'meuNick' | 'dono' | 'menu'> & { nicks?: string[] }): string {
  const minha = v.meuNick !== null && chave(v.meuNick) === chave(m.nick);
  const para = mencaoInicial(m.text, [...(v.nicks ?? []), ...(v.meuNick ? [v.meuNick] : [])]);
  const paraMim = !minha && para !== null && v.meuNick !== null && chave(para) === chave(v.meuNick);
  const texto = para === null ? esc(m.text) : `<span class="papo-arroba">@${esc(m.text.slice(1, 1 + para.length))}</span>${esc(m.text.slice(1 + para.length))}`;
  const temMenu = !minha || v.dono;
  const botoes = `<span class="papo-btns">${
    minha ? '' : `<button type="button" class="papo-mais" data-papo-responder="${esc(m.nick)}" title="Responder" aria-label="Responder a ${esc(m.nick)}">↩</button>`
  }${temMenu ? `<button type="button" class="papo-mais" data-papo-menu="${m.id}" aria-haspopup="menu" aria-expanded="${v.menu === m.id}" title="Mais opções" aria-label="Mais opções para a mensagem de ${esc(m.nick)}">⋯</button>` : ''}</span>`;
  return `<li class="papo-msg${minha ? ' papo-minha' : ''}${m.dono ? ' papo-do-dono' : ''}${paraMim ? ' papo-para-mim' : ''}" data-papo-id="${m.id}">
      <a class="papo-foto" href="${hrefPerfil(m.nick)}" title="Ver o perfil de ${esc(m.nick)}">${avatarHtml(m.avatar, m.nick)}</a>
      <div class="papo-corpo">
        <p class="papo-quem"><a href="${hrefPerfil(m.nick)}">${esc(m.nick)}</a>${m.dono ? '<span class="papo-selo">dono</span>' : ''}${m.liga === null ? '' : emblemaHtml(m.liga, 'papo-liga')}<time>${hora(m.at)}</time>${botoes}</p>
        <p class="papo-texto">${texto}</p>
      </div>
    </li>`;
}

/** O mini modal de opções de uma mensagem (aberto pelo ⋯). */
export function menuHtml(m: ChatMsg, v: Pick<VisaoChat, 'meuNick' | 'dono'>): string {
  const minha = v.meuNick !== null && chave(v.meuNick) === chave(m.nick);
  const item = (attrs: string, ico: string, rot: string, cls = '') => `<button type="button" role="menuitem" class="papo-op${cls}" ${attrs}><span aria-hidden="true">${ico}</span>${rot}</button>`;
  const nick = esc(m.nick);
  return `<p class="papo-menu-tit">Mensagem de <b>${nick}</b></p>
    ${minha ? '' : item(`data-papo-responder="${nick}"`, '↩', 'Responder')}
    <a role="menuitem" class="papo-op" href="${hrefPerfil(m.nick)}" data-papo-perfil><span aria-hidden="true">👤</span>Ver o perfil</a>
    ${minha ? '' : item(`data-papo-bloquear="${nick}"`, '🙈', `Não ver mais ${nick}`) + item(`data-papo-denunciar="${m.id}"`, '🚩', 'Denunciar', ' papo-op-perigo')}
    ${v.dono ? `<hr /><a role="menuitem" class="papo-op" href="${hrefAdminUser(m.nick)}" data-papo-perfil><span aria-hidden="true">🛠</span>Administrar a conta</a>${item(`data-papo-apagar="${m.id}"`, '🗑', 'Apagar a mensagem', ' papo-op-perigo')}` : ''}
    ${
      v.dono && !minha
        ? [
            [1, 'Banir do site por 1 dia'],
            [7, 'Banir do site por 7 dias'],
            [0, 'Banir do site para sempre'],
          ]
            .map(([d, r]) => item(`data-papo-banir="${d}" data-papo-quem="${nick}"`, '⛔', String(r), ' papo-op-perigo'))
            .join('')
        : ''
    }`;
}

export function listaHtml(v: VisaoChat): string {
  const bloq = new Set(v.bloqueados.map(chave));
  const vis = v.msgs.filter((m) => !bloq.has(chave(m.nick)));
  if (!vis.length) return '<li class="papo-vazio">Ninguém falou ainda. Puxe o assunto!</li>';
  const nicks = [...new Set(v.msgs.map((m) => m.nick))];
  return vis.map((m) => msgHtml(m, { ...v, nicks })).join('');
}

export interface RodapeChat {
  conta: boolean;
  status: 'conectando' | 'online' | 'fora';
  pode: boolean;
  motivo: string | null;
  cheio: boolean;
}

/** O que aparece no lugar de escrever. */
export function rodapeHtml(r: RodapeChat): string {
  if (r.status === 'fora') return '<p class="papo-aviso">O chat está fora do ar agora. <button type="button" class="link-btn" data-papo-tentar>Tentar de novo</button></p>';
  if (!r.conta) return '<button type="button" class="btn primary papo-entrar" data-papo-entrar>Entrar para escrever</button>';
  if (r.status === 'conectando') return '<p class="papo-aviso">Conectando…</p>';
  if (r.cheio) return '<p class="papo-aviso">O chat chegou ao limite de mensagens de hoje. Amanhã ele volta. Dá para ler à vontade.</p>';
  if (!r.pode) return `<p class="papo-aviso">🔒 ${esc(r.motivo ?? 'Você ainda não pode escrever no chat.')}</p>`;
  return `<form class="papo-form" data-papo-form autocomplete="off">
      <input type="text" name="texto" maxlength="${CHAT_MAX}" placeholder="Escreva uma mensagem" aria-label="Mensagem" enterkeyhint="send" />
      <button type="submit" class="btn primary small">Enviar</button>
    </form>`;
}

export function iniciarChat() {
  if (!onlineEnabled() || typeof document === 'undefined') return;
  const pilula = document.createElement('button');
  pilula.type = 'button';
  pilula.className = 'papo-pilula';
  pilula.setAttribute('aria-controls', 'papo');
  pilula.innerHTML =
    '<svg class="pil-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5h16a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5h-8l-4.5 3.5v-3.5H4A1.5 1.5 0 0 1 2.5 16V7A1.5 1.5 0 0 1 4 5.5z"/></svg><span class="pil-txt">Chat</span>';
  const painel = document.createElement('section');
  painel.id = 'papo';
  painel.className = 'papo';
  painel.setAttribute('aria-label', 'Chat geral');
  painel.hidden = true;
  painel.innerHTML = `<header class="papo-topo"><b>💬 Chat geral</b><small data-papo-status></small>
      <span class="papo-topo-btns"><button type="button" class="ab-x papo-letra" data-papo-letra="-1" aria-label="Diminuir a letra" title="Diminuir a letra">A−</button><button type="button" class="ab-x papo-letra" data-papo-letra="1" aria-label="Aumentar a letra" title="Aumentar a letra">A+</button>
      <button type="button" class="ab-x" data-papo-fechar aria-label="Minimizar o chat" title="Minimizar">–</button></span></header>
    <ol class="papo-lista" data-papo-lista aria-live="polite"></ol>
    <p class="papo-bloq" data-papo-bloq hidden></p>
    <p class="papo-fb" data-papo-fb role="status"></p>
    <div class="papo-rodape" data-papo-rodape></div>
    <p class="papo-regra">Seja legal: ofensa e spam dão ban. Não passe dados pessoais.</p>
    <div class="papo-menu" data-papo-menu-cx role="menu" hidden></div>`;
  document.body.append(painel, pilula);

  const lista = painel.querySelector<HTMLElement>('[data-papo-lista]')!;
  const rodape = painel.querySelector<HTMLElement>('[data-papo-rodape]')!;
  const fb = painel.querySelector<HTMLElement>('[data-papo-fb]')!;
  const linhaBloq = painel.querySelector<HTMLElement>('[data-papo-bloq]')!;
  const statusEl = painel.querySelector<HTMLElement>('[data-papo-status]')!;
  const menuEl = painel.querySelector<HTMLElement>('[data-papo-menu-cx]')!;

  // Tamanho da letra (A− / A+), guardado neste navegador.
  let letra = LETRA_PADRAO;
  try {
    const n = Number(localStorage.getItem(CHAVE_LETRA) ?? LETRA_PADRAO);
    if (Number.isInteger(n) && n >= 0 && n < LETRAS.length) letra = n;
  } catch {
    /* sem armazenamento */
  }
  const aplicarLetra = () => {
    painel.style.setProperty('--papo-fs', `${LETRAS[letra]}rem`);
    painel.querySelector<HTMLButtonElement>('[data-papo-letra="-1"]')!.disabled = letra === 0;
    painel.querySelector<HTMLButtonElement>('[data-papo-letra="1"]')!.disabled = letra === LETRAS.length - 1;
  };
  aplicarLetra();

  let sock: RoomSocket<ChatEvento> | null = null;
  let vez = 0;
  let msgs: ChatMsg[] = [];
  let menu: number | null = null;
  let bloqueados = lerBloqueados();
  let est: RodapeChat = { conta: !!getAccount(), status: 'conectando', pode: false, motivo: null, cheio: false };
  let dono = false;
  let fbTimer: number | undefined;
  let rodapeAtual = '';

  const avisar = (t: string) => {
    fb.textContent = t;
    window.clearTimeout(fbTimer);
    if (t) fbTimer = window.setTimeout(() => (fb.textContent = ''), 6000);
  };
  const noFim = () => lista.scrollHeight - lista.scrollTop - lista.clientHeight < 60;
  /** Abre o mini modal de opções colado no ⋯ da mensagem (ou fecha, com null). */
  function abrirMenu(id: number | null) {
    menu = id;
    const m = id === null ? undefined : msgs.find((x) => x.id === id);
    const botao = m ? lista.querySelector<HTMLElement>(`[data-papo-menu="${m.id}"]`) : null;
    lista.querySelectorAll('[data-papo-menu]').forEach((b) => b.setAttribute('aria-expanded', String(b === botao)));
    if (!m || !botao) {
      menu = null;
      menuEl.hidden = true;
      return;
    }
    menuEl.innerHTML = menuHtml(m, { meuNick: getAccount()?.nickname ?? null, dono });
    menuEl.hidden = false;
    const p = painel.getBoundingClientRect();
    const r = botao.getBoundingClientRect();
    const alt = menuEl.offsetHeight;
    // Embaixo do botão; sem espaço, em cima dele.
    const embaixo = r.bottom - p.top + 4;
    menuEl.style.top = `${Math.max(6, embaixo + alt > p.height - 6 ? r.top - p.top - alt - 4 : embaixo)}px`;
    menuEl.querySelector<HTMLElement>('.papo-op')?.focus();
  }
  /** Põe "@apelido " no campo de escrever. */
  function responder(nick: string) {
    abrirMenu(null);
    const campo = rodape.querySelector<HTMLInputElement>('input[name="texto"]');
    if (!campo) return avisar(getAccount() ? 'Você ainda não pode escrever no chat.' : 'Entre na sua conta para responder.');
    // Trocar de pessoa: a menção que já estava no começo sai.
    const antes = mencaoInicial(campo.value, [...new Set(msgs.map((m) => m.nick))]);
    const resto = antes === null ? campo.value : campo.value.slice(1 + antes.length).trimStart();
    campo.value = `@${nick} ${resto}`.slice(0, CHAT_MAX);
    campo.focus();
    campo.setSelectionRange(campo.value.length, campo.value.length);
  }
  const desenharLista = (descer = noFim()) => {
    lista.innerHTML = listaHtml({ msgs, meuNick: getAccount()?.nickname ?? null, dono, bloqueados, menu });
    if (descer) lista.scrollTop = lista.scrollHeight;
    // O menu aberto acompanha a lista redesenhada (ou fecha, se a mensagem sumiu).
    if (menu !== null) abrirMenu(msgs.some((m) => m.id === menu) && !descer ? menu : null);
    linhaBloq.hidden = !bloqueados.length;
    linhaBloq.innerHTML = bloqueados.length ? `Você escondeu ${bloqueados.length} pessoa${bloqueados.length === 1 ? '' : 's'}. <button type="button" class="link-btn" data-papo-desbloquear>Mostrar de novo</button>` : '';
  };
  // O campo de texto só é trocado quando o rodapé muda de verdade (para não apagar o que a pessoa digita).
  const desenharRodape = () => {
    est.conta = !!getAccount();
    const h = rodapeHtml(est);
    if (h !== rodapeAtual) rodape.innerHTML = rodapeAtual = h;
    statusEl.textContent = est.status === 'conectando' ? 'conectando…' : '';
  };

  function desligar() {
    vez++;
    sock?.close();
    sock = null;
  }
  async function ligar() {
    desligar();
    const minha = vez;
    est = { ...est, status: 'conectando' };
    desenharRodape();
    const s = await conectarChat({
      onEvento: (e) => {
        if (minha !== vez) return;
        if (e.t === 'oi') {
          msgs = e.msgs;
          dono = e.dono;
          est = { ...est, status: 'online', pode: e.pode, motivo: e.motivo, cheio: e.cheio };
          desenharRodape();
          desenharLista(true);
        } else if (e.t === 'msg') {
          const descer = noFim();
          msgs.push(e.m);
          if (msgs.length > MAX_NA_TELA) msgs = msgs.slice(-MAX_NA_TELA);
          desenharLista(descer);
        } else if (e.t === 'apaga') {
          msgs = msgs.filter((m) => !e.ids.includes(m.id));
          desenharLista();
        } else if (e.t === 'perfil') {
          msgs = msgs.map((m) => (m.nick === e.nick ? { ...m, ...(e.avatar !== undefined ? { avatar: e.avatar } : {}), ...(e.liga !== undefined ? { liga: e.liga } : {}) } : m));
          desenharLista();
        } else if (e.t === 'cheio') {
          est = { ...est, cheio: true };
          desenharRodape();
        } else if (e.t === 'erro') avisar(e.text);
      },
      onStatus: (st, detail) => {
        if (minha !== vez) return;
        // Banido: a conexão cai e volta já sabendo que não pode escrever.
        if (st === 'encerrada') return detail === 'silenciado' ? void ligar() : ((est = { ...est, status: 'fora' }), desenharRodape(), avisar(detail ?? ''));
        if (st === 'reconectando') statusEl.textContent = 'reconectando…';
        else if (st === 'online') statusEl.textContent = '';
      },
    });
    if (minha !== vez) return s?.close();
    if (!s) {
      est = { ...est, status: 'fora' };
      return desenharRodape();
    }
    sock = s;
  }

  const aberto = () => !painel.hidden;
  function abrir(sim: boolean, guardar = true) {
    painel.hidden = !sim;
    pilula.hidden = sim;
    pilula.setAttribute('aria-expanded', String(sim));
    try {
      if (guardar) localStorage.setItem(CHAVE_ABERTO, sim ? '1' : '0');
    } catch {
      /* sem armazenamento */
    }
    if (sim) {
      desenharLista(true);
      desenharRodape();
      void ligar();
    } else desligar();
  }

  pilula.addEventListener('click', () => abrir(true));
  painel.addEventListener('submit', (e) => {
    const f = (e.target as HTMLElement).closest<HTMLFormElement>('[data-papo-form]');
    if (!f) return;
    e.preventDefault();
    const campo = f.elements.namedItem('texto') as HTMLInputElement;
    const text = campo.value.trim();
    if (!text) return;
    if (sock?.send({ t: 'msg', text }) === null || !sock) return avisar('Sem conexão agora. Tente de novo em instantes.');
    campo.value = '';
    avisar('');
    lista.scrollTop = lista.scrollHeight;
  });
  painel.addEventListener('click', async (e) => {
    const alvo = e.target as HTMLElement;
    if (alvo.closest('[data-papo-perfil]')) return abrirMenu(null);
    const b = alvo.closest<HTMLElement>('button');
    if (!b) {
      if (menu !== null && !alvo.closest('[data-papo-menu-cx]')) abrirMenu(null);
      return;
    }
    if (b.matches('[data-papo-fechar]')) return abrir(false);
    if (b.dataset.papoLetra) {
      letra = Math.max(0, Math.min(LETRAS.length - 1, letra + Number(b.dataset.papoLetra)));
      try {
        localStorage.setItem(CHAVE_LETRA, String(letra));
      } catch {
        /* sem armazenamento */
      }
      const fim = noFim();
      aplicarLetra();
      if (fim) lista.scrollTop = lista.scrollHeight;
      return;
    }
    if (b.dataset.papoResponder) return responder(b.dataset.papoResponder);
    if (b.matches('[data-papo-tentar]')) return void ligar();
    if (b.matches('[data-papo-entrar]')) {
      const { abrirEntrar } = await import('./entrar');
      await abrirEntrar();
      return;
    }
    if (b.matches('[data-papo-desbloquear]')) {
      bloqueados = [];
      localStorage.removeItem(CHAVE_BLOQ);
      return desenharLista();
    }
    if (b.dataset.papoMenu) {
      const id = Number(b.dataset.papoMenu);
      return abrirMenu(menu === id ? null : id);
    }
    if (b.dataset.papoBloquear) {
      bloqueados = [...new Set([...bloqueados, chave(b.dataset.papoBloquear)])];
      try {
        localStorage.setItem(CHAVE_BLOQ, JSON.stringify(bloqueados));
      } catch {
        /* sem armazenamento */
      }
      abrirMenu(null);
      return desenharLista();
    }
    if (b.dataset.papoDenunciar) {
      if (!getAccount()) return avisar('Entre na sua conta para denunciar.');
      abrirMenu(null);
      const r = await denunciarMsg(Number(b.dataset.papoDenunciar));
      return avisar(r.ok ? 'Denúncia enviada. Obrigado por avisar.' : r.error);
    }
    if (b.dataset.papoApagar) {
      sock?.send({ t: 'apaga', mid: Number(b.dataset.papoApagar) });
      return abrirMenu(null);
    }
    if (b.dataset.papoBanir && b.dataset.papoQuem) {
      const dias = Number(b.dataset.papoBanir);
      abrirMenu(null);
      const r = await adminAct(b.dataset.papoQuem, 'ban', { days: dias });
      return avisar(r.ok ? `${b.dataset.papoQuem} foi banido do site${dias ? ` por ${dias} dia${dias === 1 ? '' : 's'}` : ' para sempre'}.` : r.error);
    }
  });
  // O mini modal fecha com Esc, com a rolagem da lista e com um clique fora do chat.
  painel.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && menu !== null) {
      const id = menu;
      abrirMenu(null);
      lista.querySelector<HTMLElement>(`[data-papo-menu="${id}"]`)?.focus();
    }
  });
  lista.addEventListener('scroll', () => menu !== null && abrirMenu(null), { passive: true });
  document.addEventListener('click', (e) => {
    if (menu !== null && !painel.contains(e.target as Node)) abrirMenu(null);
  });
  // Entrou ou saiu da conta: a conexão volta com a situação nova.
  window.addEventListener(ACCOUNT_EVENT, () => {
    if (aberto()) void ligar();
    else desenharRodape();
  });

  // Começa aberta, a não ser que a pessoa tenha minimizado da última vez.
  let minimizou = false;
  try {
    minimizou = localStorage.getItem(CHAVE_ABERTO) === '0';
  } catch {
    /* sem armazenamento */
  }
  // No celular a janela cobre boa parte da tela: lá ela começa sempre fechada.
  abrir(!minimizou && window.innerWidth > 900 && !document.body.classList.contains('overlay'), false);
}
