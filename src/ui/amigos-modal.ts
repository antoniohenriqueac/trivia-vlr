import { copiarLinkDeConvite, marcarCopiado } from '../online/convite';
import { addFriend, getFriends, removeFriend, type Friend, type FriendsList } from '../online/friends';
import { avatarHtml, hrefPerfil } from '../online/ranked';
import { confirmar } from './confirmar';
import { esc } from './html';
import { abrirModal } from './modal';

/**
 * Modal "Amigos": adicionar pelo apelido, convidar pelo link e a lista de todos os amigos, cada um
 * com um X para desfazer a amizade (e os pedidos enviados, com X para cancelar).
 */

/** Amigos em ordem: online primeiro, depois por apelido. */
const ordem = (fs: Friend[]) => [...fs].sort((a, b) => Number(b.online) - Number(a.online) || a.nickname.localeCompare(b.nickname, 'pt-BR'));

export function amigosModalHtml(l: FriendsList | null, aviso = ''): string {
  const linha = (f: Friend, pedido: boolean) => `<li class="am-linha${f.online ? ' am-online' : ''}">
      <a class="am-quem" href="${hrefPerfil(f.nickname)}" data-am-perfil>${avatarHtml(f.avatar, f.nickname)}<span><b>${esc(f.nickname)}</b><small>${pedido ? 'pedido enviado' : f.online ? 'online' : 'offline'}</small></span></a>
      <button type="button" class="am-x" data-am-remover="${esc(f.nickname)}"${pedido ? '' : ' data-am-confirma'} aria-label="${pedido ? `Cancelar o pedido a ${esc(f.nickname)}` : `Desfazer a amizade com ${esc(f.nickname)}`}" title="${pedido ? 'Cancelar o pedido' : 'Desfazer a amizade'}">×</button></li>`;
  const amigos = l ? ordem(l.friends) : [];
  const lista = !l
    ? '<p class="muted">Carregando…</p>'
    : amigos.length
      ? `<ul class="am-lista">${amigos.map((f) => linha(f, false)).join('')}</ul>`
      : '<p class="muted">Você ainda não tem amigos aqui. Adicione pelo apelido ou mande o seu link: quem abrir já vira seu amigo.</p>';
  const enviados = l?.outgoing.length ? `<p class="am-sub">Pedidos enviados</p><ul class="am-lista">${l.outgoing.map((f) => linha(f, true)).join('')}</ul>` : '';
  return `<div class="am-topo"><h2>Amigos${l ? ` <small>${amigos.length}</small>` : ''}</h2>
      <button type="button" class="btn small" data-am-link title="Copia o seu link de convite: quem abrir já vira seu amigo.">Convidar amigo</button></div>
    <form class="am-form" data-am-form><input name="nickname" type="text" minlength="3" maxlength="20" placeholder="Adicionar pelo apelido" aria-label="Apelido do amigo" autocomplete="off" autocapitalize="off" spellcheck="false" required />
      <button class="btn small primary" type="submit">Adicionar</button></form>
    <p class="am-fb" role="status" data-am-fb>${aviso}</p>
    ${lista}${enviados}`;
}

/** Abre o modal. `aoMudar` avisa quem abriu (a barra) que a lista mudou. */
export function abrirAmigosModal(inicial: FriendsList | null, aoMudar: () => void) {
  const m = abrirModal({ classe: 'am', rotulo: 'Amigos' });
  if (!m) return;
  const { caixa, fechar } = m;
  let lista = inicial;
  let aviso = '';
  const draw = () => {
    const digitando = caixa.querySelector<HTMLInputElement>('[data-am-form] input')?.value ?? '';
    caixa.innerHTML = amigosModalHtml(lista, aviso);
    const inp = caixa.querySelector<HTMLInputElement>('[data-am-form] input');
    if (inp) inp.value = digitando;
  };
  const erro = (r: { status: number; error: string }) => `<span class="bad">${esc(r.status === 0 ? 'Sem conexão agora.' : r.error.charAt(0).toUpperCase() + r.error.slice(1) + '.')}</span>`;
  const recarregar = async () => {
    const r = await getFriends();
    if (r.ok) lista = r.data;
    draw();
    aoMudar();
  };
  draw();
  void recarregar();

  caixa.addEventListener('submit', async (e) => {
    e.preventDefault();
    const inp = caixa.querySelector<HTMLInputElement>('[data-am-form] input');
    const nick = inp?.value.trim();
    if (!inp || !nick) return;
    const r = await addFriend(nick);
    if (!r.ok) {
      aviso = erro(r);
      return draw();
    }
    inp.value = '';
    aviso = r.data.status === 'accepted' ? `Você e ${esc(r.data.nickname)} agora são amigos.` : `Pedido enviado para ${esc(r.data.nickname)}.`;
    await recarregar();
  });
  caixa.addEventListener('click', async (e) => {
    const alvo = e.target as HTMLElement;
    // Abrir o perfil de alguém fecha o modal.
    if (alvo.closest('[data-am-perfil]')) return fechar();
    const b = alvo.closest<HTMLButtonElement>('button');
    if (!b) return;
    if ('amLink' in b.dataset) {
      const r = await copiarLinkDeConvite(esc);
      if (r) {
        aviso = r;
        draw();
      } else marcarCopiado(b);
      return;
    }
    const nick = b.dataset.amRemover;
    if (!nick) return;
    if ('amConfirma' in b.dataset && !(await confirmar(`Desfazer a amizade com “${nick}”?`, { ok: 'Desfazer', perigo: true }))) return;
    b.disabled = true;
    const r = await removeFriend(nick);
    aviso = r.ok ? '' : erro(r);
    await recarregar();
  });
}
