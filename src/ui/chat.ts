import { ACCOUNT_EVENT, getAccount, onlineEnabled } from '../online/api';
import { CHAT_MAX, conectarChat, denunciarMsg, silenciar, type ChatEvento, type ChatMsg } from '../online/chat';
import type { RoomSocket } from '../online/live';
import { avatarHtml, emblemaHtml, hrefPerfil } from '../online/ranked';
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

/** Uma mensagem. O texto vai sempre escapado: link não vira clicável e nada de HTML passa. */
export function msgHtml(m: ChatMsg, v: Pick<VisaoChat, 'meuNick' | 'dono' | 'menu'>): string {
  const minha = v.meuNick !== null && chave(v.meuNick) === chave(m.nick);
  const acoes =
    v.menu === m.id
      ? `<div class="papo-acoes" role="group" aria-label="Ações para a mensagem de ${esc(m.nick)}">
          ${minha ? '' : `<button type="button" class="btn small" data-papo-denunciar="${m.id}">🚩 Denunciar</button><button type="button" class="btn small" data-papo-bloquear="${esc(m.nick)}">🙈 Não ver mais ${esc(m.nick)}</button>`}
          ${v.dono ? `<button type="button" class="btn small" data-papo-apagar="${m.id}">🗑 Apagar</button>` : ''}
          ${v.dono && !minha ? `<span class="papo-mudo">Silenciar: <button type="button" class="btn small" data-papo-mudo="1" data-papo-quem="${esc(m.nick)}">1 dia</button><button type="button" class="btn small" data-papo-mudo="7" data-papo-quem="${esc(m.nick)}">7 dias</button><button type="button" class="btn small" data-papo-mudo="0" data-papo-quem="${esc(m.nick)}">sempre</button></span>` : ''}
        </div>`
      : '';
  const temMenu = !minha || v.dono;
  return `<li class="papo-msg${minha ? ' papo-minha' : ''}${m.dono ? ' papo-do-dono' : ''}" data-papo-id="${m.id}">
      <a class="papo-foto" href="${hrefPerfil(m.nick)}" title="Ver o perfil de ${esc(m.nick)}">${avatarHtml(m.avatar, m.nick)}</a>
      <div class="papo-corpo">
        <p class="papo-quem"><a href="${hrefPerfil(m.nick)}">${esc(m.nick)}</a>${m.dono ? '<span class="papo-selo">dono</span>' : ''}${m.liga === null ? '' : emblemaHtml(m.liga, 'papo-liga')}<time>${hora(m.at)}</time>
          ${temMenu ? `<button type="button" class="papo-mais" data-papo-menu="${m.id}" aria-expanded="${v.menu === m.id}" aria-label="Ações para a mensagem de ${esc(m.nick)}">⋯</button>` : ''}</p>
        <p class="papo-texto">${esc(m.text)}</p>
        ${acoes}
      </div>
    </li>`;
}

export function listaHtml(v: VisaoChat): string {
  const bloq = new Set(v.bloqueados.map(chave));
  const vis = v.msgs.filter((m) => !bloq.has(chave(m.nick)));
  if (!vis.length) return '<li class="papo-vazio">Ninguém falou ainda. Puxe o assunto!</li>';
  return vis.map((m) => msgHtml(m, v)).join('');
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
      <button type="button" class="ab-x" data-papo-fechar aria-label="Minimizar o chat">–</button></header>
    <ol class="papo-lista" data-papo-lista aria-live="polite"></ol>
    <p class="papo-bloq" data-papo-bloq hidden></p>
    <p class="papo-fb" data-papo-fb role="status"></p>
    <div class="papo-rodape" data-papo-rodape></div>
    <p class="papo-regra">Seja legal: ofensa e spam dão silêncio. Não passe dados pessoais.</p>`;
  document.body.append(painel, pilula);

  const lista = painel.querySelector<HTMLElement>('[data-papo-lista]')!;
  const rodape = painel.querySelector<HTMLElement>('[data-papo-rodape]')!;
  const fb = painel.querySelector<HTMLElement>('[data-papo-fb]')!;
  const linhaBloq = painel.querySelector<HTMLElement>('[data-papo-bloq]')!;
  const statusEl = painel.querySelector<HTMLElement>('[data-papo-status]')!;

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
  const desenharLista = (descer = noFim()) => {
    lista.innerHTML = listaHtml({ msgs, meuNick: getAccount()?.nickname ?? null, dono, bloqueados, menu });
    if (descer) lista.scrollTop = lista.scrollHeight;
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
        } else if (e.t === 'cheio') {
          est = { ...est, cheio: true };
          desenharRodape();
        } else if (e.t === 'erro') avisar(e.text);
      },
      onStatus: (st, detail) => {
        if (minha !== vez) return;
        // Silenciado: a conexão cai e volta já sabendo que não pode escrever.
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
    const b = alvo.closest<HTMLElement>('button');
    if (!b) return;
    if (b.matches('[data-papo-fechar]')) return abrir(false);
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
      menu = menu === id ? null : id;
      return desenharLista();
    }
    if (b.dataset.papoBloquear) {
      bloqueados = [...new Set([...bloqueados, chave(b.dataset.papoBloquear)])];
      try {
        localStorage.setItem(CHAVE_BLOQ, JSON.stringify(bloqueados));
      } catch {
        /* sem armazenamento */
      }
      menu = null;
      return desenharLista();
    }
    if (b.dataset.papoDenunciar) {
      if (!getAccount()) return avisar('Entre na sua conta para denunciar.');
      menu = null;
      desenharLista();
      const r = await denunciarMsg(Number(b.dataset.papoDenunciar));
      return avisar(r.ok ? 'Denúncia enviada. Obrigado por avisar.' : r.error);
    }
    if (b.dataset.papoApagar) {
      sock?.send({ t: 'apaga', mid: Number(b.dataset.papoApagar) });
      menu = null;
      return;
    }
    if (b.dataset.papoMudo && b.dataset.papoQuem) {
      const dias = Number(b.dataset.papoMudo);
      menu = null;
      desenharLista();
      const r = await silenciar(b.dataset.papoQuem, dias);
      return avisar(r.ok ? `${b.dataset.papoQuem} foi silenciado${dias ? ` por ${dias} dia${dias === 1 ? '' : 's'}` : ' para sempre'}.` : r.error);
    }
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
