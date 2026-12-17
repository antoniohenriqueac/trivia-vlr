import { SEMPRE, adminAct, getAdminUser, getAdminUsers, hrefAdminUser, type AcaoAdmin, type AdminLogRow, type AdminUser, type AdminUserRow, type AdminUsersList } from '../online/admin';
import { avatarHtml, emblemaHtml, fmtQuando, hrefPerfil, nomeLiga } from '../online/ranked';
import { fmtAte } from './admin-denuncias';
import { confirmar } from './confirmar';
import { esc } from './html';

/**
 * #/admin/usuarios — só o dono: procurar qualquer conta, ver quem está punido e as contas novas.
 * #/admin/usuarios/<apelido> — a ficha da conta, com as ações: banir do site,
 * suspender do competitivo, trocar o apelido, tirar a foto e zerar as diárias ou o competitivo.
 */

const ate = (ms: number) => (ms >= SEMPRE ? 'para sempre' : `até ${fmtAte(ms)}`);

/** As etiquetas de punição de uma conta. */
export function punicoesHtml(u: Pick<AdminUserRow, 'bannedUntil' | 'suspendedUntil'>): string {
  const t: string[] = [];
  if (u.bannedUntil) t.push(`<span class="adm-tag adm-tag-ban">⛔ Banido ${esc(ate(u.bannedUntil))}</span>`);
  if (u.suspendedUntil) t.push(`<span class="adm-tag">🚫 Suspenso do competitivo ${esc(ate(u.suspendedUntil))}</span>`);
  return t.join('');
}

const ROTULO_ACAO: Record<string, string> = {
  ban: '⛔ Baniu do site',
  unban: 'Tirou o banimento',
  // Silêncio no chat: não existe mais (só o banimento); os rótulos ficam para o registro antigo.
  mute: '🔇 Silenciou no chat',
  unmute: 'Tirou o silêncio',
  suspend: '🚫 Suspendeu do competitivo',
  unsuspend: 'Tirou a suspensão',
  rename: '✏️ Trocou o apelido',
  'clear-avatar': 'Tirou a foto e a borda',
  'chat-free': '💬 Liberou o chat sem vínculo',
  'chat-unfree': 'Tirou a liberação do chat',
  'unlock-all': '🎁 Liberou todas as skins e o passe',
  'lock-all': 'Tirou a liberação de tudo',
  'reset-daily': '🧨 Zerou as diárias',
  'reset-ranked': '🧨 Zerou o competitivo',
  'grant-skin': '🎁 Liberou skin exclusiva',
  'revoke-skin': 'Tirou skin exclusiva',
  'report-judge': '🚩 Julgou denúncia',
  'chat-report-resolve': '🚩 Arquivou denúncia',
};

/** O registro das ações do dono. `comConta`: mostra de quem foi a conta (na ficha ela já é o assunto). */
export function registroHtml(log: AdminLogRow[] | undefined, comConta: boolean, now = Date.now()): string {
  if (!log) return '';
  const titulo = `<h2>📜 Registro das ações${comConta ? '' : ' nesta conta'}</h2>`;
  if (!log.length) return `${titulo}<p class="muted">Nenhuma ação registrada ainda.</p>`;
  return `${titulo}<ul class="adm-papo-lista adm-log">${log
    .map((l) => {
      // Quem trocou de apelido depois aparece com o nome de agora, e o da época entre parênteses.
      const conta = l.target ?? l.targetThen;
      const eraOutro = l.target && l.targetThen && l.target !== l.targetThen && l.action !== 'rename' ? ` <span class="muted">(na época, ${esc(l.targetThen)})</span>` : '';
      return `<li class="adm-papo-item"><b>${esc(ROTULO_ACAO[l.action] ?? l.action)}</b>${
        comConta && conta ? ` · ${l.target ? `<a href="${hrefAdminUser(l.target)}">${esc(conta)}</a>` : esc(conta)}${eraOutro}` : ''
      }${l.detail ? ` · ${esc(l.detail)}` : ''} <span class="muted">· ${esc(fmtAte(l.at))} (${esc(fmtQuando(l.at, now))}) · por ${esc(l.admin)}</span></li>`;
    })
    .join('')}</ul>`;
}

