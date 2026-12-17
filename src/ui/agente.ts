import { fimDoDiaHtml, ligarContagem } from './fim-dia';
import { AGENTES_DIA, CONTINENTES_AGENTE, GENEROS, RADIANTE_TEXTO, type AgenteFicha } from '../data/agentes-dia';
import { FUNCOES } from '../data/players';
import { ATRIBUTOS_AG, MAX_PALPITES_AG, type AtributoAg, type CelulaAg } from '../game/agente';
import { dailyNumber, formatDateBR } from '../game/daily';
import { buscarJogadores, gradeEmoji, jogadorExato } from '../game/jogador';
import { shareAgenteText } from '../game/share';
import { computeJogadorStats, saveStore, type JogadorAndamento, type Store } from '../game/storage';
import { esc, loadingHtml, shareOrCopy, showFailure } from './html';
import { bandeira } from './jogador';
import { agenteState, anotarAcerto, isSeed, newSeed, type AgenteState as View, type GameRef } from '../online/play';
import { mountRankingPanel } from './ranking';

export interface AgenteOptions {
  mode: 'diaria' | 'livre';
  /** Data de hoje em America/Sao_Paulo (AAAA-MM-DD). */
  today: string;
}

const ROTULOS: Record<AtributoAg, { nome: string; curto: string }> = {
  funcao: { nome: 'Função', curto: 'Função' },
  genero: { nome: 'Gênero', curto: 'Gênero' },
  origem: { nome: 'Origem', curto: 'Origem' },
  radiante: { nome: 'Radiante?', curto: 'Radiante' },
  ano: { nome: 'Ano de lançamento', curto: 'Ano' },
};
const COR_TEXTO = { certo: 'certo', parcial: 'quase', errado: 'errado' } as const;

function valorCelula(a: AgenteFicha, attr: AtributoAg): { html: string; texto: string } {
  switch (attr) {
    case 'funcao': {
      const f = FUNCOES[a.funcao];
      return { html: `<span class="jd-full">${esc(f.nome)}</span><span class="jd-short">${esc(f.curto)}</span>`, texto: f.nome };
    }
    case 'genero':
      return { html: esc(GENEROS[a.genero]), texto: GENEROS[a.genero] };
    case 'origem': {
      const o = a.origem;
      if (!o) return { html: '?', texto: 'não revelada' };
      const cont = o.continentes.map((c) => CONTINENTES_AGENTE[c]).join(' e ');
      return {
        html: `<span class="jd-flag" aria-hidden="true">${bandeira(o.iso)}</span><span class="jd-iso">${esc(o.nome)}</span>`,
        texto: `${o.nome} (${cont})`,
      };
    }
    case 'radiante':
      return { html: esc(RADIANTE_TEXTO[a.radiante]), texto: RADIANTE_TEXTO[a.radiante] };
    case 'ano':
      return { html: String(a.ano), texto: String(a.ano) };
  }
}

function linhaHtml(a: AgenteFicha, celulas: CelulaAg[], n: number, nova: boolean): string {
  const cells = celulas
    .map((c, i) => {
      const v = valorCelula(a, c.attr);
      const seta = c.seta === 'cima' ? '↑' : c.seta === 'baixo' ? '↓' : '';
      const dica = c.seta === 'cima' ? ', o certo é mais novo' : c.seta === 'baixo' ? ', o certo é mais antigo' : '';
      return `<div class="jd-cell jd-${c.cor}" role="cell" style="--i:${i}"
        aria-label="${esc(ROTULOS[c.attr].nome)}: ${esc(v.texto)} — ${COR_TEXTO[c.cor]}${dica}" title="${esc(ROTULOS[c.attr].nome)}: ${esc(v.texto)}">
        <span class="jd-val">${v.html}</span>${seta ? `<span class="jd-seta" aria-hidden="true">${seta}</span>` : ''}</div>`;
    })
    .join('');
  return `<div class="jd-row${nova ? ' jd-nova' : ''}" role="row">
    <div class="jd-name" role="rowheader"><span class="jd-n">${n}</span>${esc(a.nome)}</div>${cells}</div>`;
}

