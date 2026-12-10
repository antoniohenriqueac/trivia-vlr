import { formatPoints } from '../game/scoring';
import { acceptFriend, addFriend, getFriends, removeFriend, type Friend, type FriendsList } from '../online/friends';
import { avatarHtml, emblemaHtml, hrefPerfil, nomeLiga, type RankedMe } from '../online/ranked';
import { confirmar } from './confirmar';
import { esc } from './html';

/**
 * Aba Amigos do competitivo: adicionar pelo apelido, responder aos pedidos recebidos e a
 * classificação entre amigos (você no meio deles), do nível mais alto para o mais baixo.
 */

/** Posição na escada inteira, para ordenar (sem liga fica no fim). */
const nivel = (league: number | null, division: number | null | undefined) => (league === null ? -1 : league * 3 + (division ?? 1) - 1);

/** Você e os amigos, na ordem da classificação: nível, depois pontos da semana, depois apelido. */
export function classificacaoAmigos(l: FriendsList, eu: { nickname: string; avatar?: string | null; league: number | null; division?: number | null; weekPoints: number }): (Friend & { me: boolean })[] {
  const meu: Friend & { me: boolean } = { nickname: eu.nickname, avatar: eu.avatar ?? null, league: eu.league, division: eu.division ?? null, rating: null, games: 0, wins: 0, weekPoints: eu.weekPoints, me: true };
  return [...l.friends.map((f) => ({ ...f, me: false })), meu].sort(
    (a, b) => nivel(b.league, b.division) - nivel(a.league, a.division) || b.weekPoints - a.weekPoints || a.nickname.localeCompare(b.nickname),
  );
}

export function amigosHtml(l: FriendsList | 'erro' | null, m: RankedMe, nick: string, aviso = ''): string {
  if (l === null) return '<p class="muted">Carregando os seus amigos…</p>';
  if (l === 'erro') return `<p class="muted">Não deu para carregar os amigos agora.</p><button class="btn" data-act="rk-aba-retry">Tentar de novo</button>`;
  const jogador = (f: Friend) => `<a class="rk-jog" href="${hrefPerfil(f.nickname)}">${avatarHtml(f.avatar, f.nickname)}<span>${esc(f.nickname)}</span></a>`;
  const pedidos = l.incoming.length
    ? `<div class="rk-amigos-pedidos"><h3>Pedidos de amizade <span class="rk-conta">${l.incoming.length}</span></h3>
        <ul>${l.incoming
          .map(
            (f) => `<li>${jogador(f)}<span class="rk-amigos-acoes"><button type="button" class="btn small primary" data-amigo-aceitar="${esc(f.nickname)}">Aceitar</button>
              <button type="button" class="btn small" data-amigo-remover="${esc(f.nickname)}">Recusar</button></span></li>`,
          )
          .join('')}</ul></div>`
    : '';
  const linhas = classificacaoAmigos(l, { nickname: nick, avatar: m.avatar, league: m.league, division: m.division, weekPoints: m.entry?.points ?? 0 })
    .map(
      (f, i) => `<tr class="${f.me ? 'rk-eu' : ''}">
        <td class="rk-pos">${i + 1}º</td>
        <td class="rk-nick">${jogador(f)}${f.me ? ' <span class="you">você</span>' : ''}</td>
        <td class="rk-num rk-liga-col" title="${esc(nomeLiga(f.league, f.division))}">${emblemaHtml(f.league, '', f.division)}</td>
        <td class="rk-num"><b>${formatPoints(f.weekPoints)}</b></td>
        <td class="rk-num rk-amigos-x">${f.me ? '' : `<button type="button" class="link-btn" data-amigo-remover="${esc(f.nickname)}" data-amigo-confirma="1" aria-label="Desfazer a amizade com ${esc(f.nickname)}" title="Desfazer a amizade">×</button>`}</td></tr>`,
    )
    .join('');
  const tabela = l.friends.length
    ? `<div class="rk-tabela-wrap rk-rolagem"><table class="rk-tabela"><thead><tr><th>#</th><th>Jogador</th><th class="rk-num">Nível</th><th class="rk-num" title="Pontos nesta semana">Pontos</th><th></th></tr></thead>
        <tbody>${linhas}</tbody></table></div>`
    : '<p class="muted rk-vazia">Você ainda não tem amigos aqui. Adicione pelo apelido, ou abra o perfil de alguém do seu grupo.</p>';
  const enviados = l.outgoing.length
    ? `<p class="fine rk-amigos-enviados">Esperando resposta: ${l.outgoing
        .map((f) => `<span>${esc(f.nickname)} <button type="button" class="link-btn" data-amigo-remover="${esc(f.nickname)}" title="Cancelar o pedido" aria-label="Cancelar o pedido a ${esc(f.nickname)}">×</button></span>`)
        .join('')}</p>`
    : '';
  return `<div class="rk-aba-topo"><h2>Amigos</h2><span>${l.friends.length} de ${l.max}</span></div>
    <form class="rk-amigos-form" data-amigo-form>
      <input name="nickname" type="text" minlength="3" maxlength="20" placeholder="Apelido do amigo" aria-label="Apelido do amigo" autocomplete="off" autocapitalize="off" spellcheck="false" required />
      <button class="btn primary" type="submit">Adicionar</button>
    </form>
    <p class="feedback rk-amigos-fb" role="status" data-amigo-fb>${aviso}</p>
    ${pedidos}${tabela}${enviados}`;
}