function linhasHtml(rows: AdminUserRow[], vazio: string, now: number): string {
  if (!rows.length) return `<p class="muted">${esc(vazio)}</p>`;
  return `<ul class="adm-papo-lista">${rows
    .map(
      (u) => `<li class="adm-papo-item"><a class="adm-user-linha" href="${hrefAdminUser(u.nickname)}">
        ${avatarHtml(u.avatar, u.nickname)}<b>${esc(u.nickname)}</b>${u.league === null ? '' : emblemaHtml(u.league, 'adm-user-liga', u.division)}
        <span class="muted">conta criada ${esc(fmtQuando(u.createdAt, now))}</span>${punicoesHtml(u)}</a></li>`,
    )
    .join('')}</ul>`;
}

export function listaUsuariosHtml(d: AdminUsersList | null, erro = '', now = Date.now()): string {
  if (erro) return `<p class="muted">${esc(erro)}</p>`;
  if (!d) return '<p class="muted">Carregando…</p>';
  if ('found' in d) return `<h2>Resultado da busca</h2>${linhasHtml(d.found, 'Nenhuma conta com esse começo de apelido.', now)}`;
  return `<h2>⛔ Punidos agora</h2>${linhasHtml(d.punished, 'Ninguém banido ou suspenso.', now)}
    ${d.unlocked ? `<h2>🎁 Com tudo liberado</h2><p class="muted">Contas com todas as skins e o passe, como a sua. Para liberar outra, busque o apelido acima e abra a ficha.</p>${linhasHtml(d.unlocked, 'Nenhuma conta com tudo liberado.', now)}` : ''}
    <h2>🆕 Contas mais novas</h2>${linhasHtml(d.recent, 'Nenhuma conta ainda.', now)}
    ${registroHtml(d.log, true, now)}`;
}

const ROTULO_LOGIN: Record<string, string> = { discord: 'Discord', google: 'Google' };
const PRAZOS: [number, string][] = [
  [1, '1 dia'],
  [7, '7 dias'],
  [30, '30 dias'],
  [0, 'para sempre'],
];
const opcoesPrazo = (comSempre: boolean) =>
  PRAZOS.filter(([d]) => comSempre || d > 0)
    .map(([d, r]) => `<option value="${d}"${d === 7 ? ' selected' : ''}>${r}</option>`)
    .join('');

/** Um bloco de punição: em vigor (com o botão de desfazer) ou o formulário para aplicar. */
function punicaoHtml(o: { titulo: string; explica: string; ate: number | null; aplicar: AcaoAdmin; desfazer: AcaoAdmin; verbo: string; desfazerRotulo: string; sempre: boolean; bloqueado: boolean }): string {
  const corpo = o.bloqueado
    ? '<p class="muted">Não vale para a conta do dono.</p>'
    : o.ate
      ? `<p><b>Em vigor ${esc(ate(o.ate))}.</b></p><button type="button" class="btn small" data-adm-acao="${o.desfazer}">${o.desfazerRotulo}</button>`
      : `<div class="adm-papo-acoes"><select data-adm-dias="${o.aplicar}" aria-label="Prazo">${opcoesPrazo(o.sempre)}</select>
           <button type="button" class="btn small primary" data-adm-acao="${o.aplicar}">${o.verbo}</button></div>`;
  return `<section class="adm-user-bloco"><h3>${o.titulo}</h3><p class="muted">${o.explica}</p>${corpo}</section>`;
}

