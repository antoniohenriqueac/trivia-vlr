import { ACCOUNT_EVENT, getAccount, onlineEnabled } from '../online/api';
import {
  acceptFriend,
  dismissInvite,
  getFriends,
  inviteFriend,
  mensagensNovas,
  ordemDaBarra,
  pingPresence,
  removeFriend,
  setAcceptRequests,
  type EstadoPresenca,
  type Friend,
  type FriendsList,
} from '../online/friends';
import { ESCOLHAS_MAPAS_1X1, lerOpcoesMapas1x1 } from '../game/mapas';
import { escolhasDuelo, lerOpcoesDuelo, type OpcoesSala } from '../game/duelo';
import { isOwner } from './numeros';
import { LIVE_MODES, LIVE_MODE_EMOJI, LIVE_MODE_LABEL, createRoom, isLiveMode, rotuloModo, type LiveMode, type RoomSocket } from '../online/live';
import { CONVITE_EVENT } from '../online/convite';
import { conectarAvisos, type Aviso } from '../online/avisos';
import { avatarHtml, emblemaHtml, fmtQuando, hrefPerfil } from '../online/ranked';
import { confirmar } from './confirmar';
import { createDuplasRoom } from './duplas';
import { abrirAmigosModal } from './amigos-modal';
import { abrirConversa, type Conversa } from './amigos-conversa';
import { esc } from './html';
import { ligarSomDoAviso, somDoAviso, tocar } from './som';

/**
 * Barra de amigos, no site todo: quem está online (e o que está fazendo), pedidos de amizade, convites
 * para um 1x1 e o botão de chamar um amigo para jogar. É uma janela pequena no canto de baixo, à direita,
 * por cima do site (como o chat, que fica à esquerda): em tela larga começa aberta; minimizada, vira um botão.
 * Também é ela que bate a presença do jogador enquanto o site está aberto.
 */

const CHAVE = 'triviavlr:amigos-janela';
/** Acima desta largura a janela começa aberta (no celular ela cobre boa parte da tela: lá começa minimizada). */
export const LARGURA_ABERTA = 901;
/**
 * De quanto em quanto tempo a lista é conferida (cada conferida é uma leitura no banco, de todo mundo
 * com o site aberto): com a janela aberta, o jogador está olhando; minimizada, basta chegar a tempo
 * de mostrar um convite (que vale 3 min) ou um pedido. Abrir a janela ou voltar para a aba confere na hora.
 */
const LISTA_ABERTA_MS = 30_000;
const LISTA_MINIMIZADA_MS = 45_000;

const ROTULO_ESTADO: Record<EstadoPresenca, string> = { online: 'online', fila: 'na fila do competitivo', partida: 'em partida' };

let estado: EstadoPresenca = 'online';
let salaAtual: string | null = null;
let rankedAtual = false;
let bater: (() => void) | null = null;
/** O que o jogador está fazendo agora (a rota e a fila do competitivo avisam). */
/** `sala`: o código da sala do Duelo de Mapas em jogo (os amigos podem assistir). `ranked`: a partida é do competitivo
 *  (só entra na contagem dos números do dono; os amigos veem "em partida" do mesmo jeito). */
export function setEstadoPresenca(e: EstadoPresenca, sala: string | null = null, ranked = false) {
  ranked = e === 'partida' && ranked;
  if (e === estado && sala === salaAtual && ranked === rankedAtual) return;
  estado = e;
  salaAtual = sala;
  rankedAtual = ranked;
  if (typeof document !== 'undefined') document.body.classList.toggle('ab-jogando', e === 'partida');
  bater?.();
}

/** Texto embaixo do apelido: o que o amigo faz agora, ou quando foi visto. */
export function statusAmigo(f: Friend, now = Date.now()): string {
  if (f.online) return ROTULO_ESTADO[f.state ?? 'online'] ?? 'online';
  return f.lastSeen ? `visto ${fmtQuando(f.lastSeen, now)}` : 'offline';
}

/** O que diferencia cada jogo no cartão de chamar (uma linha curta embaixo do nome). */
const DICA_JOGO: Partial<Record<LiveMode, string>> = { mapas: 'pontos · fotos ou callouts', duelo: 'vida e dano, como no competitivo' };

