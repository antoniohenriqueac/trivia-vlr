import { TORNEIO_MIN_JOGADORES, TORNEIO_NOME_MAX, TORNEIO_VAGAS, VAZIO, esperandoGo, nomeDaFase, partidaDe, tamanhoDaChave, type ConfrontoPublico, type Lado, type TorneioPublico, type TorneioStatus } from '../game/torneio';
import { getAccount, onlineEnabled } from '../online/api';
import { isRoomCode, joinRoom, normalizeCode } from '../online/live';
import { avatarHtml, hrefPerfil } from '../online/ranked';
import { acaoTorneio, criarTorneio, getMeusTorneios, getTorneio, goTorneio, largadaTorneio, removerDoTorneio, type AcaoTorneio, type MeuTorneio } from '../online/torneio';
import { copyLinkRow, esc, wireCopyLink } from './html';
import { streamModesHtml } from './stream-modes';

/**
 * Campeonato (#/torneio e #/torneio/<código>): mata-mata de Duelo de Mapas. Qualquer conta cria e
 * manda o link; cada confronto abre uma sala que larga sozinha quando os dois entram. A chave é
 * pública; as partidas ao vivo (#/torneio/<código>/telas) são do organizador e dos inscritos.
 */

/** De quanto em quanto tempo a tela pede a chave de novo. */
export const TORNEIO_MS = 4000;
/** Com a sua partida pronta e a aba à vista, a tela entra sozinha depois deste tempo. */
export const ENTRAR_SOZINHO_MS = 4000;

const ROTULO: Record<TorneioStatus, string> = { inscricoes: 'Inscrições abertas', andamento: 'Em andamento', encerrado: 'Encerrado', cancelado: 'Cancelado' };
export const hrefTorneio = (code: string, resto = '') => `#/torneio/${code}${resto}`;
const linkDe = (code: string) => `${typeof location === 'undefined' ? '' : location.href.split('#')[0]}${hrefTorneio(code)}`;

type Jog = TorneioPublico['jogadores'][number];
const nomeLado = (t: TorneioPublico, l: Lado): Jog | null => (l !== null && l >= 0 ? (t.jogadores[l] ?? null) : null);

/** Um lado do confronto na chave. */
function ladoHtml(t: TorneioPublico, c: ConfrontoPublico, qual: 0 | 1): string {
  const l = qual === 0 ? c.a : c.b;
  const j = nomeLado(t, l);
  const venceu = c.fim && c.vencedor === l && l !== null && l >= 0;
  const perdeu = c.fim && !venceu && !!j;
  const cls = `tn-lado${venceu ? ' tn-venceu' : ''}${perdeu ? ' tn-perdeu' : ''}${l !== null && l === t.voce ? ' tn-voce' : ''}`;
  if (!j) return `<div class="${cls} tn-vago"><span class="tn-nick">${l === VAZIO ? '—' : 'a definir'}</span></div>`;
  const placar = c.md > 1 || c.jogadas > 0 ? `<span class="tn-vit">${c.vit[qual]}</span>` : '';
  return `<div class="${cls}">${avatarHtml(j.avatar, j.nick, 'tn-foto')}<span class="tn-nick">${esc(j.nick)}</span>${placar}</div>`;
}

function confrontoHtml(t: TorneioPublico, c: ConfrontoPublico): string {
  const aoVivo = !c.fim && c.sala !== null;
  const esperaGo = t.manual && t.status === 'andamento' && !c.fim && c.sala === null && !c.go && nomeLado(t, c.a) && nomeLado(t, c.b);
  const nota = aoVivo ? '<span class="tn-aovivo">● ao vivo</span>' : esperaGo ? '<span class="tn-nota tn-nota-go">esperando o GO</span>' : c.fim && c.wo ? `<span class="tn-nota">${c.jogadas === 0 && (c.a === VAZIO) !== (c.b === VAZIO) ? 'passa direto' : 'W.O.'}</span>` : c.md > 1 && !c.fim ? `<span class="tn-nota">melhor de ${c.md}</span>` : '';
  return `<li class="tn-jogo${aoVivo ? ' tn-jogo-vivo' : ''}${c.fim ? ' tn-jogo-fim' : ''}">${ladoHtml(t, c, 0)}${ladoHtml(t, c, 1)}${nota}</li>`;
}

