import { fimDoDiaHtml, ligarContagem } from './fim-dia';
import { FUNCOES, PAISES, type Funcao, type PlayerOption } from '../data/players';
import { dailyNumber, formatDateBR } from '../game/daily';
import { buscarJogadores, jogadorExato } from '../game/jogador';
import { shareTrajText } from '../game/share';
import { computeJogadorStats, saveStore, type JogadorAndamento, type Store } from '../game/storage';
import { MAX_PALPITES_TRAJ, gradeTraj, periodo } from '../game/trajetoria';
import { esc, loadingHtml, shareOrCopy, showFailure } from './html';
import { bandeira } from './jogador';
import { anotarAcerto, isSeed, newSeed, trajetoriaPlayers, trajetoriaState, type GameRef, type TrajState as View } from '../online/play';
import { mountRankingPanel } from './ranking';

export interface TrajetoriaOptions {
  mode: 'diaria' | 'livre';
  /** Data de hoje em America/Sao_Paulo (AAAA-MM-DD). */
  today: string;
}

const nomePais = (iso: string) => (PAISES as Record<string, { nome: string } | undefined>)[iso]?.nome ?? iso.toUpperCase();
const nomeFuncao = (f: string) => FUNCOES[f as Funcao]?.nome ?? f;

/**
 * Monta o modo "Trajetória" (diário ou livre). O jogador secreto e a carreira ficam no servidor:
 * o site recebe só os times já revelados, manda cada palpite e, a cada erro, recebe o time seguinte.
 * Os palpites ficam em `store.trajetoria`.
 */