/** Mapas: fotos ou callouts, e o nível (um clique já cria a sala). */
function escolhaMapasHtml(para: string): string {
  const grupo = (v: 'foto' | 'nome', titulo: string) =>
    `<p class="ab-jogos-tit">${titulo}</p>${ESCOLHAS_MAPAS_1X1.filter((e) => e.variante === v)
      .map((e) => `<button type="button" class="btn small" data-ab-jogo="mapas" data-ab-var="${e.variante}" data-ab-dif="${e.dificuldade}" data-ab-para="${esc(para)}"><b>${esc(e.nome)}</b> <small>${esc(e.desc)}</small></button>`)
      .join('')}`;
  return `<div class="ab-jogos" role="group" aria-label="Mapas com ${esc(para)}: fotos ou callouts, e qual nível?">
      ${grupo('foto', '📷 Fotos')}${grupo('nome', '🏷️ Callouts')}
      <button type="button" class="btn small ghost" data-ab-voltar>← Outros jogos</button></div>`;
}

/** Duelo: misturado (como no competitivo), só fotos ou só callouts. */
function escolhaDueloHtml(para: string): string {
  return `<div class="ab-jogos" role="group" aria-label="Mapas sem classificação com ${esc(para)}: fotos, callouts ou os dois?">
      <p class="ab-jogos-tit">💥 Sem classificação (igual ao competitivo, sem valer rating): o que aparece?</p>${escolhasDuelo(isOwner()).map(
        (e) => `<button type="button" class="btn small" data-ab-jogo="duelo" data-ab-tipo="${e.tipo}" data-ab-para="${esc(para)}"><b>${esc(e.nome)}</b> <small>${esc(e.desc)}</small></button>`,
      ).join('')}
      <button type="button" class="btn small ghost" data-ab-voltar>← Outros jogos</button></div>`;
}

/**
 * O cartão de chamar um amigo, que abre ao lado da lista (no celular, sobe de baixo): o que vale rating
 * em destaque, em cima; os amistosos em quadradinhos, embaixo. Mapas e Duelo têm uma segunda etapa aqui dentro.
 */
export function chamarHtml(f: Pick<Friend, 'nickname' | 'avatar'>, o: { mapas?: boolean; duelo?: boolean } = {}): string {
  const para = esc(f.nickname);
  const corpo = o.mapas
    ? escolhaMapasHtml(f.nickname)
    : o.duelo
      ? escolhaDueloHtml(f.nickname)
      : `<p class="ab-jogos-tit ab-jogos-comp">🏅 Competitivo <small>vale rating</small></p>
      <button type="button" class="ab-comp" data-ab-fila="${para}"><i aria-hidden="true">👥</i><span class="ab-comp-txt"><b>Fila Duo (2v2)</b><small>vocês dois juntos contra outra dupla da fila</small></span><span class="ab-comp-ir">Entrar na fila</span></button>
      <p class="ab-jogos-tit">🎮 Amistoso <small>só entre vocês, não vale rating</small></p>
      <div class="ab-grade" role="group" aria-label="Jogos amistosos">${LIVE_MODES.map(
        (m) => `<button type="button" class="ab-jogo" data-ab-jogo="${m}" data-ab-para="${para}"><i aria-hidden="true">${LIVE_MODE_EMOJI[m]}</i><b>${esc(LIVE_MODE_LABEL[m])}</b>${DICA_JOGO[m] ? `<small>${esc(DICA_JOGO[m]!)}</small>` : ''}</button>`,
      ).join('')}<button type="button" class="ab-jogo" data-ab-jogo="duplas" data-ab-para="${para}"><i aria-hidden="true">👥</i><b>Sala Duo (2v2)</b><small>vocês dois numa dupla · faltam 2 para a outra</small></button></div>`;
  return `<div class="ab-cartao-topo">${avatarHtml(f.avatar, f.nickname)}<b>Chamar ${para}</b>
      <button type="button" class="ab-x" data-ab-chamar-fechar aria-label="Fechar" title="Fechar">×</button></div>${corpo}`;
}

export type SecaoAmigos = 'online' | 'offline';

