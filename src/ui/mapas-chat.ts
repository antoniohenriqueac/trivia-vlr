import { nomeExibido } from '../game/mapas';
import { PREFIXO_PADRAO, RespostasChat, TEMPOS_CHAT, lerComando, ordenarPlacar, somarRodada, type LinhaPlacar } from '../game/mapas-chat';
import { formatPoints } from '../game/scoring';
import { onlineEnabled } from '../online/api';
import { calloutsPt, mapasCallouts, mapasChatRevelar, mapasChatRodada, newSeed, type ChatRevelacao, type ChatRodada } from '../online/play';
import { cleanChannel } from '../online/subathon';
import { TwitchChat, type ChatStatus } from '../online/twitch-irc';
import { esc, loadingHtml } from './html';
import { creditosMapas, mapaDe, pistaHtml, pistaInteira, relogioRodada, urlAsset } from './mapas';
import { minimapaHtml, montarMinimapa, type Marca, type Minimapa } from './minimapa';

/**
 * Mapas no chat da live (`#/mapas/chat`). O streamer mostra a foto na tela; o chat da Twitch
 * responde `!r <callout>` (nome oficial: "a main", "mid top"…). Cada pessoa vale com a última
 * resposta da rodada. No fim do tempo o servidor revela o lugar e quanto vale cada callout
 * citado (pela distância até o lugar certo); o placar soma tudo. Sem ranking e sem login:
 * o chat é lido de forma anônima, como no Streamer vs Chat.
 */

const PREF_KEY = 'trivia-vlr:mapas-chat';
interface Pref {
  canal: string;
  prefixo: string;
  segundos: number;
}
function lerPref(): Pref {
  try {
    const p = JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}') as Partial<Pref>;
    return {
      canal: typeof p.canal === 'string' ? p.canal : '',
      prefixo: typeof p.prefixo === 'string' && p.prefixo.trim() ? p.prefixo : PREFIXO_PADRAO,
      segundos: TEMPOS_CHAT.includes(p.segundos as number) ? (p.segundos as number) : 30,
    };
  } catch {
    return { canal: '', prefixo: PREFIXO_PADRAO, segundos: 30 };
  }
}
function gravarPref(p: Pref) {
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify(p));
  } catch {
    /* sem storage */
  }
}

const STATUS: Record<ChatStatus, string> = {
  conectando: 'conectando ao chat…',
  online: 'chat conectado',
  reconectando: 'reconectando ao chat…',
  parado: 'chat desconectado',
};