/** A chave inteira: uma coluna por fase. */
export function chaveHtml(t: TorneioPublico): string {
  const fases = t.rodadas.length;
  return `<div class="tn-chave" role="group" aria-label="Chave do campeonato">${t.rodadas
    .map((r, f) => `<section class="tn-fase"><h3>${nomeDaFase(f, fases)}</h3><ol class="tn-jogos">${r.map((c) => confrontoHtml(t, c)).join('')}</ol></section>`)
    .join('')}</div>`;
}

/**
 * Largada das partidas, para o organizador: na manual, as partidas prontas com um botão de GO cada
 * (uma de cada vez, para assistir a todas) e o "GO em todas"; e a troca entre manual e automática.
 */
export function goHtml(t: TorneioPublico, ocupado = false): string {
  if (!t.dono || t.status !== 'andamento') return '';
  const dis = ocupado ? ' disabled' : '';
  const fases = t.rodadas.length;
  const troca = `<button type="button" class="link-btn" data-tn-largada="${t.manual ? 'auto' : 'manual'}"${dis}>${t.manual ? 'Mudar para largada automática' : 'Quero dar o GO em cada partida'}</button>`;
  if (!t.manual) return `<div class="tn-go tn-go-auto"><p class="muted">Largada automática: cada partida abre sozinha quando os dois jogadores estão definidos. ${troca}</p></div>`;
  const espera = esperandoGo(t);
  const rolando = t.rodadas.flat().filter((c) => !c.fim && c.sala !== null).length;
  const lista = espera
    .map(
      ({ fase, jogo, c }) =>
        `<li><span class="tn-go-quem"><small>${nomeDaFase(fase, fases)}${c.md > 1 ? ` · jogo ${c.jogadas + 1}` : ''}</small><b>${esc(nomeLado(t, c.a)?.nick ?? '?')}</b> <span class="muted">contra</span> <b>${esc(nomeLado(t, c.b)?.nick ?? '?')}</b></span>
          <button type="button" class="btn primary" data-tn-go="${fase},${jogo}"${dis}>GO!</button></li>`,
    )
    .join('');
  return `<div class="tn-go"><h2>Você dá o GO</h2>
      ${
        espera.length
          ? `<p class="muted">Libere uma partida de cada vez para assistir a todas, ou todas juntas. Depois do GO os dois têm 3 minutos para entrar.</p><ul class="tn-go-lista">${lista}</ul>
             ${espera.length > 1 ? `<button type="button" class="btn" data-tn-go="todas"${dis}>GO em todas (${espera.length})</button>` : ''}`
          : `<p class="muted">${rolando ? `Nenhuma partida esperando o GO agora (${rolando} em curso). As próximas aparecem aqui.` : 'Nenhuma partida esperando o GO agora.'}</p>`
      }
      <p class="tn-go-troca">${troca}</p></div>`;
}

export const regrasTorneioHtml = () => `<ul class="tn-regras">
    <li><b>Mata-mata de Duelo de Mapas:</b> perdeu, saiu. O sorteio da chave é feito na hora de começar.</li>
    <li><b>🛒 Com loja de poderes,</b> igual ao competitivo: cada rodada rende créditos e, entre as rodadas, cada um compra uma vantagem para si e uma sacanagem para a foto do adversário.</li>
    <li><b>O organizador escolhe a largada:</b> ele dá o GO em cada partida (uma de cada vez ou várias juntas), ou deixa automático.</li>
    <li><b>Aberta a sala, a partida larga</b> quando os dois entram. Quem não entrar em 3 minutos perde por W.O.</li>
    <li><b>Não vale liga nem ranking:</b> é só pela taça.</li>
    <li>Fique com esta página aberta: ela leva você para a sua partida quando chegar a hora.</li>
  </ul>`;