export function barraHtml(l: FriendsList | null, o: { chamando?: string | null; aviso?: string; meuNick: string; fechadas?: SecaoAmigos[] }): string {
  const amigos = l ? ordemDaBarra(l.friends) : [];
  const online = amigos.filter((f) => f.online).length;
  const convites = (l?.invites ?? [])
    .map(
      (i) => `<li class="ab-convite">${avatarHtml(i.avatar, i.nickname)}
        <span class="ab-txt"><b>${esc(i.nickname)}</b><small>chamou você para ${esc(i.mode === 'fila2v2' ? 'a fila Duo (2v2)' : i.mode === 'duplas' ? 'Duo (2v2)' : isLiveMode(i.mode) ? LIVE_MODE_LABEL[i.mode] : 'um 1x1')}</small></span>
        <span class="ab-acoes"><button type="button" class="btn small primary" data-ab-entrar="${esc(i.code)}" data-ab-de="${esc(i.nickname)}" data-ab-modo="${i.mode === 'fila2v2' ? 'fila2v2' : i.mode === 'duplas' ? 'duplas' : '1x1'}">Entrar</button>
          <button type="button" class="ab-x" data-ab-dispensar="${esc(i.nickname)}" aria-label="Dispensar o convite de ${esc(i.nickname)}">×</button></span></li>`,
    )
    .join('');
  const pedidos = (l?.incoming ?? [])
    .map(
      (f) => `<li class="ab-pedido">${avatarHtml(f.avatar, f.nickname)}
        <span class="ab-txt"><b>${esc(f.nickname)}</b><small>quer ser seu amigo</small></span>
        <span class="ab-acoes"><button type="button" class="btn small primary" data-ab-aceitar="${esc(f.nickname)}">Aceitar</button>
          <button type="button" class="ab-x" data-ab-recusar="${esc(f.nickname)}" aria-label="Recusar o pedido de ${esc(f.nickname)}">×</button></span></li>`,
    )
    .join('');
  const linha = (f: Friend) => {
    return `<li class="ab-amigo${f.online ? ' ab-online' : ''}${f.unread ? ' ab-com-nova' : ''}${o.chamando === f.nickname ? ' ab-chamando' : ''}"${o.chamando === f.nickname ? ' data-ab-linha-chamando' : ''}>
        <a class="ab-foto" href="${hrefPerfil(f.nickname)}" title="Ver o perfil de ${esc(f.nickname)}">${avatarHtml(f.avatar, f.nickname)}<i class="ab-ponto" aria-hidden="true"></i></a>
        <span class="ab-txt"><b>${esc(f.nickname)}</b><small>${esc(statusAmigo(f))}</small></span>
        ${f.league === null ? '' : emblemaHtml(f.league, 'ab-liga', f.division)}
        <button type="button" class="ab-x ab-papo${f.unread ? ' ab-papo-nova' : ''}" data-ab-papo="${esc(f.nickname)}" aria-label="Conversar com ${esc(f.nickname)}${f.unread ? ` (${f.unread} mensage${f.unread === 1 ? 'm nova' : 'ns novas'})` : ''}" title="Conversar com ${esc(f.nickname)}"><svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.500h16v10.500H10.500L6 20v-4H4z"/></svg>${f.unread ? `<i class="ab-pil-aviso">${f.unread}</i>` : ''}</button>
        ${
          f.online && f.state === 'partida' && f.room && /^[A-Z0-9]{6}$/.test(f.room)
            ? `<a class="btn small ab-chamar ab-assistir" href="#/assistir/${f.room}" title="Assistir à partida de ${esc(f.nickname)}">👁 Assistir</a>`
            : f.online
              ? `<button type="button" class="btn small ab-chamar" data-ab-chamar="${esc(f.nickname)}" aria-haspopup="dialog" aria-expanded="${o.chamando === f.nickname}">Chamar</button>`
              : ''
        }
        <button type="button" class="ab-x ab-desfazer" data-ab-desfazer="${esc(f.nickname)}" aria-label="Desfazer a amizade com ${esc(f.nickname)}" title="Desfazer a amizade">×</button></li>`;
  };
  // Online e offline em seções separadas, cada uma com o seu contador.
  // O título de cada seção é um botão: clicar recolhe ou mostra a lista dela. Recolhida, avisa se há mensagem nova lá dentro.
  const secao = (id: SecaoAmigos, titulo: string, fs: Friend[], vazio: string, cls = '') => {
    const fechada = !!o.fechadas?.includes(id);
    const novas = fs.reduce((n, f) => n + (f.unread ?? 0), 0);
    return `<button type="button" class="ab-sec${cls}" data-ab-sec="${id}" aria-expanded="${!fechada}" title="${fechada ? 'Mostrar' : 'Recolher'} os amigos ${id}"><i class="ab-seta" aria-hidden="true">▾</i>${titulo} <span>${fs.length}</span>${fechada && novas ? `<i class="ab-pil-aviso" aria-label="${novas} mensage${novas === 1 ? 'm nova' : 'ns novas'}">${novas}</i>` : ''}</button>${
      fechada ? '' : fs.length ? `<ul class="ab-lista">${fs.map(linha).join('')}</ul>` : `<p class="ab-vazio">${vazio}</p>`
    }`;
  };
  const lista = !l
    ? '<p class="ab-vazio">Carregando…</p>'
    : amigos.length
      ? `${secao('online', 'Online', amigos.filter((f) => f.online), 'Nenhum amigo online', online ? ' ab-tem' : '')}${secao('offline', 'Offline', amigos.filter((f) => !f.online), 'Ninguém offline')}`
      : '<p class="ab-vazio">Você ainda não tem amigos aqui. Adicione pelo apelido (no botão ali em cima) ou convide a galera pelo link: quem abrir já vira seu amigo.</p>';
  return `<div class="ab-topo"><b>Amigos</b>
      <button type="button" class="ab-add" data-ab-gerir aria-haspopup="dialog" aria-label="Adicionar e gerenciar amigos" title="Adicionar e gerenciar amigos"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="9" cy="8" r="3.6"/><path d="M2.5 20c.6-3.6 3.2-5.6 6.5-5.6s5.900 2 6.500 5.600M18.500 7v6M15.500 10h6"/></svg></button>
      <button type="button" class="ab-x" data-ab-fechar aria-label="Minimizar a lista de amigos" title="Minimizar">–</button></div>
    <div class="ab-meio" data-ab-meio>${convites || pedidos ? `<ul class="ab-avisos">${convites}${pedidos}</ul>` : ''}
    ${lista}</div>
    <div class="ab-fim">
      <p class="ab-fb" role="status" data-ab-fb>${o.aviso ?? ''}</p>
      <button type="button" class="btn small ab-link" data-ab-link title="Abre a tela do seu link de convite: quem entrar por ele já vira seu amigo, e as indicações valem bordas.">🎁 Convidar amigo <small>ganhe bordas</small></button>
      ${l ? `<label class="ab-chave" title="Desligado, ninguém consegue te mandar pedido de amizade. Você ainda pode adicionar quem quiser."><input type="checkbox" role="switch" data-ab-receber${l.acceptRequests === false ? '' : ' checked'} /><span>Receber pedidos de amizade</span></label>` : ''}
      <label class="ab-chave" title="Desligado, mensagem privada e pedido de amizade chegam sem o plim."><input type="checkbox" role="switch" data-ab-som="mensagem"${somDoAviso('mensagem') ? ' checked' : ''} /><span>Som de mensagem</span></label>
      <label class="ab-chave" title="Desligado, o convite de partida chega sem tocar."><input type="checkbox" role="switch" data-ab-som="convite"${somDoAviso('convite') ? ' checked' : ''} /><span>Som de convite de partida</span></label>
    </div>`;
}