export function fichaHtml(u: AdminUser | null, erro = '', now = Date.now(), log?: AdminLogRow[]): string {
  const voltar = '<p><a class="link-btn" href="#/admin/usuarios">← Todos os usuários</a></p>';
  if (erro) return `${voltar}<p class="muted">${esc(erro)}</p>`;
  if (!u) return `${voltar}<p class="muted">Carregando…</p>`;
  const logins = [u.hasPassword ? 'senha' : '', u.hasEmail ? 'e-mail' : '', ...u.links.map((l) => `${ROTULO_LOGIN[l.provider] ?? l.provider}${l.name ? ` (${l.name})` : ''}`)].filter(Boolean);
  const r = u.ranked;
  return `${voltar}
    <div class="adm-user-topo">${avatarHtml(u.avatar, u.nickname, 'adm-user-foto')}
      <div><h2>${esc(u.nickname)}${u.owner ? ' <span class="papo-selo">dono</span>' : ''}</h2>
        <p class="muted">Conta criada ${esc(fmtQuando(u.createdAt, now))} · <a href="${hrefPerfil(u.nickname)}">ver o perfil público</a></p>
        <p>${punicoesHtml(u) || '<span class="muted">Sem punição em vigor.</span>'}</p></div></div>
    <dl class="adm-user-dados">
      <div><dt>Formas de entrar</dt><dd>${logins.length ? esc(logins.join(', ')) : 'só a chave deste aparelho'}</dd></div>
      <div><dt>Competitivo</dt><dd>${esc(nomeLiga(r.league, r.division))}${r.rating === null ? '' : ` · rating ${r.rating}`} · ${r.games} partida${r.games === 1 ? '' : 's'} (${r.wins}V ${r.losses}D)</dd></div>
      <div><dt>Diárias</dt><dd>${u.daily.results} resultado${u.daily.results === 1 ? '' : 's'} em ${u.daily.days} dia${u.daily.days === 1 ? '' : 's'}${u.daily.lastAt ? ` · último ${esc(fmtQuando(u.daily.lastAt, now))}` : ''}</dd></div>
      <div><dt>Denúncias recebidas</dt><dd>${u.reports.chat} no chat · ${u.reports.ranked} no competitivo</dd></div>
    </dl>
    <div class="adm-user-grade">
      ${punicaoHtml({ titulo: '⛔ Banir do site', explica: 'A conta continua vendo o site, mas não joga, não escreve no chat, não entra em fila nem em sala, e some dos rankings e da busca.', ate: u.bannedUntil, aplicar: 'ban', desfazer: 'unban', verbo: 'Banir', desfazerRotulo: 'Tirar o banimento', sempre: true, bloqueado: u.owner })}
      ${punicaoHtml({ titulo: '🚫 Suspender do competitivo', explica: 'Não entra na fila do competitivo. O resto do site continua liberado.', ate: u.suspendedUntil, aplicar: 'suspend', desfazer: 'unsuspend', verbo: 'Suspender', desfazerRotulo: 'Tirar a suspensão', sempre: false, bloqueado: u.owner })}
      <section class="adm-user-bloco"><h3>✏️ Editar a conta</h3>
        ${
          u.owner
            ? ''
            : `<form class="adm-papo-acoes" data-adm-renomear><input type="text" name="apelido" maxlength="20" placeholder="Novo apelido" aria-label="Novo apelido" autocomplete="off" />
          <button type="submit" class="btn small">Trocar o apelido</button></form>`
        }
        <div class="adm-papo-acoes"><button type="button" class="btn small" data-adm-acao="clear-avatar">Tirar a foto e a borda</button></div></section>
      ${
        u.exclusives?.length
          ? `<section class="adm-user-bloco"><h3>🎁 Skins exclusivas</h3><p class="muted">Avatares de pessoas reais, só para quem você liberar.</p>
        <ul class="adm-skins">${u.exclusives
          .map(
            (x) =>
              `<li><span>${esc(x.name)}${x.extras?.length ? ` <small class="muted">+ ${esc(x.extras.map((e) => `dança “${e}”`).join(', '))}</small>` : ''}${x.granted ? ' <b>· liberada</b>' : ''}</span>${
                x.granted
                  ? `<button type="button" class="btn small" data-adm-acao="revoke-skin" data-adm-skin="${esc(x.id)}">Tirar</button>`
                  : `<button type="button" class="btn small primary" data-adm-acao="grant-skin" data-adm-skin="${esc(x.id)}">Liberar</button>`
              }</li>`,
          )
          .join('')}</ul></section>`
          : ''
      }
      <section class="adm-user-bloco"><h3>📷 Foto enviada</h3>
        ${
          u.upload
            ? `<p class="adm-user-foto"><img src="${esc(u.upload)}" alt="Foto enviada por ${esc(u.nickname)}" width="96" height="96" loading="lazy" referrerpolicy="no-referrer" /></p>`
            : '<p class="muted">Não enviou foto.</p>'
        }
        <p class="muted">${u.uploadBlocked ? '<b>Envio de foto bloqueado.</b>' : 'Pode enviar foto (até 5 trocas por dia).'}</p>
        <div class="adm-papo-acoes">${u.upload ? '<button type="button" class="btn small" data-adm-acao="remove-upload">Apagar a foto enviada</button>' : ''}${
          u.uploadBlocked
            ? '<button type="button" class="btn small" data-adm-acao="unblock-upload">Liberar envio de foto</button>'
            : u.owner
              ? ''
              : '<button type="button" class="btn small" data-adm-acao="block-upload">Bloquear envio de foto</button>'
        }</div></section>
      <section class="adm-user-bloco"><h3>💬 Chat</h3>
        <p class="muted">${u.chatFree ? '<b>Chat liberado sem vínculo.</b> A conta escreve no chat mesmo sem Discord ou Google.' : u.links.length || u.owner ? 'Já pode escrever no chat.' : 'Sem Discord ou Google vinculado: só lê o chat.'}</p>
        <div class="adm-papo-acoes">${
          u.chatFree
            ? '<button type="button" class="btn small" data-adm-acao="chat-unfree">Tirar a liberação do chat</button>'
            : u.owner
              ? ''
              : '<button type="button" class="btn small" data-adm-acao="chat-free">Liberar o chat sem vínculo</button>'
        }</div></section>
      <section class="adm-user-bloco"><h3>🎁 Tudo liberado</h3>
        <p class="muted">${u.owner ? 'O dono já tem tudo.' : u.allUnlocked ? '<b>Tudo liberado.</b> A conta tem todas as skins e todos os prêmios do passe, sem precisar das missões.' : 'A conta só tem as skins e os prêmios do passe que ganhou.'}</p>
        <div class="adm-papo-acoes">${
          u.owner
            ? ''
            : u.allUnlocked
              ? '<button type="button" class="btn small" data-adm-acao="lock-all">Tirar a liberação de tudo</button>'
              : '<button type="button" class="btn small" data-adm-acao="unlock-all">Liberar todas as skins e o passe</button>'
        }</div></section>
      <section class="adm-user-bloco adm-user-perigo"><h3>🧨 Zerar pontos</h3><p class="muted">Não tem como desfazer.</p>
        <div class="adm-papo-acoes"><button type="button" class="btn small" data-adm-acao="reset-daily">Zerar as diárias</button>
          <button type="button" class="btn small" data-adm-acao="reset-ranked">Zerar o competitivo</button></div></section>
    </div>
    <p class="muted" data-adm-fb role="status"></p>
    ${registroHtml(log, false, now)}`;
}

