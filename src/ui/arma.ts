import { fimDoDiaHtml, ligarContagem } from './fim-dia';
import { ARMAS_DIA, DISPAROS, TIPOS_ARMA, type ArmaFicha } from '../data/armas-dia';
import { ATRIBUTOS_ARMA, MAX_PALPITES_ARMA, PERTO_ARMA, type AtributoArma, type CelulaArma } from '../game/arma';
import { dailyNumber, formatDateBR } from '../game/daily';
import { buscarJogadores, gradeEmoji, jogadorExato } from '../game/jogador';
import { shareArmaText } from '../game/share';
import { computeJogadorStats, saveStore, type JogadorAndamento, type Store } from '../game/storage';
import { esc, loadingHtml, shareOrCopy, showFailure } from './html';
import { armaState, anotarAcerto, isSeed, newSeed, type ArmaState as View, type GameRef } from '../online/play';
import { mountRankingPanel } from './ranking';

export interface ArmaOptions {
  mode: 'diaria' | 'livre';
  /** Data de hoje em America/Sao_Paulo (AAAA-MM-DD). */
  today: string;
}

export const ROTULOS: Record<AtributoArma, { nome: string; curto: string }> = {
  tipo: { nome: 'Tipo', curto: 'Tipo' },
  preco: { nome: 'Preço', curto: 'Preço' },
  danoCabeca: { nome: 'Dano na cabeça', curto: 'Cabeça' },
  cadencia: { nome: 'Cadência (tiros por segundo)', curto: 'Tiros/s' },
  pente: { nome: 'Pente', curto: 'Pente' },
  disparo: { nome: 'Disparo', curto: 'Disparo' },
};
const COR_TEXTO = { certo: 'certo', parcial: 'quase', errado: 'errado' } as const;

/** Número em pt-BR, com até 1 casa (13,3; 159,5). */
const num = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 1 });

export function valorCelula(a: ArmaFicha, attr: AtributoArma): { html: string; texto: string } {
  switch (attr) {
    case 'tipo': {
      const t = TIPOS_ARMA[a.tipo];
      return { html: `<span class="jd-full">${esc(t.celula)}</span><span class="jd-short">${esc(t.curto)}</span>`, texto: t.nome };
    }
    case 'preco':
      return a.preco ? { html: num(a.preco), texto: `${num(a.preco)} créditos` } : { html: 'Grátis', texto: 'grátis' };
    case 'danoCabeca':
      return { html: num(a.danoCabeca), texto: num(a.danoCabeca) };
    case 'cadencia':
      return { html: `${num(a.cadencia)}/s`, texto: `${num(a.cadencia)} tiros por segundo` };
    case 'pente':
      return { html: String(a.pente), texto: `${a.pente} balas` };
    case 'disparo': {
      const d = DISPAROS[a.disparo];
      return { html: esc(d.curto), texto: d.nome };
    }
  }
}

function linhaHtml(a: ArmaFicha, celulas: CelulaArma[], n: number, nova: boolean): string {
  const cells = celulas
    .map((c, i) => {
      const v = valorCelula(a, c.attr);
      const seta = c.seta === 'cima' ? '↑' : c.seta === 'baixo' ? '↓' : '';
      const dica = c.seta === 'cima' ? ', o certo é maior' : c.seta === 'baixo' ? ', o certo é menor' : '';
      return `<div class="jd-cell jd-${c.cor}" role="cell" style="--i:${i}"
        aria-label="${esc(ROTULOS[c.attr].nome)}: ${esc(v.texto)} — ${COR_TEXTO[c.cor]}${dica}" title="${esc(ROTULOS[c.attr].nome)}: ${esc(v.texto)}">
        <span class="jd-val">${v.html}</span>${seta ? `<span class="jd-seta" aria-hidden="true">${seta}</span>` : ''}</div>`;
    })
    .join('');
  return `<div class="jd-row${nova ? ' jd-nova' : ''}" role="row">
    <div class="jd-name" role="rowheader"><span class="jd-n">${n}</span>${esc(a.nome)}</div>${cells}</div>`;
}