/**
 * Chegou mensagem privada desde a última conferida? Só quando algum amigo tem mais não lidas que antes,
 * fora o da conversa aberta. Na primeira carga (antes = null) não: o que já estava lá não é novidade.
 */
export function chegouMensagem(antes: Pick<FriendsList, 'friends'> | null, depois: Pick<FriendsList, 'friends'>, aberta: string | null): boolean {
  if (!antes) return false;
  const tinha = new Map(antes.friends.map((f) => [f.nickname, f.unread ?? 0]));
  return depois.friends.some((f) => f.nickname !== aberta && (f.unread ?? 0) > (tinha.get(f.nickname) ?? 0));
}

/** Chegou pedido de amizade novo desde a última conferida? (na primeira carga, não). */
export function chegouPedido(antes: Pick<FriendsList, 'incoming'> | null, depois: Pick<FriendsList, 'incoming'>): boolean {
  if (!antes) return false;
  const tinha = new Set(antes.incoming.map((f) => f.nickname));
  return depois.incoming.some((f) => !tinha.has(f.nickname));
}

export function pilulaHtml(l: FriendsList | null): string {
  const online = l ? l.friends.filter((f) => f.online).length : 0;
  const avisos = (l?.invites?.length ?? 0) + (l?.incoming.length ?? 0) + mensagensNovas(l);
  const ico = '<svg class="pil-ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.4"/><path d="M2.5 19.5c.4-3.6 3-5.6 6.5-5.6s6.1 2 6.5 5.6"/><circle cx="17" cy="9" r="2.6"/><path d="M17.3 13.9c2.400.200 4 1.700 4.3 4.3"/></svg>';
  return `${ico}<span class="pil-txt">Amigos</span>${online ? `<b class="ab-pil-on" title="${online} amigo${online === 1 ? '' : 's'} online"><i aria-hidden="true"></i>${online}<span class="sr-only"> online</span></b>` : ''}${avisos ? `<i class="ab-pil-aviso" aria-label="${avisos} aviso${avisos === 1 ? '' : 's'}">${avisos}</i>` : ''}`;
}