function inscritosHtml(t: TorneioPublico): string {
  if (!t.jogadores.length) return '<p class="muted">Ninguém se inscreveu ainda. Mande o link para a galera.</p>';
  return `<ul class="tn-inscritos">${t.jogadores
    .map(
      (j, i) =>
        `<li${i === t.voce ? ' class="tn-voce"' : ''}>${avatarHtml(j.avatar, j.nick, 'tn-foto')}<a href="${hrefPerfil(j.nick)}">${esc(j.nick)}</a>${
          t.dono ? `<button type="button" class="link-btn tn-remover" data-tn-remover="${esc(j.nick)}" aria-label="Tirar ${esc(j.nick)} do campeonato">✕</button>` : ''
        }</li>`,
    )
    .join('')}</ul>`;
}

export interface EstadoTela {
  /** Contagem para entrar sozinho na partida (segundos), ou null. */
  entrando: number | null;
  erro: string;
  ocupado: boolean;
  confirmarCancelar: boolean;
  temConta: boolean;
}

/** O corpo da página de um campeonato. */
export function torneioHtml(t: TorneioPublico, e: EstadoTela): string {
  const topo = `<p class="eyebrow">Campeonato · Duelo de Mapas</p>
    <h1 class="tn-tit">🏆 ${esc(t.nome)}</h1>
    <p class="tn-sub"><span class="tn-status tn-status-${t.status}">${ROTULO[t.status]}</span> Organizado por <a href="${hrefPerfil(t.organizador)}">${esc(t.organizador)}</a></p>`;
  const erro = `<p class="tn-erro" role="alert">${e.erro ? `<span class="bad">${esc(e.erro)}</span>` : ''}</p>`;
  const dis = e.ocupado ? ' disabled' : '';
  const cancelar = !t.dono
    ? ''
    : e.confirmarCancelar
      ? `<span class="tn-confirma">Cancelar o campeonato? <button type="button" class="btn small" data-tn="cancelar"${dis}>Sim, cancelar</button> <button type="button" class="btn small ghost" data-tn="nao-cancelar">Não</button></span>`
      : `<button type="button" class="link-btn" data-tn="pedir-cancelar">Cancelar campeonato</button>`;

  if (t.status === 'inscricoes') {
    const n = t.jogadores.length;
    const eu = t.voce !== null;
    const entrar = !e.temConta
      ? '<p class="muted">Entre na sua conta (ou crie um apelido) para se inscrever.</p>'
      : eu
        ? `<button type="button" class="btn" data-tn="sair"${dis}>Sair do campeonato</button>`
        : n >= t.vagas
          ? '<p class="muted">As vagas acabaram.</p>'
          : `<button type="button" class="btn primary big" data-tn="inscrever"${dis}>Quero jogar</button>`;
    const comecar = t.dono
      ? `<div class="tn-dono"><h2>Você organiza</h2>
          <p class="muted">${t.manual ? 'Largada manual: depois do sorteio, cada partida só começa quando você der o GO. ' : 'Largada automática: as partidas abrem sozinhas. '}<button type="button" class="link-btn" data-tn-largada="${t.manual ? 'auto' : 'manual'}"${dis}>Trocar</button></p>
          <p class="muted">${n < TORNEIO_MIN_JOGADORES ? `Precisa de pelo menos ${TORNEIO_MIN_JOGADORES} inscritos para começar.` : `Com ${n} inscritos a chave tem ${tamanhoDaChave(n)} vagas${tamanhoDaChave(n) > n ? ` (${tamanhoDaChave(n) - n} ${tamanhoDaChave(n) - n === 1 ? 'passa' : 'passam'} direto da primeira fase)` : ''}. Depois de começar ninguém mais entra.`}</p>
          <div class="tn-acoes"><button type="button" class="btn primary" data-tn="iniciar"${n < TORNEIO_MIN_JOGADORES || e.ocupado ? ' disabled' : ''}>Sortear a chave e começar</button>${cancelar}</div></div>`
      : '';
    return `${topo}
      <div class="tn-convite"><p>Mande este link para quem vai jogar:</p>${copyLinkRow(linkDe(t.code), 'Link do campeonato')}<p class="fine" role="status" data-share-status></p></div>
      <h2>Inscritos <small>${n} de ${t.vagas}</small></h2>${inscritosHtml(t)}
      <div class="tn-acoes">${entrar}</div>${erro}${comecar}
      ${regrasTorneioHtml()}`;
  }

  if (t.status === 'cancelado') {
    return `${topo}<p class="lead">Este campeonato foi cancelado${t.rodadas.length ? '' : ' (ou ficou mais de um dia parado nas inscrições)'}.</p>${t.rodadas.length ? chaveHtml(t) : ''}`;
  }

  const podeVer = t.dono || t.voce !== null;
  const telas = podeVer && t.status === 'andamento' ? `<a class="btn${t.dono ? ' primary' : ''}" href="${hrefTorneio(t.code, '/telas')}">📺 Ver as partidas ao vivo</a>` : '';
  const campeao = t.status === 'encerrado' ? nomeLado(t, t.campeao) : null;
  const fim =
    t.status !== 'encerrado'
      ? ''
      : campeao
        ? `<div class="tn-campeao">${avatarHtml(campeao.avatar, campeao.nick, 'tn-foto-campeao')}<p><span>Campeão</span><b>${esc(campeao.nick)}</b></p></div>`
        : '<p class="lead">O campeonato acabou sem campeão: ninguém apareceu para a final.</p>';
  const minha = partidaDe(t, t.voce);
  const adv = minha ? nomeLado(t, minha.a === t.voce ? minha.b : minha.a) : null;
  const sua = minha
    ? `<div class="tn-sua" role="status"><p class="tn-sua-tit">⚔️ Sua partida está pronta${adv ? `: contra <b>${esc(adv.nick)}</b>` : ''}</p>
        <p class="muted">${e.entrando !== null ? `Entrando em ${e.entrando}…` : 'Quem não entrar a tempo perde por W.O.'}${minha.prazo ? ` <span data-tn-prazo="${minha.prazo}"></span>` : ''}</p>
        <button type="button" class="btn primary big" data-tn="entrar"${dis}>Entrar na partida</button></div>`
    : t.status === 'andamento' && t.voce !== null
      ? `<p class="tn-espera muted">${esperandoGo(t).some(({ c }) => c.a === t.voce || c.b === t.voce) ? 'Sua partida está definida: esperando o organizador dar o GO. Deixe esta página aberta.' : t.rodadas.flat().some((c) => !c.fim && (c.a === t.voce || c.b === t.voce)) ? 'Aguardando o seu próximo adversário. Deixe esta página aberta.' : 'Você está fora da disputa. Dá para continuar acompanhando a chave.'}</p>`
      : '';
  return `${topo}${fim}${sua}${erro}${goHtml(t, e.ocupado)}
    ${chaveHtml(t)}
    <div class="tn-acoes">${telas}${t.status === 'andamento' ? cancelar : ''}<a class="btn ghost small" href="#/torneio">Outros campeonatos</a></div>`;
}