function resumoArma(a: ArmaFicha): string {
  return [
    TIPOS_ARMA[a.tipo].nome,
    a.preco ? `${num(a.preco)} créditos` : 'grátis',
    `${num(a.danoCabeca)} na cabeça`,
    `pente de ${a.pente}`,
    DISPAROS[a.disparo].nome.toLowerCase(),
  ].join(' · ');
}

/**
 * Monta o modo "Arma do dia" (diário ou livre). A lista de armas é pública, mas a arma secreta fica no
 * servidor: o site manda os palpites e recebe as cores de cada atributo; o nome da secreta só chega no fim.
 * Os palpites ficam em `store.arma`.
 */
export function mountArma(root: HTMLElement, store: Store, opts: ArmaOptions): () => void {
  const { mode, today } = opts;
  const arm = store.arma;
  let disposed = false;
  let enviando = false;
  let ativo = -1;
  let sugestoes: ArmaFicha[] = [];
  const armas = ARMAS_DIA;

  const persist = () => saveStore(store);

  function partida(): JogadorAndamento | null {
    if (mode === 'diaria') {
      const feito = arm.dailies[today];
      if (feito) {
        anotarAcerto('arma', today, feito.guesses); // jogada antes de entrar na conta: vale ao reabrir
        return feito;
      }
      if (!arm.daily || arm.daily.key !== today) {
        arm.daily = { key: today, secretId: '', guesses: [] };
        persist();
      }
      return arm.daily;
    }
    return arm.livre && isSeed(arm.livre.key, 'arma') ? arm.livre : null;
  }

  const refOf = (j: JogadorAndamento): GameRef => (mode === 'diaria' ? { date: today } : { seed: j.key });

  async function novaLivre() {
    root.innerHTML = loadingHtml('Sorteando uma arma…');
    const r = await newSeed('arma');
    if (disposed) return;
    if (!r.ok) return showFailure(root, r, () => void novaLivre());
    arm.livre = { key: r.data, secretId: '', guesses: [] };
    persist();
    await carregar(true);
  }

  async function carregar(focar: boolean) {
    const jogo = partida();
    if (!jogo) return novaLivre();
    if (!root.querySelector('.jd')) root.innerHTML = loadingHtml();
    const st = await armaState(refOf(jogo), jogo.guesses);
    if (disposed) return;
    if (!st.ok) {
      if (mode === 'livre' && st.status === 400) return novaLivre();
      // Palpite salvo de uma arma que saiu da lista: recomeça a de hoje.
      if (mode === 'diaria' && st.status === 422 && !arm.dailies[today] && jogo.guesses.length) {
        arm.daily = { key: today, secretId: '', guesses: [] };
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
      if (arm.dailies[today]) return;
      arm.dailies[today] = { key: today, secretId: v.secret?.id ?? '', guesses: [...jogo.guesses], won: v.won, finishedAt: Date.now() };
      anotarAcerto('arma', today, jogo.guesses);
      arm.daily = null;
    } else {
      if (jogo.won !== undefined) return;
      jogo.won = v.won;
      jogo.secretId = v.secret?.id ?? '';
      arm.livrePlayed++;
      if (v.won) arm.livreWon++;
    }
    persist();
  }

  function render(jogo: JogadorAndamento, v: View, focar: boolean, novaLinha = false) {
    const eyebrow = mode === 'diaria' ? `Arma do dia #${dailyNumber(today)} · ${formatDateBR(today)}` : 'Arma do dia · modo livre';
    const board = v.rows.length
      ? `<div class="jd-board" role="table" aria-label="Seus palpites">
          <div class="jd-head" role="row"><span class="jd-name" role="columnheader">Arma</span>${ATRIBUTOS_ARMA.map(
            (a) => `<span role="columnheader">${ROTULOS[a].curto}</span>`,
          ).join('')}</div>
          ${v.rows
            .map((r, i) => linhaHtml(r.arma, r.cells, i + 1, novaLinha && i === v.rows.length - 1))
            .reverse()
            .join('')}
        </div>`
      : `<p class="jd-empty">Comece por qualquer arma — as cores mostram o quão perto você chegou.</p>`;
    const form = v.done
      ? ''
      : `<form class="guess jd-form" autocomplete="off">
          <div class="jd-combo">
            <label class="sr-only" for="arma-input">Nome da arma</label>
            <input id="arma-input" type="text" role="combobox" aria-expanded="false" aria-controls="arma-list"
              aria-autocomplete="list" placeholder="Digite o nome de uma arma…" autocapitalize="off"
              autocorrect="off" spellcheck="false" enterkeyhint="send" />
            <ul id="arma-list" class="jd-list" role="listbox" aria-label="Armas" hidden></ul>
          </div>
          <button class="btn primary" type="submit">Chutar</button>
        </form>
        <p class="feedback" role="status" aria-live="polite" data-fb></p>
        <p class="jd-count">Palpite <b>${v.rows.length + 1}</b> de ${v.max}</p>`;
    root.innerHTML = `
      <section class="card jd arma">
        <div class="jd-top">
          <p class="eyebrow">${eyebrow}</p>
          <nav class="jd-tabs" aria-label="Modo">
            <a href="#/arma"${mode === 'diaria' ? ' aria-current="page"' : ''}>Diário</a>
            <a href="#/arma/livre"${mode === 'livre' ? ' aria-current="page"' : ''}>Modo livre</a></nav>
        </div>
        <h1 class="jd-title">Qual é a arma?</h1>
        <p class="lead">${
          mode === 'diaria'
            ? `Uma arma secreta por dia, a mesma para todo mundo. Você tem <b>${MAX_PALPITES_ARMA} palpites</b>.`
            : `Arma aleatória, quantas vezes quiser. Você tem <b>${MAX_PALPITES_ARMA} palpites</b>.`
        }</p>
        ${v.done && v.secret ? fimHtml(v) : ''}
        ${form}
        ${board}
        <ul class="jd-legend" aria-label="Legenda">
          <li><span class="jd-dot jd-certo"></span>Igual</li>
          <li><span class="jd-dot jd-parcial"></span>Quase (preço até ${num(PERTO_ARMA.preco)}, dano até ${PERTO_ARMA.danoCabeca}, cadência até ${num(PERTO_ARMA.cadencia)}/s, pente até ${PERTO_ARMA.pente} de diferença)</li>
          <li><span class="jd-dot jd-errado"></span>Diferente</li>
          <li><b>↑ ↓</b> o certo é maior / menor</li>
        </ul>
        <p class="fine">Números do jogo: dano na cabeça de perto (nas escopetas e na Shorty, por projétil) e cadência sem mira. A faca fica de fora.
          <a href="#/como-jogar/arma">Como funciona →</a></p>
      </section>`;
    if (v.done) wireFim(v);
    else wireForm(jogo, focar);
  }

  async function chutar(jogo: JogadorAndamento, a: ArmaFicha) {
    if (enviando) return;
    enviando = true;
    const fb = root.querySelector<HTMLElement>('[data-fb]');
    if (fb) fb.textContent = 'Conferindo…';
    const guesses = [...jogo.guesses, a.id];
    const r = await armaState(refOf(jogo), guesses);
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
    const input = root.querySelector<HTMLInputElement>('#arma-input')!;
    const list = root.querySelector<HTMLElement>('#arma-list')!;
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
        input.setAttribute('aria-activedescendant', `arma-opt-${ativo}`);
        list.children[ativo]?.scrollIntoView({ block: 'nearest' });
      } else input.removeAttribute('aria-activedescendant');
    };
    const atualizar = () => {
      sugestoes = buscarJogadores(input.value, armas, jogo.guesses);
      ativo = -1;
      if (!sugestoes.length) return fechar();
      list.innerHTML = sugestoes.map((a, i) => `<li id="arma-opt-${i}" role="option" aria-selected="false" data-id="${esc(a.id)}">${esc(a.nome)}</li>`).join('');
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
      const a = armas.find((x) => x.id === li.dataset.id);
      if (a) void chutar(jogo, a);
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (ativo >= 0 && sugestoes[ativo]) return void chutar(jogo, sugestoes[ativo]);
      const q = input.value.trim();
      if (!q) return erro('Digite o nome de uma arma.');
      const exato = jogadorExato(q, armas);
      if (exato && jogo.guesses.includes(exato.id)) return erro(`Você já chutou ${exato.nome}.`);
      const atuais = buscarJogadores(q, armas, jogo.guesses);
      const escolhido = exato ?? (atuais.length === 1 ? atuais[0] : undefined);
      if (escolhido) return void chutar(jogo, escolhido);
      erro(atuais.length ? 'Escolha uma arma da lista.' : 'Essa arma não está na lista.');
    });
    if (focar) input.focus({ preventScroll: true });
  }

  // ------------------------------------------------------------ fim de jogo

  const textoShare = (v: View) =>
    shareArmaText({ mode, key: today, won: v.won, guesses: v.rows.length, max: v.max, grid: gradeEmoji(v.rows.map((r) => r.cells)) });

  function fimHtml(v: View): string {
    const n = v.rows.length;
    const s = computeJogadorStats(arm, today, MAX_PALPITES_ARMA);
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
        : `<p class="fine">Modo livre: ${arm.livreWon} vitória${arm.livreWon === 1 ? '' : 's'} em ${arm.livrePlayed} partida${
            arm.livrePlayed === 1 ? '' : 's'
          } (não conta para a sequência).</p>`;
    return `
      <div class="reveal jd-end ${v.won ? 'jd-win' : 'miss'}" role="status" tabindex="-1" data-end>
        <p class="reveal-label">${v.won ? (n === 1 ? 'De primeira!' : `Acertou em ${n} palpites!`) : 'Não foi dessa vez — era'}</p>
        <p class="reveal-answer jd-resposta">${esc(sec.nome)}</p>
        <p class="reveal-why jd-resposta-sobre">${esc(resumoArma(sec))}</p>
        ${mode === 'diaria' ? fimDoDiaHtml({ feito: 'Arma de hoje concluída', proximo: 'Próxima arma' }) : ''}
        ${stats}
        <div class="share">
          <pre class="share-text" aria-label="Texto para compartilhar">${esc(textoShare(v))}</pre>
          <button class="btn primary" data-act="share">Compartilhar resultado</button>
          <p class="fine" role="status" data-share-status>O card não mostra o nome da arma — sem spoiler.</p>
        </div>
        ${mode === 'diaria' ? '<div data-rk-panel></div>' : ''}
        <div class="hero-actions">
          <button class="btn" data-act="again">${mode === 'livre' ? 'Jogar de novo' : 'Jogar de novo (modo livre)'}</button>
          ${mode === 'diaria' ? '' : '<a class="btn" href="#/arma">Arma do dia</a>'}
        </div>
      </div>`;
  }

  function wireFim(v: View) {
    if (mode === 'diaria')
      mountRankingPanel(root.querySelector('[data-rk-panel]'), 'arma_do_dia', today, undefined, () => {
        const feito = arm.dailies[today];
        if (feito) anotarAcerto('arma', today, feito.guesses);
      });
    root.querySelector('[data-act="share"]')!.addEventListener('click', () => {
      void shareOrCopy(textoShare(v), root.querySelector<HTMLElement>('[data-share-status]')!);
    });
    root.querySelector('[data-act="again"]')!.addEventListener('click', () => {
      arm.livre = null;
      persist();
      if (mode === 'livre') void novaLivre();
      else location.hash = '#/arma/livre';
    });
    ligarContagem(root);
  }

  void carregar(!matchMedia('(pointer: coarse)').matches);
  return () => {
    disposed = true;
  };
}