export function iniciarBarraAmigos() {
  if (!onlineEnabled() || typeof document === 'undefined') return;
  const barra = document.createElement('aside');
  barra.id = 'amigos-barra';
  barra.className = 'ab';
  barra.setAttribute('aria-label', 'Amigos');
  const pilula = document.createElement('button');
  pilula.type = 'button';
  pilula.className = 'ab-pilula';
  pilula.setAttribute('aria-controls', 'amigos-barra');
  /** O cartão de chamar: fora da janela (que corta o que passa dela), colado ao lado dela. */
  const cartao = document.createElement('div');
  cartao.className = 'ab-cartao';
  cartao.setAttribute('role', 'dialog');
  cartao.hidden = true;
  document.body.append(barra, pilula, cartao);

  let lista: FriendsList | null = null;
  let chamando: string | null = null;
  /** A conversa aberta com um amigo (toma o lugar da lista na janela). */
  let conversa: Conversa | null = null;
  /** No menu de chamar: o jogador clicou em Mapas e está escolhendo fotos/callouts e o nível. */
  let escolhendoMapas = false;
  let escolhendoDuelo = false;
  let aviso = '';
  /** Seções (online, offline) que o jogador recolheu: fica guardado no navegador. */
  const CHAVE_SECOES = 'triviavlr:amigos-secoes';
  let fechadas: SecaoAmigos[] = [];
  try {
    fechadas = (localStorage.getItem(CHAVE_SECOES) ?? '').split(',').filter((x): x is SecaoAmigos => x === 'online' || x === 'offline');
  } catch {
    /* modo privado */
  }
  let batidaMs = 60_000;
  let tBatida: number | undefined;
  let tLista: number | undefined;
  let conta = getAccount()?.playerId ?? null;
  /** A chave da conta que está batendo presença (para avisar que saiu, mesmo depois de trocar de conta). */
  let chave = getAccount()?.token ?? null;
  const vistos = new Set<string>();

  const preferida = (): boolean => {
    try {
      const v = localStorage.getItem(CHAVE);
      if (v === 'aberta' || v === 'fechada') return v === 'aberta';
    } catch {
      /* modo privado */
    }
    return window.innerWidth >= LARGURA_ABERTA;
  };
  let aberta = preferida();
  const guardar = () => {
    try {
      localStorage.setItem(CHAVE, aberta ? 'aberta' : 'fechada');
    } catch {
      /* modo privado */
    }
  };

  /** Põe o cartão ao lado da linha do amigo (a seta aponta para ela); sem espaço ao lado, ele sobe de baixo. */
  function posicionarCartao() {
    if (cartao.hidden) return;
    const b = barra.getBoundingClientRect();
    const folha = b.left < cartao.offsetWidth + 24;
    cartao.classList.toggle('ab-cartao-folha', folha);
    if (folha) return void cartao.removeAttribute('style');
    const linha = barra.querySelector<HTMLElement>('[data-ab-linha-chamando]')?.getBoundingClientRect();
    const meio = linha ? Math.min(Math.max(linha.top + linha.height / 2, b.top + 20), b.bottom - 20) : b.top + 40;
    const h = cartao.offsetHeight;
    const top = Math.max(12, Math.min(meio - h / 2, window.innerHeight - h - 14));
    cartao.style.top = `${top}px`;
    cartao.style.right = `${window.innerWidth - b.left + 10}px`;
    cartao.style.setProperty('--seta', `${Math.max(16, Math.min(meio - top, h - 16))}px`);
  }
  function drawCartao() {
    const f = chamando && aberta && !conversa && getAccount() ? lista?.friends.find((x) => x.nickname === chamando) : undefined;
    cartao.hidden = !f;
    if (!f) return void (cartao.innerHTML = '');
    cartao.setAttribute('aria-label', `Chamar ${f.nickname} para jogar`);
    // O conteúdo rola dentro de uma caixa própria: a seta do cartão fica do lado de fora e não pode ser cortada.
    cartao.innerHTML = `<div class="ab-cartao-rolo">${chamarHtml(f, { mapas: escolhendoMapas, duelo: escolhendoDuelo })}</div>`;
    posicionarCartao();
  }
  const fecharCartao = () => {
    if (!chamando) return;
    chamando = null;
    escolhendoMapas = escolhendoDuelo = false;
    draw();
  };
  function draw() {
    drawBarra();
    drawCartao();
  }
  function drawBarra() {
    const tem = !!getAccount();
    barra.hidden = !tem || !aberta;
    pilula.hidden = !tem || aberta;
    document.body.classList.toggle('ab-aberta', tem && aberta);
    if (!tem) return;
    pilula.innerHTML = pilulaHtml(lista);
    pilula.setAttribute('aria-expanded', String(aberta));
    if (!aberta) return;
    if (conversa) {
      const nick = conversa.nick;
      const f = lista?.friends.find((x) => x.nickname === nick);
      // Deixou de ser amigo: a conversa acabou.
      if (lista && !f) fecharConversa();
      else {
        if (f) conversa.atualizar(f, statusAmigo(f), mensagensNovas(lista) - (f.unread ?? 0));
        return;
      }
    }
    // A lista é redesenhada a cada atualização: guarda onde o jogador estava na rolagem.
    const rolagem = barra.querySelector<HTMLElement>('[data-ab-meio]')?.scrollTop ?? 0;
    barra.innerHTML = barraHtml(lista, { chamando, aviso, meuNick: getAccount()!.nickname, fechadas });
    const meio = barra.querySelector<HTMLElement>('[data-ab-meio]');
    if (meio && rolagem) meio.scrollTop = rolagem;
  }

  function fecharConversa() {
    conversa?.fechar();
    conversa = null;
    barra.classList.remove('ab-conversando');
  }
  /** Com a conversa aberta, as mensagens desse amigo já estão sendo lidas. */
  const lidas = (nick: string) => {
    if (lista) lista = { ...lista, friends: lista.friends.map((f) => (f.nickname === nick && f.unread ? { ...f, unread: 0 } : f)) };
  };

  const fb = (html: string) => {
    aviso = html;
    const el = barra.querySelector<HTMLElement>('[data-ab-fb]');
    if (el) el.innerHTML = html;
  };
  const erro = (r: { status: number; error: string }) => fb(`<span class="bad">${esc(r.status === 0 ? 'Sem conexão agora.' : r.error.charAt(0).toUpperCase() + r.error.slice(1) + '.')}</span>`);

  async function carregar() {
    if (!getAccount()) return;
    const r = await getFriends();
    if (!r.ok || !getAccount()) return;
    const msgNova = chegouMensagem(lista, r.data, conversa?.nick ?? null) || chegouPedido(lista, r.data);
    lista = r.data;
    // Convite novo abre a barra, para o jogador ver.
    const novos = (lista.invites ?? []).filter((i) => !vistos.has(`${i.nickname}:${i.code}`));
    for (const i of lista.invites ?? []) vistos.add(`${i.nickname}:${i.code}`);
    // Convite de partida novo toca o som de convite; senão, mensagem nova de um amigo cuja conversa não
    // está aberta (a aberta já toca ao chegar) ou pedido de amizade novo toca o "plim".
    if (novos.length) tocar('convite');
    else if (msgNova) tocar('mensagem');
    if (novos.length && !aberta) aberta = true;
    if (chamando && !lista.friends.some((f) => f.nickname === chamando && f.online)) chamando = null;
    if (conversa) lidas(conversa.nick);
    draw();
  }

  async function batida() {
    if (!getAccount() || document.hidden) return;
    const r = await pingPresence(estado, salaAtual, {}, rankedAtual);
    if (r.ok && r.data.everyMs >= 15_000) batidaMs = r.data.everyMs;
  }
  bater = () => void batida();

  function ligar() {
    window.clearInterval(tBatida);
    window.clearTimeout(tLista);
    if (!getAccount() || document.hidden) return;
    void batida();
    tBatida = window.setInterval(() => void batida(), batidaMs);
    conferirLista();
  }
  /** Confere a lista agora e marca a próxima conferida (o intervalo depende de a janela estar aberta). */
  function conferirLista() {
    window.clearTimeout(tLista);
    if (!getAccount() || document.hidden) return;
    void carregar();
    tLista = window.setTimeout(conferirLista, aberta ? LISTA_ABERTA_MS : LISTA_MINIMIZADA_MS);
  }

  pilula.addEventListener('click', () => {
    aberta = true;
    guardar();
    draw();
    conferirLista();
  });

  const clique = async (e: MouseEvent) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
    if (!b || !(e.currentTarget as HTMLElement).contains(b)) return;
    const d = b.dataset;
    if ('abChamarFechar' in d) return fecharCartao();
    if ('abGerir' in d) return abrirAmigosModal(lista, () => void carregar());
    if (d.abSec === 'online' || d.abSec === 'offline') {
      const id = d.abSec;
      fechadas = fechadas.includes(id) ? fechadas.filter((x) => x !== id) : [...fechadas, id];
      if (id === 'online') {
        chamando = null;
        escolhendoMapas = escolhendoDuelo = false;
      }
      try {
        localStorage.setItem(CHAVE_SECOES, fechadas.join(','));
      } catch {
        /* modo privado */
      }
      return draw();
    }
    if (d.abPapo) {
      const f = lista?.friends.find((x) => x.nickname === d.abPapo);
      if (!f) return;
      chamando = null;
      escolhendoMapas = escolhendoDuelo = false;
      aviso = '';
      lidas(f.nickname);
      barra.classList.add('ab-conversando');
      conversa = abrirConversa(barra, f, statusAmigo(f), mensagensNovas(lista));
      return;
    }
    if ('abSairPapo' in d) {
      fecharConversa();
      draw();
      // Mostra já o que chegou dos outros amigos enquanto a conversa estava aberta.
      return void carregar();
    }
    if ('abFechar' in d) {
      fecharConversa();
      aberta = false;
      chamando = null;
      escolhendoMapas = escolhendoDuelo = false;
      guardar();
      return draw();
    }
    if (d.abChamar) {
      chamando = chamando === d.abChamar ? null : d.abChamar;
      escolhendoMapas = escolhendoDuelo = false;
      return draw();
    }
    if ('abVoltar' in d) {
      escolhendoMapas = escolhendoDuelo = false;
      return draw();
    }
    if (d.abFila) {
      b.disabled = true;
      const c = await inviteFriend(d.abFila, '', 'fila2v2');
      chamando = null;
      aviso = c.ok ? `Convite enviado para ${esc(d.abFila)}. A busca começa quando ele entrar.` : '';
      draw();
      if (!c.ok) return erro(c);
      location.hash = `#/duplas/fila/${encodeURIComponent(d.abFila)}`;
      return;
    }
    if (d.abJogo && d.abPara) {
      const duplas = d.abJogo === 'duplas';
      const modo = d.abJogo as LiveMode;
      // Mapas: antes de criar a sala, fotos ou callouts e o nível.
      let opts: OpcoesSala | null = null;
      if (modo === 'duelo') {
        // Duelo: antes de criar a sala, misturado, só fotos ou só callouts.
        if (!d.abTipo) {
          escolhendoDuelo = true;
          return draw();
        }
        const o = lerOpcoesDuelo(d.abTipo === 'misto' ? undefined : { tipo: d.abTipo });
        if (o === 'erro') return;
        opts = o;
      }
      if (modo === 'mapas') {
        const o = lerOpcoesMapas1x1(d.abVar ? { variante: d.abVar, dificuldade: d.abDif } : undefined);
        if (!o || o === 'erro') {
          escolhendoMapas = true;
          return draw();
        }
        opts = o;
      }
      cartao.querySelectorAll<HTMLButtonElement>('[data-ab-jogo], [data-ab-fila]').forEach((x) => (x.disabled = true));
      fb('Criando a sala…');
      // Duplas: quem cria e o primeiro a entrar ficam na mesma dupla.
      const sala = duplas ? await createDuplasRoom() : await createRoom(modo, 'live', opts);
      if (!sala.ok) {
        draw();
        return erro(sala);
      }
      const c = await inviteFriend(d.abPara, sala.data.code, duplas ? 'duplas' : modo);
      chamando = null;
      escolhendoMapas = escolhendoDuelo = false;
      aviso = c.ok ? `Convite de ${esc(duplas ? 'Duo (2v2)' : rotuloModo(modo, opts))} enviado para ${esc(d.abPara)}. Esperando ele entrar…` : '';
      draw();
      if (!c.ok) erro(c);
      location.hash = `#/${duplas ? 'duplas' : '1x1'}/${sala.data.code}`;
      return;
    }
    if ('abEntrar' in d && d.abDe) {
      b.disabled = true;
      void dismissInvite(d.abDe);
      if (lista) lista = { ...lista, invites: (lista.invites ?? []).filter((i) => i.nickname !== d.abDe) };
      draw();
      location.hash = d.abModo === 'fila2v2' ? `#/duplas/fila/${encodeURIComponent(d.abDe)}` : `#/${d.abModo === 'duplas' ? 'duplas' : '1x1'}/${d.abEntrar}`;
      return;
    }
    if (d.abDispensar) {
      b.disabled = true;
      await dismissInvite(d.abDispensar);
      return void carregar();
    }
    if (d.abAceitar) {
      b.disabled = true;
      const r = await acceptFriend(d.abAceitar);
      if (!r.ok) erro(r);
      else aviso = `Você e ${esc(r.data.nickname)} agora são amigos.`;
      return void carregar();
    }
    if (d.abDesfazer) {
      if (!(await confirmar(`Desfazer a amizade com “${d.abDesfazer}”?`, { ok: 'Desfazer', perigo: true }))) return;
      b.disabled = true;
      const r = await removeFriend(d.abDesfazer);
      if (!r.ok) return erro(r);
      aviso = `Você e ${esc(d.abDesfazer)} não são mais amigos.`;
      return void carregar();
    }
    if (d.abRecusar) {
      b.disabled = true;
      await removeFriend(d.abRecusar);
      return void carregar();
    }
    if ('abLink' in d) {
      // A tela de indicação tem o link para copiar ou compartilhar e as bordas que ele rende.
      location.hash = '#/indique';
      // No celular a janela cobre a tela: sai da frente (sem mudar a preferência guardada).
      if (window.innerWidth < LARGURA_ABERTA) {
        aberta = false;
        draw();
      }
    }
  };
  barra.addEventListener('click', (e) => void clique(e));
  cartao.addEventListener('click', (e) => void clique(e));
  // Clicar fora do cartão (ou Esc) fecha; rolar a lista ou mudar o tamanho da tela leva o cartão junto.
  document.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (chamando && t.isConnected && !cartao.contains(t) && !t.closest('[data-ab-chamar]')) fecharCartao();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') fecharCartao();
  });
  barra.addEventListener('scroll', posicionarCartao, true);
  window.addEventListener('resize', posicionarCartao);

  barra.addEventListener('change', async (e) => {
    const som = (e.target as HTMLElement).closest<HTMLInputElement>('[data-ab-som]');
    if (som) {
      const qual = som.dataset.abSom === 'convite' ? 'convite' : 'mensagem';
      ligarSomDoAviso(qual, som.checked);
      // Ligou: toca uma vez, para o jogador saber como soa.
      if (som.checked) tocar(qual);
      return;
    }
    const chave = (e.target as HTMLElement).closest<HTMLInputElement>('[data-ab-receber]');
    if (!chave || !lista) return;
    const quer = chave.checked;
    chave.disabled = true;
    // Ao desligar, os pedidos que estavam esperando também somem.
    const r = await setAcceptRequests(quer, !quer);
    if (!r.ok) {
      draw();
      return erro(r);
    }
    lista = { ...lista, acceptRequests: quer, incoming: quer ? lista.incoming : [] };
    aviso = quer ? 'Você voltou a receber pedidos de amizade.' : 'Pronto: ninguém mais consegue te mandar pedido de amizade.';
    draw();
  });

  // Outras abas do site neste navegador: quando uma fecha (e avisa que saiu), as que ficaram batem de novo.
  const canal = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('triviavlr:presenca');
  let tRebater: number | undefined;
  if (canal)
    canal.onmessage = () => {
      window.clearTimeout(tRebater);
      tRebater = window.setTimeout(() => void batida(), 2000);
    };
  /** Fechou ou saiu da página: sai do ar na hora, em vez de esperar a presença vencer. */
  const sair = () => {
    if (!chave) return;
    void pingPresence('off', null, { token: chave, keepalive: true });
    canal?.postMessage('saiu');
  };
  window.addEventListener('pagehide', sair);
  // Voltou do cache de "voltar/avançar" do navegador: bate de novo.
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) ligar();
  });
  // Convite de amigo resgatado (conta criada pelo link): mostra o amigo novo.
  window.addEventListener(CONVITE_EVENT, (e) => {
    aviso = `Você e ${esc(String((e as CustomEvent).detail ?? ''))} agora são amigos.`;
    void carregar();
  });

  document.addEventListener('visibilitychange', ligar);

  // Avisos em tempo real: convite, mensagem, pedido de amizade e amigo entrando ou saindo do ar chegam
  // na hora (confere a lista, que atualiza a barra e toca o som quando é o caso).
  let avisos: RoomSocket<Aviso> | null = null;
  let avisosDe: string | null = null;
  async function ligarAvisos() {
    const quem = getAccount()?.playerId ?? null;
    if (quem === avisosDe) return;
    avisos?.close();
    avisos = null;
    avisosDe = quem;
    if (!quem) return;
    const s = await conectarAvisos({ onAviso: () => conferirLista(), onConectou: () => conferirLista() });
    // A conta trocou enquanto conectava: essa conexão já não serve.
    if (avisosDe !== quem) s?.close();
    else avisos = s;
  }

  const contaMudou = () => {
    const agora = getAccount()?.playerId ?? null;
    if (agora === conta) return;
    // A conta que estava aqui sai do ar.
    if (chave) void pingPresence('off', null, { token: chave });
    chave = getAccount()?.token ?? null;
    conta = agora;
    lista = null;
    chamando = null;
    aviso = '';
    fecharConversa();
    vistos.clear();
    draw();
    ligar();
    void ligarAvisos();
  };
  window.addEventListener(ACCOUNT_EVENT, contaMudou);
  window.addEventListener('storage', contaMudou);
  draw();
  ligar();
  void ligarAvisos();
}
