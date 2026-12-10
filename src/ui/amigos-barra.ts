import { ACCOUNT_EVENT, getAccount, onlineEnabled } from '../online/api';
import {
  acceptFriend,
  addFriend,
  dismissInvite,
  getFriends,
  inviteFriend,
  ordemDaBarra,
  pingPresence,
  removeFriend,
  setAcceptRequests,
  type EstadoPresenca,
  type Friend,
  type FriendsList,
} from '../online/friends';
import { ESCOLHAS_MAPAS_1X1, lerOpcoesMapas1x1 } from '../game/mapas';
import { ESCOLHAS_DUELO, lerOpcoesDuelo, type OpcoesSala } from '../game/duelo';
import { LIVE_MODES, LIVE_MODE_EMOJI, LIVE_MODE_LABEL, createRoom, isLiveMode, rotuloModo, type LiveMode } from '../online/live';
import { CONVITE_EVENT, copiarLinkDeConvite, linkDeConvite, marcarCopiado } from '../online/convite';
import { avatarHtml, emblemaHtml, fmtQuando, hrefPerfil } from '../online/ranked';
import { createDuplasRoom } from './duplas';
import { esc } from './html';

/**
 * Barra de amigos, no site todo: quem está online (e o que está fazendo), pedidos de amizade, convites
 * para um 1x1 e o botão de chamar um amigo para jogar. Em tela larga fica aberta na lateral direita;
 * nas menores, vira um botão no canto que abre a barra por cima. Também é ela que bate a presença
 * do jogador enquanto o site está aberto.
 */

const CHAVE = 'triviavlr:amigos-barra';
/** A partir desta largura a barra cabe ao lado do conteúdo e começa aberta. */
export const LARGURA_ABERTA = 1240;
const LISTA_MS = 15_000;

const ROTULO_ESTADO: Record<EstadoPresenca, string> = { online: 'online', fila: 'na fila do competitivo', partida: 'em partida' };

let estado: EstadoPresenca = 'online';
let salaAtual: string | null = null;
let bater: (() => void) | null = null;
/** O que o jogador está fazendo agora (a rota e a fila do competitivo avisam). */
/** `sala`: o código da sala do Duelo de Mapas em jogo (os amigos podem assistir). */
export function setEstadoPresenca(e: EstadoPresenca, sala: string | null = null) {
  if (e === estado && sala === salaAtual) return;
  estado = e;
  salaAtual = sala;
  if (typeof document !== 'undefined') document.body.classList.toggle('ab-jogando', e === 'partida');
  bater?.();
}

/** Texto embaixo do apelido: o que o amigo faz agora, ou quando foi visto. */
export function statusAmigo(f: Friend, now = Date.now()): string {
  if (f.online) return ROTULO_ESTADO[f.state ?? 'online'] ?? 'online';
  return f.lastSeen ? `visto ${fmtQuando(f.lastSeen, now)}` : 'offline';
}

/** O que diferencia os dois jogos de mapa no menu de chamar. */
const DICA_JOGO: Partial<Record<LiveMode, string>> = { mapas: 'pontos · você escolhe fotos ou callouts e o nível', duelo: 'vida e dano · misturado, só fotos ou só callouts' };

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
  return `<div class="ab-jogos" role="group" aria-label="Duelo de Mapas com ${esc(para)}: fotos, callouts ou os dois?">
      <p class="ab-jogos-tit">❤️‍🔥 Duelo de Mapas: o que aparece?</p>${ESCOLHAS_DUELO.map(
        (e) => `<button type="button" class="btn small" data-ab-jogo="duelo" data-ab-tipo="${e.tipo}" data-ab-para="${esc(para)}"><b>${esc(e.nome)}</b> <small>${esc(e.desc)}</small></button>`,
      ).join('')}
      <button type="button" class="btn small ghost" data-ab-voltar>← Outros jogos</button></div>`;
}