/** O que cada ação destrutiva pergunta antes de valer. */
const CONFIRMA: Partial<Record<AcaoAdmin, (nick: string) => { msg: string; ok: string }>> = {
  ban: (n) => ({ msg: `Banir “${n}” do site? A conta para de jogar e de escrever, e some dos rankings.`, ok: 'Banir' }),
  'clear-avatar': (n) => ({ msg: `Tirar a foto (inclusive a enviada), o avatar e a borda de “${n}”?`, ok: 'Tirar' }),
  'remove-upload': (n) => ({ msg: `Apagar a foto que “${n}” enviou? Ela some do site na hora.`, ok: 'Apagar' }),
  'block-upload': (n) => ({ msg: `Bloquear “${n}” de enviar foto? A foto atual continua até você apagar.`, ok: 'Bloquear' }),
  'reset-daily': (n) => ({ msg: `Apagar TODOS os resultados das diárias de “${n}”? Os pontos dela nos rankings somem. Não tem como desfazer.`, ok: 'Zerar as diárias' }),
  'reset-ranked': (n) => ({ msg: `Zerar o competitivo de “${n}”? Rating, vitórias, liga e os pontos desta semana voltam ao começo (ela refaz a colocação). Não tem como desfazer.`, ok: 'Zerar o competitivo' }),
};

