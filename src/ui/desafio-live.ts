import { AGENTES_DIA } from '../data/agentes-dia';
import { ARMAS_DIA } from '../data/armas-dia';
import type { PlayerOption } from '../data/players';
import { ATRIBUTOS_AG } from '../game/agente';
import { ATRIBUTOS_ARMA } from '../game/arma';
import { ATRIBUTOS, jogadorExato } from '../game/jogador';
import { addDays, formatDateBR } from '../game/daily';
import { abrirChat, canalInfo, conferirKick } from '../online/chat-fonte';
import type { ChatSource, ChatStatus } from '../online/twitch-irc';
import { desafioDeHoje, palpiteDesafio, revelarDesafio, type RespostaRodada, type ResultadoPalpite, type RodadaDesafio } from '../online/desafio-live';
import { jogadorPlayers } from '../online/play';
import { ROTULOS as ROT_AG, valorCelula as celAg } from './agente';
import { ROTULOS as ROT_ARMA, valorCelula as celArma } from './arma';
import { ROTULOS as ROT_JOG, valorCelula as celJog } from './jogador';
import { esc, loadingHtml, shareOrCopy } from './html';
import { campoCanalHtml, canalHtml, ligarCampoCanal } from './plataforma';

/**
 * #/admin/live — prévia do "Desafio do dia na live", só para o dono do site. 5 rodadas do dia (Agente, Arma, Frase,
 * Jogador e Ranking), sorteadas no servidor à parte das diárias. O chat da Twitch/Kick chuta digitando o nome no chat
 * (cada mensagem que é um nome conhecido vira um palpite); o streamer chuta pelo campo da tela. Todo palpite aparece
 * com as cores para todo mundo, e quem acertar primeiro leva a rodada: o placar é streamer x chat, e quem do chat
 * acertou ganha ponto no ranking do chat (do dia e da semana, guardado neste navegador, por canal).
 * Sem canal, dá para testar com o campo "simular o chat".
 */

const NOME_JOGO: Record<RodadaDesafio['jogo'], { emoji: string; nome: string; pede: string }> = {
  agente: { emoji: '🧑‍🚀', nome: 'Agente', pede: 'Qual é o agente secreto? Digitem o nome no chat.' },
  arma: { emoji: '🔫', nome: 'Arma', pede: 'Qual é a arma secreta? Digitem o nome no chat.' },
  frase: { emoji: '💬', nome: 'Frase', pede: 'Qual agente fala isso no jogo? Digitem o nome no chat.' },
  jogador: { emoji: '🕵️', nome: 'Jogador', pede: 'Qual é o pro player secreto? Digitem o nick no chat.' },
  ranking: { emoji: '📊', nome: 'Ranking', pede: 'Quem está no top 5? Digitem os nicks no chat: cada um que entrar vale ponto.' },
};
const STATUS: Record<ChatStatus, string> = { conectando: 'conectando…', online: 'chat conectado', reconectando: 'reconectando…', parado: 'chat desligado' };
const STREAMER = '__streamer__';
const CHAVE_CANAL = 'triviavlr:desafio-live:canal';

interface Tentativa {
  quem: string;
  streamer: boolean;
  id: string;
  nome: string;
  r: ResultadoPalpite;
}

interface EstadoRodada {
  tentativas: Tentativa[];
  /** Ids já chutados (cada nome só é conferido uma vez por rodada). */
  feitos: Set<string>;
  /** Quem acertou (Agente, Arma, Frase, Jogador). */
  vencedor: { quem: string; streamer: boolean } | null;
  /** Ranking: quem achou cada lugar do top 5 (por índice da opção). */
  achados: Map<number, { lugar: number; quem: string; streamer: boolean }>;
  resposta: RespostaRodada | null;
  fim: boolean;
}

const novaRodada = (): EstadoRodada => ({ tentativas: [], feitos: new Set(), vencedor: null, achados: new Map(), resposta: null, fim: false });