export function mountTrajetoria(root: HTMLElement, store: Store, opts: TrajetoriaOptions): () => void {
  const { mode, today } = opts;
  const tj = store.trajetoria;
  let disposed = false;
  let enviando = false;
  let ativo = -1;
  let sugestoes: PlayerOption[] = [];
  let players: PlayerOption[] = [];

  const persist = () => saveStore(store);

  function partida(): JogadorAndamento | null {
    if (mode === 'diaria') {
      const feito = tj.dailies[today];
      if (feito) {
        anotarAcerto('trajetoria', today, feito.guesses); // jogada antes de entrar na conta: vale ao reabrir
        return feito;
      }
      if (!tj.daily || tj.daily.key !== today) {
        tj.daily = { key: today, secretId: '', guesses: [] };
        persist();
      }
      return tj.daily;
    }
    return tj.livre && isSeed(tj.livre.key, 'traj') ? tj.livre : null;
  }

  const refOf = (j: JogadorAndamento): GameRef => (mode === 'diaria' ? { date: today } : { seed: j.key });

  async function novaLivre() {
    root.innerHTML = loadingHtml('Sorteando um jogador…');
    const r = await newSeed('traj');
    if (disposed) return;
    if (!r.ok) return showFailure(root, r, () => void novaLivre());
    tj.livre = { key: r.data, secretId: '', guesses: [] };
    persist();
    await carregar(true);
  }

  async function carregar(focar: boolean) {
    const jogo = partida();
    if (!jogo) return novaLivre();
    if (!players.length) root.innerHTML = loadingHtml();
    const [pl, st] = await Promise.all([trajetoriaPlayers(), trajetoriaState(refOf(jogo), jogo.guesses)]);
    if (disposed) return;
    if (!pl.ok) return showFailure(root, pl, () => void carregar(focar));
    if (!st.ok) {
      if (mode === 'livre' && st.status === 400) return novaLivre();
      // Palpite salvo de um jogador que saiu da lista: recomeça a de hoje.
      if (mode === 'diaria' && st.status === 422 && !tj.dailies[today] && jogo.guesses.length) {
        tj.daily = { key: today, secretId: '', guesses: [] };
        persist();
        return carregar(focar);
      }
      return showFailure(root, st, () => void carregar(focar));
    }
    players = pl.data;
    registrarFim(jogo, st.data);
    render(jogo, st.data, focar);
  }

  function registrarFim(jogo: JogadorAndamento, v: View) {
    if (!v.done) return;
    if (mode === 'diaria') {
      if (tj.dailies[today]) return;
      tj.dailies[today] = { key: today, secretId: v.secret?.id ?? '', guesses: [...jogo.guesses], won: v.won, finishedAt: Date.now() };
      anotarAcerto('trajetoria', today, jogo.guesses);
      tj.daily = null;
    } else {
      if (jogo.won !== undefined) return;
      jogo.won = v.won;
      jogo.secretId = v.secret?.id ?? '';
      tj.livrePlayed++;
      if (v.won) tj.livreWon++;
    }
    persist();
  }

  /** A carreira: times revelados e, no lugar dos que faltam, "?" (o total de times é mostrado desde o começo). */
  function carreiraHtml(v: View, nova: boolean): string {
    const itens = Array.from({ length: v.total }, (_, i) => {
      const p = v.passagens[i];
      if (!p) return `<li class="tj-item tj-oculto"><span class="tj-n">${i + 1}</span><span class="tj-time" aria-label="time ainda escondido">?</span></li>`;
      return `<li class="tj-item${nova && i === v.passagens.length - 1 ? ' tj-novo' : ''}"><span class="tj-n">${i + 1}</span>
        <span class="tj-time">${esc(p.time)}</span><span class="tj-anos">${esc(periodo(p))}</span></li>`;
    }).join('');
    const extras = [
      v.pais ? `<li><span aria-hidden="true">${bandeira(v.pais)}</span> País: <b>${esc(nomePais(v.pais))}</b></li>` : '',
      v.funcao ? `<li>Função em 2026: <b>${esc(nomeFuncao(v.funcao))}</b></li>` : '',
    ].join('');
    return `<ol class="tj-lista" aria-label="Times da carreira, do primeiro ao mais recente">${itens}</ol>
      ${extras && !v.done ? `<ul class="tj-extras" aria-label="Pistas extras">${extras}</ul>` : ''}`;
  }

  function render(jogo: JogadorAndamento, v: View, focar: boolean, nova = false) {
    const eyebrow = mode === 'diaria' ? `Trajetória #${dailyNumber(today)} · ${formatDateBR(today)}` : 'Trajetória · modo livre';
    const errados = v.guesses.filter((g) => g.id !== v.secret?.id || !v.won);
    const form = v.done
      ? ''
      : `<form class="guess jd-form" autocomplete="off">
          <div class="jd-combo">
            <label class="sr-only" for="tj-input">Nome do jogador</label>
            <input id="tj-input" type="text" role="combobox" aria-expanded="false" aria-controls="tj-list"
              aria-autocomplete="list" placeholder="De quem é essa carreira?" autocapitalize="off"
              autocorrect="off" spellcheck="false" enterkeyhint="send" />
            <ul id="tj-list" class="jd-list" role="listbox" aria-label="Jogadores" hidden></ul>
          </div>
          <button class="btn primary" type="submit">Chutar</button>
        </form>
        <p class="feedback" role="status" aria-live="polite" data-fb></p>
        <p class="jd-count">Palpite <b>${Math.min(v.guesses.length + 1, v.max)}</b> de ${v.max} · cada erro revela a próxima pista</p>`;
    root.innerHTML = `
      <section class="card jd tj">
        <div class="jd-top">
          <p class="eyebrow">${eyebrow}</p>
          <nav class="jd-tabs" aria-label="Modo">
            <a href="#/trajetoria"${mode === 'diaria' ? ' aria-current="page"' : ''}>Diário</a>
            <a href="#/trajetoria/livre"${mode === 'livre' ? ' aria-current="page"' : ''}>Modo livre</a></nav>
        </div>
        <h1 class="jd-title">De quem é essa carreira?</h1>
        <p class="lead">Um pro player do VCT pelos <b>times em que jogou</b>, do primeiro ao mais recente. Você tem
          <b>${MAX_PALPITES_TRAJ} palpites</b>; cada erro mostra o time seguinte.</p>
        ${v.done ? fimHtml(v) : ''}
        ${carreiraHtml(v, nova)}
        ${form}
        ${errados.length ? `<p class="tj-erros"><span class="sr-only">Palpites errados: </span>${errados.map((g) => `<s>${esc(g.nome)}</s>`).join(' ')}</p>` : ''}
        <p class="fine">Fonte: histórico de partidas e lista de times de cada jogador no VLR.gg (dados até 15/12/2026). Só conta
          time com 5 partidas ou mais; os anos são os da primeira e da última partida.
          <a href="#/como-jogar/trajetoria">Como funciona →</a></p>
      </section>`;
    if (v.done) wireFim(v);
    else wireForm(jogo, focar);
  }

  async function chutar(jogo: JogadorAndamento, p: PlayerOption) {
    if (enviando) return;
    enviando = true;
    const form = root.querySelector<HTMLFormElement>('.jd-form');
    form?.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input, button').forEach((el) => (el.disabled = true));
    const guesses = [...jogo.guesses, p.id];
    const r = await trajetoriaState(refOf(jogo), guesses);
    enviando = false;
    if (disposed) return;
    if (!r.ok) {
      form?.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input, button').forEach((el) => (el.disabled = false));
      const fb = root.querySelector<HTMLElement>('[data-fb]');
      if (fb) fb.innerHTML = `<span class="bad">${esc(r.offline ? 'Sem conexão — o palpite não foi enviado. Tente de novo.' : r.error)}</span>`;
      return;
    }
    jogo.guesses = guesses;
    persist();
    registrarFim(jogo, r.data);
    render(jogo, r.data, true, true);
    if (r.data.done) root.querySelector<HTMLElement>('[data-end]')?.focus({ preventScroll: true });
    else {
      const fb = root.querySelector<HTMLElement>('[data-fb]');
      if (fb) fb.innerHTML = `<span class="bad">Não é ${esc(p.nome)}. Olhe a pista nova.</span>`;
    }
  }

  function wireForm(jogo: JogadorAndamento, focar: boolean) {
    const form = root.querySelector<HTMLFormElement>('.jd-form')!;
    const input = root.querySelector<HTMLInputElement>('#tj-input')!;
    const list = root.querySelector<HTMLElement>('#tj-list')!;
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
        input.setAttribute('aria-activedescendant', `tj-opt-${ativo}`);
        list.children[ativo]?.scrollIntoView({ block: 'nearest' });
      } else input.removeAttribute('aria-activedescendant');
    };
    const atualizar = () => {
      sugestoes = buscarJogadores(input.value, players, jogo.guesses);
      ativo = -1;
      if (!sugestoes.length) return fechar();
      list.innerHTML = sugestoes.map((p, i) => `<li id="tj-opt-${i}" role="option" aria-selected="false" data-id="${esc(p.id)}">${esc(p.nome)}</li>`).join('');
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
    list.addEventListener('mousedown', (e) => {
      const li = (e.target as HTMLElement).closest<HTMLElement>('li[data-id]');
      if (!li) return;
      e.preventDefault();
      const p = players.find((x) => x.id === li.dataset.id);
      if (p) void chutar(jogo, p);
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (ativo >= 0 && sugestoes[ativo]) return void chutar(jogo, sugestoes[ativo]);
      const q = input.value.trim();
      if (!q) return erro('Digite o nick de um jogador.');
      const exato = jogadorExato(q, players);
      if (exato && jogo.guesses.includes(exato.id)) return erro(`Você já chutou ${exato.nome}.`);
      const atuais = buscarJogadores(q, players, jogo.guesses);
      const escolhido = exato ?? (atuais.length === 1 ? atuais[0] : undefined);
      if (escolhido) return void chutar(jogo, escolhido);
      erro(atuais.length ? 'Escolha um jogador da lista.' : 'Esse jogador não está na lista deste jogo.');
    });
    if (focar) input.focus({ preventScroll: true });
  }

  // ------------------------------------------------------------ fim de jogo

  const textoShare = (v: View) =>
    shareTrajText({ mode, key: today, won: v.won, guesses: v.guesses.length, max: v.max, grid: gradeTraj(v.guesses.length, v.won) });

  function fimHtml(v: View): string {
    const n = v.guesses.length;
    const s = computeJogadorStats(tj, today, MAX_PALPITES_TRAJ);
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
        : `<p class="fine">Modo livre: ${tj.livreWon} vitória${tj.livreWon === 1 ? '' : 's'} em ${tj.livrePlayed} partida${
            tj.livrePlayed === 1 ? '' : 's'
          } (não conta para a sequência).</p>`;
    return `
      <div class="reveal jd-end ${v.won ? 'jd-win' : 'miss'}" role="status" tabindex="-1" data-end>
        <p class="reveal-label">${v.won ? (n === 1 ? 'De primeira!' : `Acertou no ${n}º palpite!`) : 'Não foi dessa vez — era'}</p>
        <p class="reveal-answer jd-resposta">${esc(sec.nome)}</p>
        <p class="tj-ficha"><span aria-hidden="true">${bandeira(sec.pais)}</span> ${esc(nomePais(sec.pais))} · ${esc(nomeFuncao(sec.funcao))}</p>
        ${mode === 'diaria' ? fimDoDiaHtml({ feito: 'Trajetória de hoje concluída', proximo: 'Próxima trajetória' }) : ''}
        ${stats}
        <div class="share">
          <pre class="share-text" aria-label="Texto para compartilhar">${esc(textoShare(v))}</pre>
          <button class="btn primary" data-act="share">Compartilhar resultado</button>
          <p class="fine" role="status" data-share-status>O card não mostra o jogador nem os times — sem spoiler.</p>
        </div>
        ${mode === 'diaria' ? '<div data-rk-panel></div>' : ''}
        <div class="hero-actions">
          <button class="btn" data-act="again">${mode === 'livre' ? 'Jogar de novo' : 'Jogar de novo (modo livre)'}</button>
          ${mode === 'diaria' ? '' : '<a class="btn" href="#/trajetoria">Trajetória do dia</a>'}
        </div>
      </div>`;
  }

  function wireFim(v: View) {
    if (mode === 'diaria')
      mountRankingPanel(root.querySelector('[data-rk-panel]'), 'trajetoria', today, undefined, () => {
        const feito = tj.dailies[today];
        if (feito) anotarAcerto('trajetoria', today, feito.guesses);
      });
    root.querySelector('[data-act="share"]')!.addEventListener('click', () => {
      void shareOrCopy(textoShare(v), root.querySelector<HTMLElement>('[data-share-status]')!);
    });
    root.querySelector('[data-act="again"]')!.addEventListener('click', () => {
      tj.livre = null;
      persist();
      if (mode === 'livre') void novaLivre();
      else location.hash = '#/trajetoria/livre';
    });
    ligarContagem(root);
  }

  void carregar(!matchMedia('(pointer: coarse)').matches);
  return () => {
    disposed = true;
  };
}