export function barraHtml(l: FriendsList | null, o: { chamando?: string | null; mapas?: boolean; duelo?: boolean; aviso?: string; meuNick: string }): string {
  const amigos = l ? ordemDaBarra(l.friends) : [];
  const online = amigos.filter((f) => f.online).length;
  const convites = (l?.invites ?? [])
    .map(
      (i) => `<li class="ab-convite">${avatarHtml(i.avatar, i.nickname)}
        <span class="ab-txt"><b>${esc(i.nickname)}</b><small>chamou você para ${esc(i.mode === 'fila2v2' ? 'a fila de duplas (2v2)' : i.mode === 'duplas' ? 'Duplas (2v2)' : isLiveMode(i.mode) ? LIVE_MODE_LABEL[i.mode] : 'um 1x1')}</small></span>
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
    const menu =
      o.chamando === f.nickname
        ? o.mapas
          ? escolhaMapasHtml(f.nickname)
          : o.duelo
            ? escolhaDueloHtml(f.nickname)
            : `<div class="ab-jogos" role="group" aria-label="Chamar ${esc(f.nickname)} para qual jogo?">${LIVE_MODES.map(
              (m) =>
                `<button type="button" class="btn small" data-ab-jogo="${m}" data-ab-para="${esc(f.nickname)}">${LIVE_MODE_EMOJI[m]} ${esc(LIVE_MODE_LABEL[m])}${DICA_JOGO[m] ? ` <small>${esc(DICA_JOGO[m]!)}</small>` : ''}</button>`,
            ).join('')}<button type="button" class="btn small ab-duo" data-ab-fila="${esc(f.nickname)}">👥 Fila de duplas (2v2), juntos</button><button type="button" class="btn small" data-ab-jogo="duplas" data-ab-para="${esc(f.nickname)}">👥 Sala de duplas, amistoso</button></div>`
        : '';
    return `<li class="ab-amigo${f.online ? ' ab-online' : ''}">
        <a class="ab-foto" href="${hrefPerfil(f.nickname)}" title="Ver o perfil de ${esc(f.nickname)}">${avatarHtml(f.avatar, f.nickname)}<i class="ab-ponto" aria-hidden="true"></i></a>
        <span class="ab-txt"><b>${esc(f.nickname)}</b><small>${esc(statusAmigo(f))}</small></span>
        ${f.league === null ? '' : emblemaHtml(f.league, 'ab-liga', f.division)}
        ${
          f.online && f.state === 'partida' && f.room && /^[A-Z0-9]{6}$/.test(f.room)
            ? `<a class="btn small ab-chamar ab-assistir" href="#/assistir/${f.room}" title="Assistir à partida de ${esc(f.nickname)}">👁 Assistir</a>`
            : f.online
              ? `<button type="button" class="btn small ab-chamar" data-ab-chamar="${esc(f.nickname)}" aria-expanded="${o.chamando === f.nickname}">Chamar</button>`
              : ''
        }
        ${menu}</li>`;
  };
  const lista = !l
    ? '<p class="ab-vazio">Carregando…</p>'
    : amigos.length
      ? `<ul class="ab-lista">${amigos.map(linha).join('')}</ul>`
      : '<p class="ab-vazio">Você ainda não tem amigos aqui. Adicione pelo apelido ou convide a galera pelo link: quem abrir já vira seu amigo.</p>';
  return `<div class="ab-topo"><b>Amigos</b><span class="ab-contagem${online ? ' ab-tem' : ''}">${online} online</span>
      <button type="button" class="ab-x" data-ab-fechar aria-label="Recolher a barra de amigos" title="Recolher">›</button></div>
    ${convites || pedidos ? `<ul class="ab-avisos">${convites}${pedidos}</ul>` : ''}
    ${lista}
    <div class="ab-fim">
      <form class="ab-form" data-ab-form><input name="nickname" type="text" minlength="3" maxlength="20" placeholder="Adicionar pelo apelido" aria-label="Apelido do amigo" autocomplete="off" autocapitalize="off" spellcheck="false" required />
        <button class="btn small primary" type="submit" aria-label="Adicionar amigo">+</button></form>
      <p class="ab-fb" role="status" data-ab-fb>${o.aviso ?? ''}</p>
      <button type="button" class="btn small ab-link" data-ab-link title="Copia o seu link de convite: quem abrir já vira seu amigo, e quem não tem conta cria uma na hora.">Convidar amigo</button>
      ${l ? `<label class="ab-chave" title="Desligado, ninguém consegue te mandar pedido de amizade. Você ainda pode adicionar quem quiser."><input type="checkbox" role="switch" data-ab-receber${l.acceptRequests === false ? '' : ' checked'} /><span>Receber pedidos de amizade</span></label>` : ''}
    </div>`;
}

export function pilulaHtml(l: FriendsList | null): string {
  const online = l ? l.friends.filter((f) => f.online).length : 0;
  const avisos = (l?.invites?.length ?? 0) + (l?.incoming.length ?? 0);
  return `<span aria-hidden="true">👥</span> Amigos${online ? ` <b class="ab-pil-on">${online}</b>` : ''}${avisos ? `<i class="ab-pil-aviso" aria-label="${avisos} aviso${avisos === 1 ? '' : 's'}">${avisos}</i>` : ''}`;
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
  document.body.append(barra, pilula);

  let lista: FriendsList | null = null;
  let chamando: string | null = null;
  /** No menu de chamar: o jogador clicou em Mapas e está escolhendo fotos/callouts e o nível. */
  let escolhendoMapas = false;
  let escolhendoDuelo = false;
  let aviso = '';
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

  function draw() {
    const tem = !!getAccount();
    barra.hidden = !tem || !aberta;
    pilula.hidden = !tem || aberta;
    document.body.classList.toggle('ab-aberta', tem && aberta);
    if (!tem) return;
    pilula.innerHTML = pilulaHtml(lista);
    pilula.setAttribute('aria-expanded', String(aberta));
    if (!aberta) return;
    // Não redesenha por cima de quem está digitando o apelido.
    const digitando = document.activeElement instanceof HTMLInputElement && barra.contains(document.activeElement) ? document.activeElement.value : null;
    barra.innerHTML = barraHtml(lista, { chamando, mapas: escolhendoMapas, duelo: escolhendoDuelo, aviso, meuNick: getAccount()!.nickname });
    if (digitando !== null) {
      const inp = barra.querySelector<HTMLInputElement>('[data-ab-form] input');
      if (inp) {
        inp.value = digitando;
        inp.focus();
      }
    }
  }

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
    lista = r.data;
    // Deixa o link de convite pronto: copiar precisa acontecer logo no clique.
    void linkDeConvite();
    // Convite novo abre a barra, para o jogador ver.
    const novos = (lista.invites ?? []).filter((i) => !vistos.has(`${i.nickname}:${i.code}`));
    for (const i of lista.invites ?? []) vistos.add(`${i.nickname}:${i.code}`);
    if (novos.length && !aberta) aberta = true;
    if (chamando && !lista.friends.some((f) => f.nickname === chamando && f.online)) chamando = null;
    draw();
  }

  async function batida() {
    if (!getAccount() || document.hidden) return;
    const r = await pingPresence(estado, salaAtual);
    if (r.ok && r.data.everyMs >= 15_000) batidaMs = r.data.everyMs;
  }
  bater = () => void batida();

  function ligar() {
    window.clearInterval(tBatida);
    window.clearInterval(tLista);
    if (!getAccount() || document.hidden) return;
    void batida();
    void carregar();
    tBatida = window.setInterval(() => void batida(), batidaMs);
    tLista = window.setInterval(() => void carregar(), LISTA_MS);
  }

  pilula.addEventListener('click', () => {
    aberta = true;
    guardar();
    draw();
  });

  barra.addEventListener('submit', async (e) => {
    const form = (e.target as HTMLElement).closest<HTMLFormElement>('[data-ab-form]');
    if (!form) return;
    e.preventDefault();
    const inp = form.querySelector<HTMLInputElement>('input')!;
    const nick = inp.value.trim();
    if (!nick) return;
    const r = await addFriend(nick);
    if (!r.ok) return erro(r);
    inp.value = '';
    inp.blur();
    aviso = r.data.status === 'accepted' ? `Você e ${esc(r.data.nickname)} agora são amigos.` : `Pedido enviado para ${esc(r.data.nickname)}.`;
    await carregar();
  });

  barra.addEventListener('click', async (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
    if (!b || !barra.contains(b)) return;
    const d = b.dataset;
    if ('abFechar' in d) {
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
      barra.querySelectorAll<HTMLButtonElement>('[data-ab-jogo]').forEach((x) => (x.disabled = true));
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
      aviso = c.ok ? `Convite de ${esc(duplas ? 'Duplas (2v2)' : rotuloModo(modo, opts))} enviado para ${esc(d.abPara)}. Esperando ele entrar…` : '';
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
    if (d.abRecusar) {
      b.disabled = true;
      await removeFriend(d.abRecusar);
      return void carregar();
    }
    if ('abLink' in d) {
      const r = await copiarLinkDeConvite(esc);
      fb(r);
      // Copiou: o aviso é no próprio botão.
      const bt = barra.querySelector<HTMLButtonElement>('[data-ab-link]');
      if (!r && bt) marcarCopiado(bt);
    }
  });

  barra.addEventListener('change', async (e) => {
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
    vistos.clear();
    draw();
    ligar();
  };
  window.addEventListener(ACCOUNT_EVENT, contaMudou);
  window.addEventListener('storage', contaMudou);
  draw();
  ligar();
}