/** Segunda-feira da semana da data (a semana do ranking do chat vai de segunda a domingo). */
function segundaDa(date: string): string {
  const dia = new Date(`${date}T12:00:00Z`).getUTCDay(); // 0 = domingo
  return addDays(date, -((dia + 6) % 7));
}

/** Pontos do chat por dia, por canal: { "AAAA-MM-DD": { nome: pontos } }. */
function lerPontos(canal: string): Record<string, Record<string, number>> {
  try {
    const v = JSON.parse(localStorage.getItem(`triviavlr:desafio-live:pontos:${canal}`) ?? '{}') as unknown;
    return v && typeof v === 'object' ? (v as Record<string, Record<string, number>>) : {};
  } catch {
    return {};
  }
}
function gravarPontos(canal: string, date: string, dia: Record<string, number>) {
  try {
    const todos = lerPontos(canal);
    todos[date] = dia;
    const limite = addDays(date, -21);
    for (const d of Object.keys(todos)) if (d < limite) delete todos[d];
    localStorage.setItem(`triviavlr:desafio-live:pontos:${canal}`, JSON.stringify(todos));
  } catch {
    /* sem espaço: tudo bem, é só a prévia */
  }
}

export function mountDesafioLive(root: HTMLElement): () => void {
  let vivo = true;
  let chat: ChatSource | null = null;
  let statusChat: ChatStatus = 'parado';
  let canal = '';
  let date = '';
  let rodadas: RodadaDesafio[] = [];
  let estados: EstadoRodada[] = [];
  let atual = 0;
  let jogadores: PlayerOption[] = [];
  /** Os palpites vão um de cada vez, na ordem em que chegaram (quem chutou primeiro, acertou primeiro). */
  let fila: Promise<void> = Promise.resolve();

  // ------------------------------------------------------------------ começo

  function telaConfig(erro = '') {
    let salvo = '';
    try {
      salvo = localStorage.getItem(CHAVE_CANAL) ?? '';
    } catch {
      /* ignore */
    }
    root.innerHTML = `
      <section class="card dl">
        <p class="eyebrow">Prévia · só você vê</p>
        <h1>🎬 Desafio do dia na live</h1>
        <p class="lead">5 rodadas novas todo dia (Agente, Arma, Frase, Jogador e Ranking), as mesmas para qualquer streamer e
          diferentes das diárias do site. O chat chuta digitando o nome no chat da live; você chuta pelo campo da tela. Todo
          palpite aparece com as cores, e quem acertar primeiro leva a rodada.</p>
        ${erro ? `<p class="bad" role="alert">${esc(erro)}</p>` : ''}
        <form data-form class="dl-form">
          ${campoCanalHtml('dl-canal', salvo)}
          <div class="hero-actions">
            <button class="btn primary" type="submit">Conectar o chat e começar</button>
            <button class="btn" type="button" data-sem-chat>Testar sem chat</button>
          </div>
        </form>
        <p class="fine muted">O chat é lido sem login (só leitura). Cada mensagem que é um nome conhecido vira um palpite daquela
          pessoa. Nada disso entra no ranking do site; o ranking do chat fica guardado neste navegador, por canal.</p>
      </section>`;
    const campo = ligarCampoCanal(root, 'dl-canal');
    root.querySelector('[data-sem-chat]')!.addEventListener('click', () => void comecar(''));
    root.querySelector<HTMLFormElement>('[data-form]')!.addEventListener('submit', (e) => {
      e.preventDefault();
      const c = campo.canal();
      if (!c.ok) return telaConfig(c.erro);
      try {
        localStorage.setItem(CHAVE_CANAL, c.canal);
      } catch {
        /* ignore */
      }
      if (!c.canal.startsWith('kick:')) return void comecar(c.canal);
      void conferirKick(c.canal).then((erro) => {
        if (!vivo) return;
        if (erro) telaConfig(erro);
        else void comecar(c.canal);
      });
    });
  }

  async function comecar(c: string) {
    root.innerHTML = loadingHtml('Buscando o desafio de hoje…');
    const [d, js] = await Promise.all([desafioDeHoje(), jogadorPlayers()]);
    if (!vivo) return;
    if (!d.ok) return telaConfig(d.status === 403 ? 'Só a conta do dono do site abre a prévia.' : d.error);
    if (!js.ok) return telaConfig(js.error);
    jogadores = js.data;
    date = d.data.date;
    rodadas = d.data.rodadas;
    estados = rodadas.map(novaRodada);
    atual = 0;
    canal = c;
    chat?.close();
    chat = null;
    statusChat = 'parado';
    if (canal)
      chat = abrirChat(canal, {
        onStatus: (st) => {
          statusChat = st;
          const el = root.querySelector('[data-chat-status]');
          if (el) el.textContent = STATUS[st];
        },
        onEvent: (ev) => {
          if (ev.kind === 'message') receber(ev.name || ev.login, ev.text, false);
        },
      });
    render();
  }

  // ------------------------------------------------------------------ palpites

  /** O nome digitado → id do palpite na rodada atual (ou null se não é um nome desta rodada). */
  function reconhecer(texto: string): { id: string; nome: string } | null {
    const r = rodadas[atual];
    const t = texto.trim().slice(0, 40);
    if (!t) return null;
    if (r.jogo === 'agente' || r.jogo === 'frase') {
      const a = jogadorExato(t, AGENTES_DIA);
      return a ? { id: a.id, nome: a.nome } : null;
    }
    if (r.jogo === 'arma') {
      const a = jogadorExato(t, ARMAS_DIA);
      return a ? { id: a.id, nome: a.nome } : null;
    }
    if (r.jogo === 'jogador') {
      const p = jogadorExato(t, jogadores);
      return p ? { id: p.id, nome: p.nome } : null;
    }
    const ops = r.opcoes.map((o, i) => ({ id: String(i), nome: o.nome }));
    return jogadorExato(t, ops) ?? null;
  }

  function receber(quem: string, texto: string, streamer: boolean) {
    const e = estados[atual];
    if (!e || e.fim) return;
    const alvo = reconhecer(texto);
    if (!alvo) return;
    const rodada = atual;
    fila = fila.then(() => conferir(rodada, alvo, quem, streamer));
  }

  async function conferir(rodada: number, alvo: { id: string; nome: string }, quem: string, streamer: boolean) {
    const e = estados[rodada];
    if (!vivo || e.fim || e.feitos.has(alvo.id)) return;
    e.feitos.add(alvo.id);
    const r = await palpiteDesafio(rodada, alvo.id);
    if (!vivo) return;
    if (!r.ok) {
      e.feitos.delete(alvo.id);
      aviso(r.status === 0 ? 'Sem conexão: um palpite não foi conferido.' : r.error);
      return;
    }
    e.tentativas.push({ quem, streamer, id: alvo.id, nome: alvo.nome, r: r.data });
    if (rodadas[rodada].jogo === 'ranking') {
      const lugar = r.data.lugar ?? -1;
      if (lugar >= 0) e.achados.set(Number(alvo.id), { lugar, quem, streamer });
      if (e.achados.size === 5) await fecharRodada(rodada);
    } else if (r.data.acertou) {
      e.vencedor = { quem, streamer };
      await fecharRodada(rodada);
    }
    if (rodada === atual) render();
  }

  async function fecharRodada(rodada: number) {
    const e = estados[rodada];
    if (e.fim) return;
    e.fim = true;
    const r = await revelarDesafio(rodada);
    if (r.ok) e.resposta = r.data;
    contarPontos();
  }

  /** Pontos do chat de hoje: 1 por rodada acertada e, no Ranking, 1 por jogador do top 5 achado. */
  function pontosDeHoje(): Record<string, number> {
    const p: Record<string, number> = {};
    const soma = (quem: string) => (p[quem] = (p[quem] ?? 0) + 1);
    for (const e of estados) {
      if (e.vencedor && !e.vencedor.streamer) soma(e.vencedor.quem);
      for (const a of e.achados.values()) if (!a.streamer) soma(a.quem);
    }
    return p;
  }

  function contarPontos() {
    if (canal) gravarPontos(canal, date, pontosDeHoje());
  }

  /** Quem levou cada rodada: o streamer, o chat ou ninguém (revelada sem acerto). No Ranking, quem achou mais. */
  function donoDaRodada(e: EstadoRodada, jogo: RodadaDesafio['jogo']): 'streamer' | 'chat' | null {
    if (!e.fim) return null;
    if (jogo !== 'ranking') return e.vencedor ? (e.vencedor.streamer ? 'streamer' : 'chat') : null;
    const s = [...e.achados.values()].filter((a) => a.streamer).length;
    const c = e.achados.size - s;
    return s === c ? (s ? 'chat' : null) : s > c ? 'streamer' : 'chat';
  }

  function placar() {
    let s = 0;
    let c = 0;
    estados.forEach((e, i) => {
      const d = donoDaRodada(e, rodadas[i].jogo);
      if (d === 'streamer') s++;
      else if (d === 'chat') c++;
    });
    return { s, c };
  }

  let avisoTimer = 0;
  function aviso(msg: string) {
    const el = root.querySelector<HTMLElement>('[data-aviso]');
    if (!el) return;
    el.textContent = msg;
    window.clearTimeout(avisoTimer);
    avisoTimer = window.setTimeout(() => (el.textContent = ''), 4000);
  }

  // ------------------------------------------------------------------ tela

  function linhaHtml(t: Tentativa): string {
    const quem = `<span class="dl-quem${t.streamer ? ' dl-quem-st' : ''}">${t.streamer ? '🎥 você' : esc(t.quem)}</span>`;
    const l = t.r.linha;
    let cells = '';
    if (l && 'agente' in l)
      cells = l.cells.map((c, i) => celula(ROT_AG[c.attr].curto, celAg(l.agente, c.attr).html, c.cor, c.seta, i)).join('');
    else if (l && 'arma' in l)
      cells = l.cells.map((c, i) => celula(ROT_ARMA[c.attr].curto, celArma(l.arma, c.attr).html, c.cor, c.seta, i)).join('');
    else if (l && 'player' in l)
      cells = l.cells.map((c, i) => celula(ROT_JOG[c.attr].curto, celJog(l.player, c.attr).html, c.cor, c.seta, i)).join('');
    return `<div class="jd-row${t.r.acertou ? ' dl-certa' : ''}" role="row">
      <div class="jd-name" role="rowheader">${esc(t.nome)} ${quem}</div>${cells}</div>`;
  }

  const celula = (rotulo: string, html: string, cor: string, seta: string | null, i: number) =>
    `<div class="jd-cell jd-${cor}" role="cell" style="--i:${i}" title="${esc(rotulo)}"><span class="jd-val">${html}</span>${
      seta === 'cima' ? '<span class="jd-seta" aria-hidden="true">↑</span>' : seta === 'baixo' ? '<span class="jd-seta" aria-hidden="true">↓</span>' : ''
    }</div>`;

  function corpoRodada(r: RodadaDesafio, e: EstadoRodada): string {
    if (r.jogo === 'frase') {
      const erros = e.tentativas.filter((t) => !t.r.acertou);
      return `<figure class="fr-fala"><blockquote class="fr-en" lang="en">“${esc(r.en)}”</blockquote><figcaption class="fr-pt">${esc(r.pt)}</figcaption></figure>
        ${erros.length ? `<p class="dl-errados" aria-label="Agentes que não são">${erros.map((t) => `<span>${esc(t.nome)}</span>`).join('')}</p>` : ''}`;
    }
    if (r.jogo === 'ranking') {
      const porLugar = new Map([...e.achados.entries()].map(([op, a]) => [a.lugar, { ...a, op }]));
      const fora = new Set(e.tentativas.filter((t) => (t.r.lugar ?? -1) < 0).map((t) => Number(t.id)));
      const top = e.resposta?.top5;
      return `<div class="rd-q"><p class="rd-q-titulo">${esc(r.titulo)}</p><p class="rd-q-evento">${esc(r.evento)}</p>
          <p class="rd-q-explica">${esc(r.explica)}${r.media ? ' · só quem jogou 200 rounds ou mais' : ''}</p></div>
        <ol class="dl-top">${[0, 1, 2, 3, 4]
          .map((l) => {
            const a = porLugar.get(l);
            const nome = a ? r.opcoes[a.op].nome : top ? top[l].nome : '';
            const valor = top ? ` <b>${esc(top[l].valor)}</b>` : '';
            return `<li class="${a ? 'jd-certo' : top ? 'dl-perdido' : ''}"><span class="rd-pos">${l + 1}º</span>${
              nome ? `<span class="dl-top-nome">${esc(nome)}${valor}</span>${a ? `<span class="dl-quem${a.streamer ? ' dl-quem-st' : ''}">${a.streamer ? '🎥 você' : esc(a.quem)}</span>` : ''}` : '<span class="muted">?</span>'
            }</li>`;
          })
          .join('')}</ol>
        <div class="rd-ops dl-ops">${r.opcoes
          .map((o, i) => `<span class="rd-op${e.achados.has(i) ? ' dl-achado' : fora.has(i) ? ' rd-fora' : ''}">${esc(o.nome)}<small>${esc(o.time)}</small></span>`)
          .join('')}</div>`;
    }
    const atributos = r.jogo === 'agente' ? ATRIBUTOS_AG.map((a) => ROT_AG[a].curto) : r.jogo === 'arma' ? ATRIBUTOS_ARMA.map((a) => ROT_ARMA[a].curto) : ATRIBUTOS.map((a) => ROT_JOG[a].curto);
    return e.tentativas.length
      ? `<div class="jd-board" role="table" aria-label="Palpites">
          <div class="jd-head" role="row"><span class="jd-name" role="columnheader">Palpite</span>${atributos.map((a) => `<span role="columnheader">${esc(a)}</span>`).join('')}</div>
          ${[...e.tentativas].reverse().map(linhaHtml).join('')}</div>`
      : '<p class="jd-empty">Ninguém chutou ainda.</p>';
  }

  function fimRodadaHtml(r: RodadaDesafio, e: EstadoRodada): string {
    if (!e.fim) return '';
    const resp = e.resposta;
    if (r.jogo === 'ranking') {
      const d = donoDaRodada(e, 'ranking');
      return `<p class="dl-fim">${e.achados.size === 5 ? 'Top 5 completo!' : 'Revelado.'} ${d === 'streamer' ? '🎥 Rodada sua.' : d === 'chat' ? '💬 Rodada do chat.' : ''}</p>`;
    }
    const quem = e.vencedor ? (e.vencedor.streamer ? '🎥 Você acertou primeiro!' : `💬 ${esc(e.vencedor.quem)} acertou primeiro!`) : 'Ninguém acertou.';
    return `<p class="dl-fim">${quem} Era <b>${esc(resp?.nome ?? '?')}</b>${resp?.situacao ? ` <span class="muted">(${esc(resp.situacao.toLowerCase())})</span>` : ''}.</p>`;
  }

  function rankingChatHtml(): string {
    const hoje = Object.entries(pontosDeHoje()).sort((a, b) => b[1] - a[1]);
    let semana: [string, number][] = [];
    if (canal) {
      const seg = segundaDa(date);
      const tot: Record<string, number> = {};
      const todos = { ...lerPontos(canal), [date]: pontosDeHoje() };
      for (const [d, p] of Object.entries(todos)) if (d >= seg && d <= date) for (const [n, v] of Object.entries(p)) tot[n] = (tot[n] ?? 0) + v;
      semana = Object.entries(tot).sort((a, b) => b[1] - a[1]);
    }
    const lista = (xs: [string, number][]) =>
      xs.length ? `<ol class="dl-rank">${xs.slice(0, 5).map(([n, v]) => `<li><span>${esc(n)}</span><b>${v}</b></li>`).join('')}</ol>` : '<p class="fine muted">Ninguém pontuou ainda.</p>';
    return `<div class="dl-ranks">
        <div><h3>Top do chat hoje</h3>${lista(hoje)}</div>
        ${canal ? `<div><h3>Top da semana</h3>${lista(semana)}</div>` : ''}
      </div>`;
  }

  function textoShare(): string {
    const { s, c } = placar();
    const linha = estados
      .map((e, i) => {
        const d = donoDaRodada(e, rodadas[i].jogo);
        return d === 'streamer' ? '🎥' : d === 'chat' ? '💬' : '⬛';
      })
      .join('');
    const nome = canal ? canalInfo(canal).rotulo : 'a live';
    return `Desafio do dia na live · ${formatDateBR(date)}\n${nome}: streamer ${s} x ${c} chat\n${linha}`;
  }

  function render() {
    if (!vivo) return;
    // Os palpites do chat redesenham a tela a toda hora: guarda o que você estava digitando e onde estava o cursor.
    const guardados = ['#dl-voce', '[data-sim-quem]', '[data-sim-msg]'].map((q) => {
      const el = root.querySelector<HTMLInputElement>(q);
      return { q, v: el?.value ?? null, foco: !!el && document.activeElement === el };
    });
    const simAberto = root.querySelector<HTMLDetailsElement>('.dl-sim')?.open;
    const r = rodadas[atual];
    const e = estados[atual];
    const { s, c } = placar();
    const todasFim = estados.every((x) => x.fim);
    const n = NOME_JOGO[r.jogo];
    const classe = r.jogo === 'agente' ? 'ag' : r.jogo === 'arma' ? 'arma' : '';
    root.innerHTML = `
      <section class="card jd dl ${classe}">
        <div class="dl-topo">
          <p class="eyebrow">Desafio do dia na live · ${formatDateBR(date)} · prévia</p>
          <p class="dl-canal">${canal ? `${canalHtml(canalInfo(canal).rotulo, canalInfo(canal).plataforma)} <span data-chat-status>${STATUS[statusChat]}</span>` : 'sem chat (teste)'}</p>
        </div>
        <div class="dl-placar" aria-label="Placar"><span>🎥 Streamer <b>${s}</b></span><span class="muted">x</span><span><b>${c}</b> Chat 💬</span></div>
        <nav class="dl-rodadas" aria-label="Rodadas">${rodadas
          .map((x, i) => {
            const d = donoDaRodada(estados[i], x.jogo);
            return `<button type="button" class="dl-rod${i === atual ? ' on' : ''}${d ? ` dl-rod-${d}` : estados[i].fim ? ' dl-rod-ninguem' : ''}" data-rod="${i}">${NOME_JOGO[x.jogo].emoji} ${i + 1}. ${NOME_JOGO[x.jogo].nome}</button>`;
          })
          .join('')}</nav>
        <h2 class="dl-pede">${n.emoji} ${esc(n.pede)}</h2>
        ${fimRodadaHtml(r, e)}
        ${corpoRodada(r, e)}
        ${
          e.fim
            ? ''
            : `<form class="guess dl-voce" data-voce autocomplete="off">
                <label class="sr-only" for="dl-voce">Seu palpite</label>
                <input id="dl-voce" list="dl-nomes" placeholder="Seu palpite (streamer)…" autocapitalize="off" spellcheck="false" />
                <datalist id="dl-nomes">${nomesDaRodada(r).map((x) => `<option value="${esc(x)}"></option>`).join('')}</datalist>
                <button class="btn primary" type="submit">Chutar</button>
              </form>`
        }
        <p class="feedback" role="status" aria-live="polite" data-aviso></p>
        <div class="hero-actions dl-acoes">
          ${e.fim ? '' : '<button class="btn" type="button" data-revelar>Revelar a resposta</button>'}
          ${atual < rodadas.length - 1 ? `<button class="btn${e.fim ? ' primary' : ''}" type="button" data-proxima>Próxima rodada →</button>` : ''}
        </div>
        <details class="dl-sim"${canal ? '' : ' open'}><summary>Simular o chat (teste)</summary>
          <form data-sim class="dl-sim-form" autocomplete="off">
            <input data-sim-quem placeholder="viewer" value="viewer1" maxlength="25" />
            <input data-sim-msg placeholder="mensagem, ex.: jett" maxlength="60" />
            <button class="btn small" type="submit">Mandar</button>
          </form>
        </details>
        ${rankingChatHtml()}
        ${
          todasFim
            ? `<div class="share"><pre class="share-text">${esc(textoShare())}</pre>
                <button class="btn primary" type="button" data-share>Copiar resultado</button><p class="fine" data-share-status></p></div>`
            : ''
        }
        <ul class="jd-legend" aria-label="Legenda">
          <li><span class="jd-dot jd-certo"></span>Igual</li>
          <li><span class="jd-dot jd-parcial"></span>Quase</li>
          <li><span class="jd-dot jd-errado"></span>Diferente</li>
          <li><b>↑ ↓</b> o certo é maior / menor</li>
        </ul>
      </section>`;
    if (simAberto !== undefined) root.querySelector<HTMLDetailsElement>('.dl-sim')!.open = simAberto;
    ligar();
    for (const g of guardados) {
      const el = root.querySelector<HTMLInputElement>(g.q);
      if (!el) continue;
      if (g.v !== null && g.q !== '#dl-voce') el.value = g.v;
      if (g.q === '#dl-voce' && g.v) el.value = g.v;
      if (g.foco) el.focus({ preventScroll: true });
    }
  }

  function nomesDaRodada(r: RodadaDesafio): string[] {
    if (r.jogo === 'agente' || r.jogo === 'frase') return AGENTES_DIA.map((a) => a.nome);
    if (r.jogo === 'arma') return ARMAS_DIA.map((a) => a.nome);
    if (r.jogo === 'ranking') return r.opcoes.map((o) => o.nome);
    return jogadores.map((p) => p.nome);
  }

  function ligar() {
    root.querySelectorAll<HTMLButtonElement>('[data-rod]').forEach((b) =>
      b.addEventListener('click', () => {
        atual = Number(b.dataset.rod);
        render();
      }),
    );
    root.querySelector('[data-proxima]')?.addEventListener('click', () => {
      atual = Math.min(rodadas.length - 1, atual + 1);
      render();
    });
    root.querySelector('[data-revelar]')?.addEventListener('click', () => {
      const rodada = atual;
      fila = fila.then(async () => {
        await fecharRodada(rodada);
        if (rodada === atual) render();
      });
    });
    const voce = root.querySelector<HTMLFormElement>('[data-voce]');
    voce?.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const input = voce.querySelector<HTMLInputElement>('input')!;
      const t = input.value;
      if (!reconhecer(t)) return aviso('Esse nome não é desta rodada.');
      const id = reconhecer(t)!.id;
      if (estados[atual].feitos.has(id)) return aviso('Esse já foi chutado.');
      input.value = '';
      receber(STREAMER, t, true);
    });
    const sim = root.querySelector<HTMLFormElement>('[data-sim]');
    sim?.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const quem = sim.querySelector<HTMLInputElement>('[data-sim-quem]')!.value.trim() || 'viewer';
      const msg = sim.querySelector<HTMLInputElement>('[data-sim-msg]')!;
      if (!reconhecer(msg.value)) aviso('O chat ignora mensagens que não são um nome desta rodada.');
      receber(quem, msg.value, false);
      msg.value = '';
      msg.focus();
    });
    root.querySelector('[data-share]')?.addEventListener('click', () => {
      void shareOrCopy(textoShare(), root.querySelector<HTMLElement>('[data-share-status]')!);
    });
  }

  telaConfig();
  return () => {
    vivo = false;
    chat?.close();
  };
}