/** Muda quando a página precisa ser redesenhada. */
export const chaveDaTela = (t: TorneioPublico, e: EstadoTela) =>
  JSON.stringify([t.status, t.jogadores.map((j) => j.nick), t.rodadas.map((r) => r.map((c) => [c.a, c.b, c.vit, c.sala, c.fim, c.vencedor, c.go])), t.manual, t.voce, t.dono, e]);

/** O valor de `data-tn-go` ("fase,jogo" ou "todas") como a API espera. */
export function ondeDoGo(v: string): { fase: number; jogo: number } | undefined {
  const [fase, jogo] = v.split(',').map(Number);
  return Number.isInteger(fase) && Number.isInteger(jogo) ? { fase, jogo } : undefined;
}

const SALAS_JA_ABERTAS = 'triviavlr:torneio-salas';
function jaAbriu(sala: string): boolean {
  try {
    return (sessionStorage.getItem(SALAS_JA_ABERTAS) ?? '').split(',').includes(sala);
  } catch {
    return false;
  }
}
function marcarAberta(sala: string) {
  try {
    const l = (sessionStorage.getItem(SALAS_JA_ABERTAS) ?? '').split(',').filter(Boolean);
    sessionStorage.setItem(SALAS_JA_ABERTAS, [...l.slice(-20), sala].join(','));
  } catch {
    /* sem sessionStorage: entra de novo na próxima visita */
  }
}