/**
 * Liga os botões da aba. `mudou` recebe a lista nova (ou um aviso para mostrar junto) e redesenha.
 */
export function wireAmigos(el: HTMLElement, vivo: () => boolean, mudou: (l: FriendsList | null, aviso?: string) => void) {
  const fb = el.querySelector<HTMLElement>('[data-amigo-fb]');
  const erro = (r: { status: number; error: string }) => {
    if (fb) fb.innerHTML = `<span class="bad">${esc(r.status === 0 ? 'Sem conexão com o servidor agora.' : r.error.charAt(0).toUpperCase() + r.error.slice(1) + '.')}</span>`;
  };
  const recarregar = async (aviso = '') => {
    const r = await getFriends();
    if (vivo()) mudou(r.ok ? r.data : null, aviso);
  };
  const form = el.querySelector<HTMLFormElement>('[data-amigo-form]');
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const nick = String(new FormData(form).get('nickname') ?? '').trim();
    if (!nick) return;
    const btn = form.querySelector<HTMLButtonElement>('button')!;
    btn.disabled = true;
    const r = await addFriend(nick);
    if (!vivo()) return;
    btn.disabled = false;
    if (!r.ok) return erro(r);
    await recarregar(r.data.status === 'accepted' ? `Você e ${esc(r.data.nickname)} agora são amigos.` : `Pedido enviado para ${esc(r.data.nickname)}.`);
  });
  el.querySelectorAll<HTMLButtonElement>('[data-amigo-aceitar]').forEach((b) =>
    b.addEventListener('click', async () => {
      b.disabled = true;
      const r = await acceptFriend(b.dataset.amigoAceitar!);
      if (!vivo()) return;
      if (!r.ok) erro(r);
      await recarregar(r.ok ? `Você e ${esc(r.data.nickname)} agora são amigos.` : '');
    }),
  );
  el.querySelectorAll<HTMLButtonElement>('[data-amigo-remover]').forEach((b) =>
    b.addEventListener('click', async () => {
      const nick = b.dataset.amigoRemover!;
      if (b.dataset.amigoConfirma && !(await confirmar(`Desfazer a amizade com “${nick}”?`, { ok: 'Desfazer', perigo: true }))) return;
      if (!vivo()) return;
      b.disabled = true;
      const r = await removeFriend(nick);
      if (!vivo()) return;
      if (!r.ok) return erro(r);
      await recarregar();
    }),
  );
}