function resumoAgente(a: AgenteFicha): string {
  return [
    FUNCOES[a.funcao].nome,
    a.origem ? `de ${a.origem.nome}` : 'origem não revelada',
    RADIANTE_TEXTO[a.radiante],
    `lançado em ${a.ano}`,
  ].join(' · ');
}

/**
 * Monta o modo "Agente do dia" (diário ou livre). A lista de agentes é pública, mas o agente secreto fica no
 * servidor: o site manda os palpites e recebe as cores de cada atributo; o nome do secreto só chega no fim.
 * Os palpites ficam em `store.agente`.
 */
export function mountAgente(root: HTMLElement, store: Store, opts: AgenteOptions): () => void {
  const { mode, today } = opts;
  const ag = store.agente;
  let disposed = false;
  let enviando = false;
  let ativo = -1;
  let sugestoes: AgenteFicha[] = [];
  const agentes = AGENTES_DIA;

  const persist = () => saveStore(store);

  function partida(): JogadorAndamento | null {
    if (mode === 'diaria') {
      const feito = ag.dailies[today];
      if (feito) {
        anotarAcerto('agente', today, feito.guesses); // jogada antes de entrar na conta: vale ao reabrir
        return feito;
      }
      if (!ag.daily || ag.daily.key !== today) {
        ag.daily = { key: today, secretId: '', guesses: [] };
        persist();
      }
      return ag.daily;
    }
    return ag.livre && isSeed(ag.livre.key, 'ag') ? ag.livre : null;
  }

  const refOf = (j: JogadorAndamento): GameRef => (mode === 'diaria' ? { date: today } : { seed: j.key });

  async function novaLivre() {
    root.innerHTML = loadingHtml('Sorteando um agente…');
    const r = await newSeed('ag');
    if (disposed) return;
    if (!r.ok) return showFailure(root, r, () => void novaLivre());
    ag.livre = { key: r.data, secretId: '', guesses: [] };
    persist();
    await carregar(true);
  }

  async function carregar(focar: boolean) {
    const jogo = partida();
    if (!jogo) return novaLivre();
    if (!root.querySelector('.jd')) root.innerHTML = loadingHtml();
    const st = await agenteState(refOf(jogo), jogo.guesses);
    if (disposed) return;
    if (!st.ok) {
      if (mode === 'livre' && st.status === 400) return novaLivre();
      // Palpite salvo de um agente que saiu da lista: recomeça a de hoje.
      if (mode === 'diaria' && st.status === 422 && !ag.dailies[today] && jogo.guesses.length) {
        ag.daily = { key: today, secretId: '', guesses: [] };
        persist();
        return carregar(focar);
      }
      return showFailure(root, st, () => void carregar(focar));
    }
    registrarFim(jogo, st.data);
    render(jogo, st.data, focar);
  }

  function registrarFim(jogo: JogadorAndamento, v: View) {
    if (!v.done) return;
    if (mode === 'diaria') {
      if (ag.dailies[today]) return;
      ag.dailies[today] = { key: today, secretId: v.secret?.id ?? '', guesses: [...jogo.guesses], won: v.won, finishedAt: Date.now() };
      anotarAcerto('agente', today, jogo.guesses);
      ag.daily = null;
    } else {
      if (jogo.won !== undefined) return;
      jogo.won = v.won;
      jogo.secretId = v.secret?.id ?? '';
      ag.livrePlayed++;
      if (v.won) ag.livreWon++;
    }
    persist();
  }

  function render(jogo: JogadorAndamento, v: View, focar: boolean, novaLinha = false) {
    const eyebrow = mode === 'diaria' ? `Agente do dia #${dailyNumber(today)} · ${formatDateBR(today)}` : 'Agente do dia · modo livre';
    const board = v.rows.length
      ? `<div class="jd-board" role="table" aria-label="Seus palpites">
          <div class="jd-head" role="row"><span class="jd-name" role="columnheader">Agente</span>${ATRIBUTOS_AG.map(
            (a) => `<span role="columnheader">${ROTULOS[a].curto}</span>`,
          ).join('')}</div>
          ${v.rows
            .map((r, i) => linhaHtml(r.agente, r.cells, i + 1, novaLinha && i === v.rows.length - 1))
            .reverse()
            .join('')}
        </div>`
      : `<p class="jd-empty">Comece por qualquer agente — as cores mostram o quão perto você chegou.</p>`;
    const form = v.done
      ? ''
      : `<form class="guess jd-form" autocomplete="off">
          <div class="jd-combo">
            <label class="sr-only" for="ag-input">Nome do agente</label>
            <input id="ag-input" type="text" role="combobox" aria-expanded="false" aria-controls="ag-list"
              aria-autocomplete="list" placeholder="Digite o nome de um agente…" autocapitalize="off"
              autocorrect="off" spellcheck="false" enterkeyhint="send" />
            <ul id="ag-list" class="jd-list" role="listbox" aria-label="Agentes" hidden></ul>
          </div>
          <button class="btn primary" type="submit">Chutar</button>
        </form>
        <p class="feedback" role="status" aria-live="polite" data-fb></p>
        <p class="jd-count">Palpite <b>${v.rows.length + 1}</b> de ${v.max}</p>`;
    root.innerHTML = `
      <section class="card jd ag">
        <div class="jd-top">
          <p class="eyebrow">${eyebrow}</p>
          <nav class="jd-tabs" aria-label="Modo">
            <a href="#/agente"${mode === 'diaria' ? ' aria-current="page"' : ''}>Diário</a>
            <a href="#/agente/livre"${mode === 'livre' ? ' aria-current="page"' : ''}>Modo livre</a></nav>
        </div>
        <h1 class="jd-title">Quem é o agente?</h1>
        <p class="lead">${
          mode === 'diaria'
            ? `Um agente secreto por dia, o mesmo para todo mundo. Você tem <b>${MAX_PALPITES_AG} palpites</b>.`
            : `Agente aleatório, quantas vezes quiser. Você tem <b>${MAX_PALPITES_AG} palpites</b>.`
        }</p>
        ${v.done && v.secret ? fimHtml(v) : ''}
        ${form}
        ${board}
        <ul class="jd-legend" aria-label="Legenda">
          <li><span class="jd-dot jd-certo"></span>Igual</li>
          <li><span class="jd-dot jd-parcial"></span>Quase (mesmo continente; lançado 1 ano antes ou depois)</li>
          <li><span class="jd-dot jd-errado"></span>Diferente</li>
          <li><b>↑ ↓</b> o certo é mais novo / mais antigo</li>
        </ul>
        <p class="fine">Origem e função vêm da descrição oficial de cada agente no jogo; “Radiante” segue a lore (poder que vem
          do próprio corpo). Gekko e Veto ficam como “sem classificação”. Os agentes da beta contam como lançados em 2020.
          <a href="#/como-jogar/agente">Como funciona →</a></p>
      </section>`;
    if (v.done) wireFim(v);
    else wireForm(jogo, focar);
  }

  async function chutar(jogo: JogadorAndamento, a: AgenteFicha) {
    if (enviando) return;
    enviando = true;
    const fb = root.querySelector<HTMLElement>('[data-fb]');
    if (fb) fb.textContent = 'Conferindo…';
    const guesses = [...jogo.guesses, a.id];
    const r = await agenteState(refOf(jogo), guesses);
    enviando = false;
    if (disposed) return;
    if (!r.ok) {
      if (fb) fb.innerHTML = `<span class="bad">${esc(r.offline ? 'Sem conexão — o palpite não foi enviado. Tente de novo.' : r.error)}</span>`;
      return;
    }
    jogo.guesses = guesses;
    persist();
    registrarFim(jogo, r.data);
    render(jogo, r.data, true, true);
    if (r.data.done) root.querySelector<HTMLElement>('[data-end]')?.focus({ preventScroll: true });
  }

  function wireForm(jogo: JogadorAndamento, focar: boolean) {
    const form = root.querySelector<HTMLFormElement>('.jd-form')!;
    const input = root.querySelector<HTMLInputElement>('#ag-input')!;
    const list = root.querySelector<HTMLElement>('#ag-list')!;
    const fb = root.querySelector<HTMLElement>('[data-fb]')!;
    const fechar = () => {
      list.hidden = true;
      input.setAttribute('aria-expanded', 'false');
      input.removeAttribute('aria-activedescendant');
      ativo = -1;
    };
    const marcar = () => {
      list.querySelectorAll('li').forEach((li, i) => li.setAttribute('aria-selected', String(i === ativo)));
      if (ativo >= 0) {
        input.setAttribute('aria-activedescendant', `ag-opt-${ativo}`);
        list.children[ativo]?.scrollIntoView({ block: 'nearest' });
      } else input.removeAttribute('aria-activedescendant');
    };
    const atualizar = () => {
      sugestoes = buscarJogadores(input.value, agentes, jogo.guesses);
      ativo = -1;
      if (!sugestoes.length) return fechar();
      list.innerHTML = sugestoes.map((a, i) => `<li id="ag-opt-${i}" role="option" aria-selected="false" data-id="${esc(a.id)}">${esc(a.nome)}</li>`).join('');
      list.hidden = false;
      input.setAttribute('aria-expanded', 'true');
    };
    const erro = (msg: string) => {
      fb.innerHTML = `<span class="bad">${esc(msg)}</span>`;
      form.classList.remove('shake');
      void form.offsetWidth;
      form.classList.add('shake');
    };
    input.addEventListener('input', () => {
      fb.textContent = '';
      atualizar();
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (list.hidden) atualizar();
        if (!sugestoes.length) return;
        e.preventDefault();
        const d = e.key === 'ArrowDown' ? 1 : -1;
        ativo = ativo === -1 && d === -1 ? sugestoes.length - 1 : (ativo + d + sugestoes.length) % sugestoes.length;
        marcar();
      } else if (e.key === 'Escape' && !list.hidden) {
        e.preventDefault();
        fechar();
      }
    });
    input.addEventListener('blur', () => window.setTimeout(fechar, 120));
    // mousedown (e não click) para escolher antes do blur fechar a lista.
    list.addEventListener('mousedown', (e) => {
      const li = (e.target as HTMLElement).closest<HTMLElement>('li[data-id]');
      if (!li) return;
      e.preventDefault();
      const a = agentes.find((x) => x.id === li.dataset.id);
      if (a) void chutar(jogo, a);
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (ativo >= 0 && sugestoes[ativo]) return void chutar(jogo, sugestoes[ativo]);
      const q = input.value.trim();
      if (!q) return erro('Digite o nome de um agente.');
      const exato = jogadorExato(q, agentes);
      if (exato && jogo.guesses.includes(exato.id)) return erro(`Você já chutou ${exato.nome}.`);
      const atuais = buscarJogadores(q, agentes, jogo.guesses);
      const escolhido = exato ?? (atuais.length === 1 ? atuais[0] : undefined);
      if (escolhido) return void chutar(jogo, escolhido);
      erro(atuais.length ? 'Escolha um agente da lista.' : 'Esse agente não está na lista.');
    });
    if (focar) input.focus({ preventScroll: true });
  }

  // ------------------------------------------------------------ fim de jogo

  const textoShare = (v: View) =>
    shareAgenteText({ mode, key: today, won: v.won, guesses: v.rows.length, max: v.max, grid: gradeEmoji(v.rows.map((r) => r.cells)) });

  function fimHtml(v: View): string {
    const n = v.rows.length;
    const s = computeJogadorStats(ag, today, MAX_PALPITES_AG);
    const maxD = Math.max(1, ...s.distribution);
    const sec = v.secret!;
    const stats =
      mode === 'diaria'
        ? `<div class="jd-stats">
            <div class="stat"><b>${s.played}</b><span>Jogos</span></div>
            <div class="stat"><b>${s.played ? Math.round((s.won / s.played) * 100) : 0}%</b><span>Vitórias</span></div>
            <div class="stat"><b>🔥 ${s.currentStreak}</b><span>Sequência</span></div>
            <div class="stat"><b>${s.bestStreak}</b><span>Recorde</span></div>
          </div>
          <ul class="hist jd-hist" aria-label="Vitórias por número de palpites">${s.distribution
            .map(
              (q, i) => `<li${v.won && i === n - 1 ? ' class="jd-meu"' : ''}><span class="h-label">${i + 1}</span>
                <span class="h-bar"><span style="width:${(q / maxD) * 100}%"></span></span><span class="h-n">${q}</span></li>`,
            )
            .join('')}</ul>`
        : `<p class="fine">Modo livre: ${ag.livreWon} vitória${ag.livreWon === 1 ? '' : 's'} em ${ag.livrePlayed} partida${
            ag.livrePlayed === 1 ? '' : 's'
          } (não conta para a sequência).</p>`;
    return `
      <div class="reveal jd-end ${v.won ? 'jd-win' : 'miss'}" role="status" tabindex="-1" data-end>
        <p class="reveal-label">${v.won ? (n === 1 ? 'De primeira!' : `Acertou em ${n} palpites!`) : 'Não foi dessa vez — era'}</p>
        <p class="reveal-answer jd-resposta">${esc(sec.nome)}</p>
        <p class="reveal-why jd-resposta-sobre">${esc(resumoAgente(sec))}</p>
        ${mode === 'diaria' ? fimDoDiaHtml({ feito: 'Agente de hoje concluído', proximo: 'Próximo agente' }) : ''}
        ${stats}
        <div class="share">
          <pre class="share-text" aria-label="Texto para compartilhar">${esc(textoShare(v))}</pre>
          <button class="btn primary" data-act="share">Compartilhar resultado</button>
          <p class="fine" role="status" data-share-status>O card não mostra o nome do agente — sem spoiler.</p>
        </div>
        ${mode === 'diaria' ? '<div data-rk-panel></div>' : ''}
        <div class="hero-actions">
          <button class="btn" data-act="again">${mode === 'livre' ? 'Jogar de novo' : 'Jogar de novo (modo livre)'}</button>
          ${mode === 'diaria' ? '' : '<a class="btn" href="#/agente">Agente do dia</a>'}
        </div>
      </div>`;
  }

  function wireFim(v: View) {
    if (mode === 'diaria')
      mountRankingPanel(root.querySelector('[data-rk-panel]'), 'agente_do_dia', today, undefined, () => {
        const feito = ag.dailies[today];
        if (feito) anotarAcerto('agente', today, feito.guesses);
      });
    root.querySelector('[data-act="share"]')!.addEventListener('click', () => {
      void shareOrCopy(textoShare(v), root.querySelector<HTMLElement>('[data-share-status]')!);
    });
    root.querySelector('[data-act="again"]')!.addEventListener('click', () => {
      ag.livre = null;
      persist();
      if (mode === 'livre') void novaLivre();
      else location.hash = '#/agente/livre';
    });
    ligarContagem(root);
  }

  void carregar(!matchMedia('(pointer: coarse)').matches);
  return () => {
    disposed = true;
  };
}