export function mountTorneio(main: HTMLElement, code: string): () => void {
  let alive = true;
  let t: TorneioPublico | null = null;
  let chave = '';
  let offset = 0;
  let poll: number | undefined;
  let segundo: number | undefined;
  let entrarEm: number | null = null;
  const e: EstadoTela = { entrando: null, erro: '', ocupado: false, confirmarCancelar: false, temConta: !!getAccount() };
  const casca = (corpo: string) => `<section class="card torneio">${corpo}</section>`;

  if (!onlineEnabled()) {
    main.innerHTML = casca('<h1>Campeonato</h1><p class="muted">Os campeonatos precisam do servidor, que não está ligado nesta cópia do site.</p>');
    return () => {};
  }

  function draw(forcar = false) {
    if (!alive || !t) return;
    const k = chaveDaTela(t, e);
    if (k === chave && !forcar) return prazo();
    chave = k;
    main.innerHTML = casca(torneioHtml(t, e));
    wireCopyLink(main, main.querySelector<HTMLElement>('[data-share-status]'));
    prazo();
  }

  /** O relógio do prazo da sala, sem redesenhar. */
  function prazo() {
    const el = main.querySelector<HTMLElement>('[data-tn-prazo]');
    if (!el) return;
    const falta = Math.max(0, Math.ceil((Number(el.dataset.tnPrazo) - (Date.now() + offset)) / 1000));
    el.textContent = `Prazo: ${Math.floor(falta / 60)}:${String(falta % 60).padStart(2, '0')}.`;
  }

  async function entrar() {
    const minha = t ? partidaDe(t, t.voce) : null;
    if (!minha?.sala || e.ocupado) return;
    e.ocupado = true;
    entrarEm = null;
    e.entrando = null;
    draw();
    const r = await joinRoom(minha.sala);
    if (!alive) return;
    e.ocupado = false;
    if (r.ok) {
      marcarAberta(minha.sala);
      location.hash = `#/1x1/${minha.sala}`;
      return;
    }
    e.erro = r.status === 404 ? 'A sala ainda está sendo aberta. Tente de novo em instantes.' : `Não deu para entrar na sala: ${r.error}.`;
    draw();
  }

  /** A cada segundo: o prazo, e a contagem para entrar sozinho quando a aba está à vista. */
  function tique() {
    if (!t) return;
    const minha = partidaDe(t, t.voce);
    if (minha?.sala && !jaAbriu(minha.sala) && !e.ocupado && !document.hidden) {
      entrarEm ??= Date.now() + ENTRAR_SOZINHO_MS;
      const falta = Math.ceil((entrarEm - Date.now()) / 1000);
      if (falta <= 0) return void entrar();
      e.entrando = falta;
    } else if (!minha?.sala || document.hidden) {
      entrarEm = null;
      e.entrando = null;
    }
    draw();
  }

  async function agir(acao: AcaoTorneio | { remover: string } | { go: string } | { manual: boolean }) {
    if (e.ocupado) return;
    e.ocupado = true;
    e.erro = '';
    draw();
    const r = typeof acao === 'string' ? await acaoTorneio(code, acao) : 'remover' in acao ? await removerDoTorneio(code, acao.remover) : 'manual' in acao ? await largadaTorneio(code, acao.manual) : await goTorneio(code, ondeDoGo(acao.go));
    if (!alive) return;
    e.ocupado = false;
    e.confirmarCancelar = false;
    if (r.ok) aplicar(r.data);
    else e.erro = `${r.error.charAt(0).toUpperCase()}${r.error.slice(1)}.`;
    draw();
  }

  function aplicar(novo: TorneioPublico) {
    t = novo;
    offset = novo.serverNow - Date.now();
  }

  main.addEventListener('click', onClick);
  function onClick(ev: MouseEvent) {
    const alvo = ev.target as HTMLElement;
    const rem = alvo.closest<HTMLElement>('[data-tn-remover]');
    if (rem) return void agir({ remover: rem.dataset.tnRemover! });
    const go = alvo.closest<HTMLElement>('[data-tn-go]');
    if (go) return void agir({ go: go.dataset.tnGo! });
    const lg = alvo.closest<HTMLElement>('[data-tn-largada]');
    if (lg) return void agir({ manual: lg.dataset.tnLargada === 'manual' });
    const b = alvo.closest<HTMLElement>('[data-tn]')?.dataset.tn;
    if (!b) return;
    if (b === 'entrar') return void entrar();
    if (b === 'pedir-cancelar' || b === 'nao-cancelar') {
      e.confirmarCancelar = b === 'pedir-cancelar';
      return draw();
    }
    void agir(b as AcaoTorneio);
  }

  async function load() {
    if (!alive) return;
    if (!document.hidden || !t) {
      const r = await getTorneio(code);
      if (!alive) return;
      if (r.ok) {
        aplicar(r.data);
        draw();
        // Campeonato acabado não muda mais.
        if (r.data.status === 'encerrado' || r.data.status === 'cancelado') return;
      } else if (r.status === 404) {
        main.innerHTML = casca('<h1>Campeonato</h1><p class="muted">Esse campeonato não foi encontrado. Confira o link.</p><p><a class="btn" href="#/torneio">← Campeonatos</a></p>');
        return;
      } else if (!t) {
        main.innerHTML = casca('<h1>Campeonato</h1><p class="muted">Sem conexão com o servidor agora. Tentando de novo…</p>');
      }
    }
    poll = window.setTimeout(() => void load(), TORNEIO_MS);
  }

  main.innerHTML = casca('<h1>Campeonato</h1><p class="muted">Abrindo o campeonato…</p>');
  segundo = window.setInterval(tique, 1000);
  void load();
  return () => {
    alive = false;
    main.removeEventListener('click', onClick);
    window.clearTimeout(poll);
    window.clearInterval(segundo);
  };
}

