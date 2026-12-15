import { DM_MAX, conectarConversa, type DmEvento, type DmMsg, type Friend } from '../online/friends';
import type { RoomSocket } from '../online/live';
import { avatarHtml, hrefPerfil } from '../online/ranked';
import { esc } from './html';
import { tocar } from './som';

/**
 * Conversa com um amigo, dentro da janela de amigos (toma o lugar da lista enquanto está aberta).
 * Só os dois veem; as mensagens chegam na hora enquanto a conversa está aberta, e quem está fora
 * vê o aviso de mensagem nova na lista de amigos.
 */

const hora = (at: number) => new Date(at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const diaDe = (at: number) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
};
/** "Hoje", "Ontem" ou a data. */
export function rotuloDia(at: number, now = Date.now()): string {
  if (diaDe(at) === diaDe(now)) return 'Hoje';
  if (diaDe(at) === diaDe(now - 86_400_000)) return 'Ontem';
  return new Date(at).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}

/** As mensagens em balões (as minhas à direita), com uma divisória quando o dia muda. */
export function msgsHtml(msgs: DmMsg[], nick: string, now = Date.now()): string {
  if (!msgs.length) return `<p class="abc-vazio">Nenhuma mensagem ainda.<br />Diga oi para ${esc(nick)} 👋</p>`;
  let dia = '';
  return msgs
    .map((m) => {
      const d = diaDe(m.at);
      const sep = d !== dia ? `<p class="abc-dia"><span>${rotuloDia(m.at, now)}</span></p>` : '';
      dia = d;
      return `${sep}<p class="abc-msg${m.eu ? ' abc-eu' : ''}"><span class="abc-txt">${esc(m.text)}</span><time>${hora(m.at)}</time></p>`;
    })
    .join('');
}

export function conversaHtml(f: Friend, status: string, outras = 0): string {
  return `<div class="ab-topo abc-topo">
      <button type="button" class="ab-x abc-voltar" data-ab-sair-papo aria-label="Voltar para a lista de amigos" title="Voltar para a lista">←${outras ? `<i class="ab-pil-aviso" aria-label="${outras} mensagem(ns) nova(s) de outros amigos">${outras}</i>` : ''}</button>
      <a class="ab-foto${f.online ? ' ab-online' : ''}" href="${hrefPerfil(f.nickname)}" title="Ver o perfil de ${esc(f.nickname)}">${avatarHtml(f.avatar, f.nickname)}<i class="ab-ponto" aria-hidden="true"></i></a>
      <span class="ab-txt${f.online ? ' ab-online' : ''}"><b>${esc(f.nickname)}</b><small>${esc(status)}</small></span>
      <button type="button" class="ab-x" data-ab-fechar aria-label="Minimizar" title="Minimizar">–</button></div>`;
}

export interface Conversa {
  nick: string;
  /** A lista de amigos chegou de novo: atualiza o status do amigo e o aviso de mensagens de outros. */
  atualizar(f: Friend, status: string, outras: number): void;
  fechar(): void;
}

export function abrirConversa(el: HTMLElement, amigo: Friend, status: string, outras: number): Conversa {
  let msgs: DmMsg[] = [];
  let socket: RoomSocket<DmEvento> | null = null;
  let fechada = false;
  let pode = false;
  let pronto = false;

  el.innerHTML = `<div data-abc-topo>${conversaHtml(amigo, status, outras)}</div>
    <div class="abc-log" data-abc-log role="log" aria-live="polite" aria-label="Conversa com ${esc(amigo.nickname)}"><p class="abc-vazio">Abrindo a conversa…</p></div>
    <p class="abc-aviso" data-abc-aviso role="status"></p>
    <form class="abc-form" data-abc-form>
      <input type="text" maxlength="${DM_MAX}" autocomplete="off" enterkeyhint="send" placeholder="Mensagem para ${esc(amigo.nickname)}" aria-label="Mensagem para ${esc(amigo.nickname)}" disabled />
      <button type="submit" class="btn small primary" disabled aria-label="Enviar">➤</button>
    </form>`;
  const topo = el.querySelector<HTMLElement>('[data-abc-topo]')!;
  const log = el.querySelector<HTMLElement>('[data-abc-log]')!;
  const avisoEl = el.querySelector<HTMLElement>('[data-abc-aviso]')!;
  const form = el.querySelector<HTMLFormElement>('[data-abc-form]')!;
  const campo = form.querySelector('input')!;
  const enviar = form.querySelector('button')!;

  const aviso = (t: string, ruim = false) => {
    avisoEl.textContent = t;
    avisoEl.classList.toggle('bad', ruim);
  };
  const travar = (sim: boolean) => {
    campo.disabled = enviar.disabled = sim;
  };
  function desenhar(noFim: boolean) {
    log.innerHTML = msgsHtml(msgs, amigo.nickname);
    if (noFim) log.scrollTop = log.scrollHeight;
  }
  const pertoDoFim = () => log.scrollHeight - log.scrollTop - log.clientHeight < 60;

  function evento(e: DmEvento) {
    if (e.t === 'oi') {
      msgs = e.msgs;
      pode = e.pode;
      pronto = true;
      travar(!pode);
      aviso(pode ? '' : (e.motivo ?? 'Você não pode escrever agora.'), !pode);
      desenhar(true);
      // Só puxa o teclado onde ele não cobre a tela.
      if (pode && window.matchMedia('(min-width: 561px)').matches) campo.focus();
    } else if (e.t === 'msg') {
      const fim = e.m.eu || pertoDoFim();
      if (!e.m.eu && !msgs.some((m) => m.id === e.m.id)) tocar('mensagem');
      msgs = [...msgs.filter((m) => m.id !== e.m.id), e.m];
      if (e.m.eu) aviso('');
      desenhar(fim);
    } else if (e.t === 'erro') aviso(e.text, true);
  }

  void conectarConversa(amigo.nickname, {
    onEvento: evento,
    onStatus: (s, detalhe) => {
      if (fechada) return;
      if (s === 'reconectando') {
        travar(true);
        aviso('Reconectando…');
      } else if (s === 'encerrada') {
        travar(true);
        aviso(detalhe ?? 'A conversa foi encerrada.', true);
      } else if (s === 'online' && pronto) {
        travar(!pode);
        aviso('');
      }
    },
  }).then((s) => {
    if (fechada) return s?.close();
    socket = s;
    if (!s) {
      log.innerHTML = '<p class="abc-vazio">Não deu para abrir a conversa agora. Tente de novo daqui a pouco.</p>';
    }
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = campo.value.trim();
    if (!text || !socket || !pode) return;
    if (socket.send({ t: 'msg', text }) === null) return aviso('Sem conexão agora. Tente de novo.', true);
    campo.value = '';
    campo.focus();
  });

  return {
    nick: amigo.nickname,
    atualizar(f, st, n) {
      topo.innerHTML = conversaHtml(f, st, n);
    },
    fechar() {
      fechada = true;
      socket?.close();
      socket = null;
    },
  };
}