export function mountMapasChat(root: HTMLElement): () => void {
  let vivo = true;
  let chat: TwitchChat | null = null;
  let pararRelogio = () => {};
  let mm: Minimapa | null = null;
  const fim = () => {
    pararRelogio();
    mm?.destroy();
    mm = null;
  };

  if (!onlineEnabled()) {
    root.innerHTML = `<section class="card prose"><p class="eyebrow">Mapas · Chat</p><h1>🗺️ Mapas no chat</h1>
      <p class="lead">Este modo precisa do servidor do Trivia VLR, que não está ativo nesta versão do site.</p>
      <a class="btn" href="#/mapas">Voltar</a></section>`;
    return () => {};
  }

  // ------------------------------------------------------------------ configuração
  function telaConfig(erro = '') {
    fim();
    const p = lerPref();
    root.innerHTML = `<section class="card mapas prose">
      <p class="eyebrow">Mapas · Beta · Para streamers</p>
      <h1>🗺️ Mapas no chat</h1>
      <p class="lead">Mostre a foto na live e o chat responde com o <b>callout</b>: <code>${esc(p.prefixo)} a main</code>,
        <code>${esc(p.prefixo)} mid top</code> ou em português, <code>${esc(p.prefixo)} a principal</code>… Quanto mais perto do lugar certo, mais pontos. A última resposta de cada pessoa
        na rodada é a que vale.</p>
      <form class="mp-chat-form" data-form>
        <label>Canal da Twitch <input id="mc-canal" required maxlength="60" autocomplete="off" placeholder="seu_canal" value="${esc(p.canal)}" /></label>
        <label>Comando <input id="mc-prefixo" maxlength="10" autocomplete="off" value="${esc(p.prefixo)}" /></label>
        <label>Tempo por rodada <select id="mc-tempo">${TEMPOS_CHAT.map(
          (s) => `<option value="${s}"${s === p.segundos ? ' selected' : ''}>${s} s</option>`,
        ).join('')}</select></label>
        <button class="btn primary" type="submit">Começar</button>
      </form>
      ${erro ? `<p class="mp-erro" role="alert">${esc(erro)}</p>` : ''}
      <p class="fine muted">O chat é lido sem login (só leitura). Partida de 10 rodadas, não entra no ranking. Dica: capture
        esta aba no OBS e deixe a lista de callouts aberta para o chat se guiar.</p>
    </section>${creditosMapas()}`;
    root.querySelector<HTMLFormElement>('[data-form]')!.addEventListener('submit', (e) => {
      e.preventDefault();
      const canal = cleanChannel(root.querySelector<HTMLInputElement>('#mc-canal')!.value);
      if (!canal) return telaConfig('Canal inválido: use o nome do canal na Twitch (3 a 25 letras, números ou _).');
      const prefixo = root.querySelector<HTMLInputElement>('#mc-prefixo')!.value.trim().toLowerCase() || PREFIXO_PADRAO;
      if (/\s/.test(prefixo)) return telaConfig('O comando não pode ter espaço.');
      const segundos = Number(root.querySelector<HTMLSelectElement>('#mc-tempo')!.value) || 30;
      const pref = { canal, prefixo, segundos };
      gravarPref(pref);
      void comecar(pref);
    });
  }

  // ------------------------------------------------------------------ partida
  let seed = '';
  let pref: Pref = lerPref();
  let callouts: Record<string, string[]> = {};
  let placar = new Map<string, LinhaPlacar>();
  let respostas = new RespostasChat();
  let rodada: ChatRodada | null = null;
  let aberta = false;
  let statusChat: ChatStatus = 'conectando';

  async function comecar(p: Pref) {
    pref = p;
    root.innerHTML = loadingHtml('Sorteando as fotos…');
    const [s, c] = await Promise.all([newSeed('mchat'), mapasCallouts()]);
    if (!vivo) return;
    if (!s.ok || !c.ok) return telaConfig('Não deu para falar com o servidor. Tente de novo.');
    seed = s.data;
    callouts = c.data;
    placar = new Map();
    chat?.close();
    chat = new TwitchChat(p.canal, {
      onStatus: (st) => {
        statusChat = st;
        const el = root.querySelector('[data-chat-status]');
        if (el) el.textContent = STATUS[st];
      },
      onEvent: (ev) => {
        if (!aberta || !rodada) return;
        if (ev.kind === 'message') {
          const t = lerComando(ev.text, pref.prefixo);
          if (t === null) return;
          if (respostas.responder(ev.userId, ev.name || ev.login, t, callouts[rodada.atual.mapa] ?? [], calloutsPt(rodada.atual.mapa))) desenharVotos();
        } else if (ev.kind === 'clearchat' && ev.userId) {
          respostas.remover(ev.userId);
          desenharVotos();
        }
      },
    });
    void abrirRodada(0);
  }

  async function abrirRodada(i: number) {
    fim();
    root.innerHTML = loadingHtml(`Rodada ${i + 1}…`);
    const r = await mapasChatRodada(seed, i);
    if (!vivo) return;
    if (!r.ok) return telaConfig(r.error || 'Não deu para carregar a rodada.');
    rodada = r.data;
    respostas = new RespostasChat();
    aberta = true;
    const mapa = mapaDe(r.data.atual.mapa);
    root.innerHTML = `<section class="card mapas mp-chat">
      <div class="mp-status">
        <span>Rodada <b>${i + 1}</b> de <b>${r.data.total}</b> · <b>${esc(mapa.nome)}</b></span>
        <span class="muted" data-chat-status>${STATUS[statusChat]}</span>
      </div>
      <p class="mp-chat-cmd">Responda no chat: <code>${esc(pref.prefixo)} &lt;callout&gt;</code></p>
      <div class="mp-jogo">
        <div class="mp-pista">${pistaHtml(r.data.atual)}<div class="mp-tempo" data-tempo></div></div>
        <div class="mp-lado">
          ${minimapaHtml(mapa, urlAsset(mapa.minimapa))}
          <div class="mp-acoes" data-acoes>
            <div class="mp-chat-votos" data-votos aria-live="polite"></div>
            <button class="btn" type="button" data-encerrar>Encerrar rodada agora</button>
          </div>
        </div>
      </div>
    </section>${placarHtml()}`;
    mm = montarMinimapa(root.querySelector<HTMLElement>('[data-minimapa]')!);
    desenharVotos();
    pararRelogio = relogioRodada(root.querySelector('[data-tempo]'), pref.segundos, () => void revelar(i));
    root.querySelector('[data-encerrar]')!.addEventListener('click', () => {
      pararRelogio();
      void revelar(i);
    });
  }

  function desenharVotos() {
    const el = root.querySelector<HTMLElement>('[data-votos]');
    if (!el) return;
    const n = respostas.total;
    const top = respostas.contagem().slice(0, 5);
    el.innerHTML = `<p><b>${n}</b> ${n === 1 ? 'resposta' : 'respostas'}</p>${
      top.length ? `<ol class="mp-chat-lista">${top.map((t) => `<li>${esc(rodada ? (calloutsPt(rodada.atual.mapa)[t.callout] ?? t.callout) : t.callout)} <b>${t.votos}</b></li>`).join('')}</ol>` : ''
    }`;
  }

  async function revelar(i: number) {
    if (!aberta || !rodada) return;
    aberta = false;
    const pessoas = respostas.pessoas();
    const nomes = respostas.contagem().map((c) => c.callout).slice(0, 60);
    const btn = root.querySelector<HTMLButtonElement>('[data-encerrar]');
    if (btn) btn.disabled = true;
    const r = await mapasChatRevelar(seed, i, nomes);
    if (!vivo) return;
    if (!r.ok) {
      aberta = true;
      if (btn) btn.disabled = false;
      const v = root.querySelector('[data-votos]');
      v?.insertAdjacentHTML('beforeend', `<p class="mp-erro">${esc(r.error || 'Falhou ao revelar.')} Tente de novo.</p>`);
      return;
    }
    const pts = new Map(r.data.nomes.map((n) => [n.nome, n.pontos]));
    somarRodada(placar, pessoas, pts);
    mostrarRevelacao(r.data, pessoas.length, i);
  }

  function mostrarRevelacao(r: ChatRevelacao, nPessoas: number, i: number) {
    const rev = r.revelada;
    pararRelogio();
    const tempo = root.querySelector<HTMLElement>('[data-tempo]');
    if (tempo) tempo.innerHTML = '';
    pistaInteira(root);
    const votos = new Map(respostas.contagem().map((c) => [c.callout, c.votos]));
    const pt = calloutsPt(rev.mapa);
    const nomePt = (en: string) => pt[en] ?? en;
    const marcas: Marca[] = r.nomes
      .filter((n) => n.x !== null && n.y !== null && n.nome !== rev.nome)
      .slice(0, 8)
      .map((n) => ({ p: { x: n.x!, y: n.y! }, tipo: 'outro', rotulo: `${nomePt(n.nome)} (${votos.get(n.nome) ?? 0})` }));
    mm?.revelar({ x: rev.x, y: rev.y }, marcas);
    const acertos = votos.get(rev.nome) ?? 0;
    const melhores = [...r.nomes].sort((a, b) => b.pontos - a.pontos).slice(0, 5);
    const ultima = i + 1 >= r.total;
    const acoes = root.querySelector<HTMLElement>('[data-acoes]')!;
    acoes.innerHTML = `<div class="mp-revela" role="status">
        <p class="mp-revela-nome">${esc(nomeExibido(rev))} <span class="muted">· ${esc(mapaDe(rev.mapa).nome)}</span></p>
        <p class="mp-revela-num"><span><b>${acertos}</b> de ${nPessoas} cravaram</span></p>
      </div>
      ${
        melhores.length
          ? `<ol class="mp-chat-lista">${melhores
              .map((m) => `<li>${esc(nomePt(m.nome))} <span class="muted">(${votos.get(m.nome) ?? 0})</span> <b>+${formatPoints(m.pontos)}</b></li>`)
              .join('')}</ol>`
          : '<p class="muted">Ninguém respondeu nesta rodada.</p>'
      }
      <button class="btn primary" type="button" data-prox>${ultima ? 'Ver placar final' : 'Próxima rodada'}</button>`;
    acoes.querySelector('[data-prox]')!.addEventListener('click', () => (ultima ? telaFinal() : void abrirRodada(i + 1)));
    const pl = root.querySelector('[data-placar]');
    if (pl) pl.outerHTML = placarHtml();
  }

  function placarHtml(final = false): string {
    const linhas = ordenarPlacar(placar).slice(0, final ? 20 : 10);
    return `<section class="card mp-chat-placar" data-placar>
      <h2>${final ? 'Placar final' : 'Placar do chat'}</h2>
      ${
        linhas.length
          ? `<ol class="res-list">${linhas
              .map(
                (l, k) =>
                  `<li><span>${k + 1}. <b>${esc(l.nome)}</b>${l.cravadas ? ` <span class="muted">· ${l.cravadas} 🎯</span>` : ''}</span> <b>${formatPoints(l.pontos)}</b></li>`,
              )
              .join('')}</ol>`
          : '<p class="muted">Ainda sem pontos.</p>'
      }
    </section>`;
  }

  function telaFinal() {
    fim();
    chat?.close();
    chat = null;
    root.innerHTML = `<section class="card result mapas">
      <p class="eyebrow">Mapas no chat</p>
      <h1>Fim de partida!</h1>
      <div class="mp-acoes"><button class="btn primary" type="button" data-de-novo>Jogar de novo</button>
        <a class="btn" href="#/mapas">Voltar aos Mapas</a></div>
    </section>${placarHtml(true)}${creditosMapas()}`;
    root.querySelector('[data-de-novo]')!.addEventListener('click', () => void comecar(pref));
  }

  telaConfig();
  return () => {
    vivo = false;
    fim();
    chat?.close();
  };
}