// ------------------------------------------------------------------ #/torneio (criar, entrar, meus)

export function meusTorneiosHtml(lista: MeuTorneio[]): string {
  if (!lista.length) return '';
  return `<h2>Seus campeonatos</h2><ul class="tn-meus">${lista
    .map((x) => `<li><a href="${hrefTorneio(x.code)}"><b>${esc(x.nome)}</b><span class="tn-status tn-status-${x.status}">${ROTULO[x.status]}</span><span class="muted">${x.inscritos} ${x.inscritos === 1 ? 'inscrito' : 'inscritos'}</span></a></li>`)
    .join('')}</ul>`;
}

export function mountTorneios(main: HTMLElement): () => void {
  let alive = true;
  if (!onlineEnabled()) {
    main.innerHTML = '<section class="card torneio"><h1>🏆 Campeonato</h1><p class="muted">Os campeonatos precisam do servidor, que não está ligado nesta cópia do site.</p></section>';
    return () => {};
  }
  const conta = getAccount();
  main.innerHTML = `<section class="card torneio">
      <p class="eyebrow">Modo streamer · Duelo de Mapas em mata-mata</p>
      ${streamModesHtml('campeonato')}
      <h1>🏆 Campeonato</h1>
      <p class="lead">Monte uma chave com a galera: você cria, manda o link e o site cuida das partidas. Quem organiza (e quem joga) pode assistir a todas as partidas ao vivo, numa tela só. Bom para fazer em live.</p>
      <div class="tn-duas">
        <form class="tn-criar" data-tn-criar>
          <h2>Criar um campeonato</h2>
          ${conta ? '' : '<p class="muted">Entre na sua conta (ou crie um apelido) para criar.</p>'}
          <label>Nome<input type="text" name="nome" maxlength="${TORNEIO_NOME_MAX}" minlength="3" required placeholder="Copa do chat" autocomplete="off" /></label>
          <label>Vagas<select name="vagas">${TORNEIO_VAGAS.map((v) => `<option value="${v}"${v === 8 ? ' selected' : ''}>até ${v} jogadores</option>`).join('')}</select></label>
          <label class="tn-check"><input type="checkbox" name="finalMd3" checked /> Final em melhor de 3</label>
          <label>Largada das partidas<select name="largada"><option value="manual" selected>Eu dou o GO em cada partida</option><option value="auto">Automática (abre sozinha)</option></select></label>
          <label class="tn-check"><input type="checkbox" name="participar" /> Eu também vou jogar</label>
          <p class="tn-erro" role="alert" data-tn-erro></p>
          <button type="submit" class="btn primary"${conta ? '' : ' disabled'}>Criar campeonato</button>
        </form>
        <form class="tn-entrar" data-tn-codigo>
          <h2>Entrar em um</h2>
          <p class="muted">Recebeu um link? É só abrir. Ou digite o código de 6 letras:</p>
          <label>Código<input type="text" name="code" maxlength="6" required placeholder="ABC234" autocomplete="off" autocapitalize="characters" /></label>
          <button type="submit" class="btn">Abrir</button>
        </form>
      </div>
      <div data-tn-meus></div>
      ${regrasTorneioHtml()}
    </section>`;

  const erro = main.querySelector<HTMLElement>('[data-tn-erro]')!;
  main.querySelector<HTMLFormElement>('[data-tn-criar]')!.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = ev.currentTarget as HTMLFormElement;
    const d = new FormData(f);
    const btn = f.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    btn.disabled = true;
    erro.textContent = '';
    const r = await criarTorneio({ nome: String(d.get('nome') ?? ''), vagas: Number(d.get('vagas')), finalMd3: d.get('finalMd3') !== null, participar: d.get('participar') !== null, manual: d.get('largada') !== 'auto' });
    if (!alive) return;
    if (r.ok) {
      location.hash = hrefTorneio(r.data.code);
      return;
    }
    btn.disabled = false;
    erro.innerHTML = `<span class="bad">${esc(r.error.charAt(0).toUpperCase() + r.error.slice(1))}.</span>`;
  });
  main.querySelector<HTMLFormElement>('[data-tn-codigo]')!.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const code = normalizeCode(String(new FormData(ev.currentTarget as HTMLFormElement).get('code') ?? ''));
    if (isRoomCode(code)) location.hash = hrefTorneio(code);
  });
  if (conta) {
    void getMeusTorneios().then((r) => {
      if (alive && r.ok) main.querySelector<HTMLElement>('[data-tn-meus]')!.innerHTML = meusTorneiosHtml(r.data.torneios);
    });
  }
  return () => {
    alive = false;
  };
}