export function mountAdminUsuariosPage(el: HTMLElement, nick?: string): () => void {
  let alive = true;
  let timer: number | undefined;
  let vez = 0;
  let user: AdminUser | null = null;
  let log: AdminLogRow[] | undefined;

  // ------------------------------------------------------------ lista
  async function carregarLista(q: string) {
    const minha = ++vez;
    const r = await getAdminUsers(q.trim().length >= 2 ? q.trim() : '');
    if (!alive || minha !== vez) return;
    const alvo = el.querySelector<HTMLElement>('[data-adm-lista]');
    if (alvo) alvo.innerHTML = r.ok ? listaUsuariosHtml(r.data) : listaUsuariosHtml(null, r.status === 0 ? 'Sem conexão com o servidor agora.' : r.error);
  }
  const digitou = (e: Event) => {
    const campo = e.target as HTMLInputElement;
    if (!campo.matches('[data-adm-busca]')) return;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void carregarLista(campo.value), 250);
  };

  // ------------------------------------------------------------ ficha
  const pintar = (erro = '') => {
    el.innerHTML = `<section class="adm-papo adm-user">${fichaHtml(user, erro, Date.now(), log)}</section>`;
  };
  const avisar = (t: string) => {
    const fb = el.querySelector('[data-adm-fb]');
    if (fb) fb.textContent = t;
  };
  async function agir(acao: AcaoAdmin, extra: { days?: number; newNickname?: string; skin?: string } = {}) {
    if (!user) return;
    const pergunta = CONFIRMA[acao]?.(user.nickname);
    if (pergunta && !(await confirmar(pergunta.msg, { ok: pergunta.ok, perigo: true }))) return;
    if (!alive) return;
    const r = await adminAct(user.nickname, acao, extra);
    if (!alive) return;
    if (!r.ok) return avisar(r.status === 0 ? 'Sem conexão com o servidor agora.' : r.error);
    const trocouNome = r.data.user.nickname !== user.nickname;
    user = r.data.user;
    log = r.data.log;
    // O endereço da ficha leva o apelido: com o nome novo, a página reabre no endereço certo.
    if (trocouNome) return void (location.hash = hrefAdminUser(user.nickname));
    pintar();
    avisar('Feito.');
  }
  const clique = (e: Event) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-adm-acao]');
    if (!b) return;
    const acao = b.dataset.admAcao as AcaoAdmin;
    const dias = el.querySelector<HTMLSelectElement>(`[data-adm-dias="${acao}"]`);
    void agir(acao, dias ? { days: Number(dias.value) } : b.dataset.admSkin ? { skin: b.dataset.admSkin } : {});
  };
  const enviou = (e: Event) => {
    const f = (e.target as HTMLElement).closest<HTMLFormElement>('[data-adm-renomear]');
    if (!f) return;
    e.preventDefault();
    const novo = (f.elements.namedItem('apelido') as HTMLInputElement).value.trim();
    if (novo) void agir('rename', { newNickname: novo });
  };

  if (nick) {
    el.addEventListener('click', clique);
    el.addEventListener('submit', enviou);
    pintar();
    void getAdminUser(nick).then((r) => {
      if (!alive) return;
      user = r.ok ? r.data.user : null;
      log = r.ok ? r.data.log : undefined;
      pintar(r.ok ? '' : r.status === 0 ? 'Sem conexão com o servidor agora.' : r.error);
    });
  } else {
    el.innerHTML = `<section class="adm-papo adm-user"><h2>👥 Usuários</h2>
      <input type="search" class="adm-user-busca" data-adm-busca placeholder="Procurar pelo começo do apelido…" aria-label="Procurar conta pelo apelido" autocomplete="off" />
      <div data-adm-lista>${listaUsuariosHtml(null)}</div></section>`;
    el.addEventListener('input', digitou);
    void carregarLista('');
  }
  return () => {
    alive = false;
    window.clearTimeout(timer);
    el.removeEventListener('click', clique);
    el.removeEventListener('submit', enviou);
    el.removeEventListener('input', digitou);
  };
}
