import { fimDoDiaHtml, ligarContagem } from './fim-dia';
import { AGENTES_DIA, type AgenteFicha } from '../data/agentes-dia';
import { FUNCOES, type Funcao } from '../data/players';
import { dailyNumber, formatDateBR } from '../game/daily';
import { MAX_PALPITES_HAB, TECLAS, gradeHab, type Palavra } from '../game/habilidade';
import { buscarJogadores, jogadorExato } from '../game/jogador';
import { shareHabText } from '../game/share';
import { computeJogadorStats, saveStore, type JogadorAndamento, type Store } from '../game/storage';
import { esc, loadingHtml, shareOrCopy, showFailure } from './html';
import { anotarAcerto, habilidadeState, isSeed, newSeed, type GameRef, type HabState as View } from '../online/play';
import { mountRankingPanel } from './ranking';

export interface HabilidadeOptions {
  mode: 'diaria' | 'livre';
  /** Data de hoje em America/Sao_Paulo (AAAA-MM-DD). */
  today: string;
}

const nomeFuncao = (f: string) => FUNCOES[f as Funcao]?.nome ?? f;

/** A descrição: palavras à mostra e tarjas do tamanho das escondidas. */
function descricaoHtml(palavras: Palavra[], nova: boolean): string {
  const escondidas = palavras.filter((p) => typeof p === 'number').length;
  const itens = palavras
    .map((p) =>
      typeof p === 'string'
        ? `<span class="hb-w">${esc(p)}</span>`
        : `<span class="hb-tarja" style="--n:${Math.min(p, 14)}" aria-hidden="true"></span>`,
    )
    .join(' ');
  return `<blockquote class="hb-desc${nova ? ' hb-nova' : ''}" aria-label="Descrição da habilidade${escondidas ? `, com ${escondidas} palavras escondidas` : ''}">${itens}</blockquote>`;
}

/**
 * Monta o modo "Habilidade do dia" (diário ou livre). A descrição e a resposta ficam no servidor: o site recebe
 * só as palavras já reveladas, manda cada palpite (um agente) e, no acerto, a escolha do bônus (o nome da habilidade).
 * Os palpites ficam em `store.habilidade` (`extra` = escolha do bônus).
 */
export function mountHabilidade(root: HTMLElement, store: Store, opts: HabilidadeOptions): () => void {
  const { mode, today } = opts;
  const hb = store.habilidade;
  let disposed = false;
  let enviando = false;
  let ativo = -1;
  let sugestoes: AgenteFicha[] = [];
  const agentes = AGENTES_DIA;

  const persist = () => saveStore(store);

  function partida(): JogadorAndamento | null {
    if (mode === 'diaria') {
      const feito = hb.dailies[today];
      if (feito) {
        anotarAcerto('habilidade', today, feito.guesses, feito.extra); // jogada antes de entrar na conta: vale ao reabrir
        return feito;
      }
      if (!hb.daily || hb.daily.key !== today) {
        hb.daily = { key: today, secretId: '', guesses: [] };
        persist();
      }
      return hb.daily;
    }
    return hb.livre && isSeed(hb.livre.key, 'hab') ? hb.livre : null;
  }

  const refOf = (j: JogadorAndamento): GameRef => (mode === 'diaria' ? { date: today } : { seed: j.key });

  async function novaLivre() {
    root.innerHTML = loadingHtml('Sorteando uma habilidade…');
    const r = await newSeed('hab');
    if (disposed) return;
    if (!r.ok) return showFailure(root, r, () => void novaLivre());
    hb.livre = { key: r.data, secretId: '', guesses: [] };
    persist();
    await carregar(true);
  }

  async function carregar(focar: boolean) {
    const jogo = partida();
    if (!jogo) return novaLivre();
    if (!root.querySelector('.jd')) root.innerHTML = loadingHtml();
    const st = await habilidadeState(refOf(jogo), jogo.guesses, jogo.extra);
    if (disposed) return;
    if (!st.ok) {
      if (mode === 'livre' && st.status === 400) return novaLivre();
      // Partida salva que não bate mais com o servidor (lista atualizada): recomeça a de hoje.
      if (mode === 'diaria' && st.status === 422 && !hb.dailies[today] && jogo.guesses.length) {
        hb.daily = { key: today, secretId: '', guesses: [] };
        persist();
        return carregar(focar);
      }
      return showFailure(root, st, () => void carregar(focar));
    }
    registrarFim(jogo, st.data);
    render(jogo, st.data, focar);
  }

  function registrarFim(jogo: JogadorAndamento, v: View) {
    if (!v.fim) return;
    if (mode === 'diaria') {
      if (hb.dailies[today]) return;
      hb.dailies[today] = {
        key: today,
        secretId: v.secret ? `${v.secret.agente}` : '',
        guesses: [...jogo.guesses],
        won: v.won,
        finishedAt: Date.now(),
        ...(jogo.extra ? { extra: jogo.extra } : {}),
      };
      anotarAcerto('habilidade', today, jogo.guesses, jogo.extra);
      hb.daily = null;
    } else {
      if (jogo.won !== undefined) return;
      jogo.won = v.won;
      jogo.secretId = v.secret?.agente ?? '';
      hb.livrePlayed++;
      if (v.won) hb.livreWon++;
    }
    persist();
  }

  function render(jogo: JogadorAndamento, v: View, focar: boolean, nova = false) {
    const eyebrow = mode === 'diaria' ? `Habilidade do dia #${dailyNumber(today)} · ${formatDateBR(today)}` : 'Habilidade do dia · modo livre';
    const errados = v.guesses.filter((g) => !v.won || g.id !== v.guesses[v.guesses.length - 1].id);
    const pistas = [
      v.tecla ? `<li>Tecla: <b>${esc(TECLAS[v.tecla])}</b></li>` : '',
      v.funcao && !v.won ? `<li>Função do agente: <b>${esc(nomeFuncao(v.funcao))}</b></li>` : '',
    ].join('');
    const proxima = v.done ? '' : !v.tecla ? 'Com 2 erros aparece a tecla.' : !v.funcao ? 'Com 4 erros aparece a função do agente.' : '';
    const form = v.done
      ? ''
      : `<form class="guess jd-form" autocomplete="off">
          <div class="jd-combo">
            <label class="sr-only" for="hb-input">Nome do agente</label>
            <input id="hb-input" type="text" role="combobox" aria-expanded="false" aria-controls="hb-list"
              aria-autocomplete="list" placeholder="De qual agente é essa habilidade?" autocapitalize="off"
              autocorrect="off" spellcheck="false" enterkeyhint="send" />
            <ul id="hb-list" class="jd-list" role="listbox" aria-label="Agentes" hidden></ul>
          </div>
          <button class="btn primary" type="submit">Chutar</button>
        </form>
        <p class="feedback" role="status" aria-live="polite" data-fb></p>
        <p class="jd-count">Palpite <b>${v.guesses.length + 1}</b> de ${v.max} · cada erro revela mais palavras${proxima ? `. ${proxima}` : ''}</p>`;
    const bonus =
      v.won && v.bonus && !v.fim
        ? `<div class="hb-bonus" data-bonus>
            <p class="reveal-label">Acertou o agente: era ${esc(agentes.find((a) => a.id === v.guesses[v.guesses.length - 1].id)?.nome ?? '')}!</p>
            <p class="hb-bonus-tit"><b>Bônus:</b> qual é o nome dessa habilidade? Você tem uma tentativa.</p>
            <div class="hb-opcoes">${v.bonus.opcoes.map((o) => `<button class="btn" data-opcao="${esc(o)}">${esc(o)}</button>`).join('')}</div>
          </div>`
        : '';
    root.innerHTML = `
      <section class="card jd hb">
        <div class="jd-top">
          <p class="eyebrow">${eyebrow}</p>
          <nav class="jd-tabs" aria-label="Modo">
            <a href="#/habilidade"${mode === 'diaria' ? ' aria-current="page"' : ''}>Diário</a>
            <a href="#/habilidade/livre"${mode === 'livre' ? ' aria-current="page"' : ''}>Modo livre</a></nav>
        </div>
        <h1 class="jd-title">De quem é essa habilidade?</h1>
        <p class="lead">A descrição oficial de uma habilidade, com quase tudo escondido. Você tem <b>${MAX_PALPITES_HAB} palpites</b>
          para dizer de qual agente ela é; cada erro mostra mais palavras.</p>
        ${v.fim ? fimHtml(v) : ''}
        ${bonus}
        ${descricaoHtml(v.palavras, nova)}
        ${pistas && !v.fim ? `<ul class="tj-extras hb-pistas" aria-label="Pistas extras">${pistas}</ul>` : ''}
        ${form}
        ${errados.length ? `<p class="tj-erros"><span class="sr-only">Palpites errados: </span>${errados.map((g) => `<s>${esc(g.nome)}</s>`).join(' ')}</p>` : ''}
        <p class="fine">Texto: descrição oficial da habilidade no jogo, em português. O nome da habilidade e o do agente ficam
          sempre escondidos. <a href="#/como-jogar/habilidade">Como funciona →</a></p>
      </section>`;
    if (v.fim) wireFim(v);
    else if (v.won) wireBonus(jogo);
    else wireForm(jogo, focar);
  }

  async function enviar(jogo: JogadorAndamento, guesses: string[], extra: string | undefined, onErro: (msg: string) => void) {
    if (enviando) return;
    enviando = true;
    const r = await habilidadeState(refOf(jogo), guesses, extra);
    enviando = false;
    if (disposed) return;
    if (!r.ok) return onErro(r.offline ? 'Sem conexão — a jogada não foi enviada. Tente de novo.' : r.error);
    const errou = !r.data.won && guesses.length > jogo.guesses.length;
    jogo.guesses = guesses;
    if (extra) jogo.extra = extra;
    persist();
    registrarFim(jogo, r.data);
    render(jogo, r.data, true, errou);
    if (r.data.fim) root.querySelector<HTMLElement>('[data-end]')?.focus({ preventScroll: true });
    else if (r.data.won) root.querySelector<HTMLElement>('[data-bonus] button')?.focus({ preventScroll: true });
    else if (errou) {
      const fb = root.querySelector<HTMLElement>('[data-fb]');
      const nome = agentes.find((a) => a.id === guesses[guesses.length - 1])?.nome ?? '';
      if (fb) fb.innerHTML = `<span class="bad">Não é ${esc(nome)}. Apareceram mais palavras.</span>`;
    }
  }

  function wireBonus(jogo: JogadorAndamento) {
    root.querySelectorAll<HTMLButtonElement>('[data-opcao]').forEach((b) =>
      b.addEventListener('click', () => {
        root.querySelectorAll<HTMLButtonElement>('[data-opcao]').forEach((x) => (x.disabled = true));
        void enviar(jogo, jogo.guesses, b.dataset.opcao!, (msg) => {
          root.querySelectorAll<HTMLButtonElement>('[data-opcao]').forEach((x) => (x.disabled = false));
          const box = root.querySelector('[data-bonus]');
          box?.insertAdjacentHTML('beforeend', `<p class="bad">${esc(msg)}</p>`);
        });
      }),
    );
  }

  function wireForm(jogo: JogadorAndamento, focar: boolean) {
    const form = root.querySelector<HTMLFormElement>('.jd-form')!;
    const input = root.querySelector<HTMLInputElement>('#hb-input')!;
    const list = root.querySelector<HTMLElement>('#hb-list')!;
    const fb = root.querySelector<HTMLElement>('[data-fb]')!;
    const travar = (t: boolean) => form.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input, button').forEach((el) => (el.disabled = t));
    const chutar = (a: AgenteFicha) => {
      travar(true);
      fb.textContent = 'Conferindo…';
      void enviar(jogo, [...jogo.guesses, a.id], undefined, (msg) => {
        travar(false);
        fb.innerHTML = `<span class="bad">${esc(msg)}</span>`;
      });
    };
    const fechar = () => {
      list.hidden = true;
      input.setAttribute('aria-expanded', 'false');
      input.removeAttribute('aria-activedescendant');
      ativo = -1;
    };
    const marcar = () => {
      list.querySelectorAll('li').forEach((li, i) => li.setAttribute('aria-selected', String(i === ativo)));
      if (ativo >= 0) {
        input.setAttribute('aria-activedescendant', `hb-opt-${ativo}`);
        list.children[ativo]?.scrollIntoView({ block: 'nearest' });
      } else input.removeAttribute('aria-activedescendant');
    };
    const atualizar = () => {
      sugestoes = buscarJogadores(input.value, agentes, jogo.guesses);
      ativo = -1;
      if (!sugestoes.length) return fechar();
      list.innerHTML = sugestoes.map((a, i) => `<li id="hb-opt-${i}" role="option" aria-selected="false" data-id="${esc(a.id)}">${esc(a.nome)}</li>`).join('');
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
      const a = agentes.find((x) => x.id === li.dataset.id);
      if (a) chutar(a);
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (ativo >= 0 && sugestoes[ativo]) return chutar(sugestoes[ativo]);
      const q = input.value.trim();
      if (!q) return erro('Digite o nome de um agente.');
      const exato = jogadorExato(q, agentes);
      if (exato && jogo.guesses.includes(exato.id)) return erro(`Você já chutou ${exato.nome}.`);
      const atuais = buscarJogadores(q, agentes, jogo.guesses);
      const escolhido = exato ?? (atuais.length === 1 ? atuais[0] : undefined);
      if (escolhido) return chutar(escolhido);
      erro(atuais.length ? 'Escolha um agente da lista.' : 'Esse agente não está na lista.');
    });
    if (focar) input.focus({ preventScroll: true });
  }

  // ------------------------------------------------------------ fim de jogo

  const textoShare = (v: View) =>
    shareHabText({
      mode,
      key: today,
      won: v.won,
      guesses: v.guesses.length,
      max: v.max,
      bonus: !!v.bonus?.certo,
      grid: gradeHab(v.guesses.length, v.won, !!v.bonus?.certo),
    });

  function fimHtml(v: View): string {
    const n = v.guesses.length;
    const s = computeJogadorStats(hb, today, MAX_PALPITES_HAB);
    const maxD = Math.max(1, ...s.distribution);
    const sec = v.secret!;
    const bonusTxt = v.bonus
      ? v.bonus.certo
        ? '<p class="hb-bonus-res ok">⭐ Bônus: acertou o nome da habilidade!</p>'
        : `<p class="hb-bonus-res bad">Bônus: você escolheu ${esc(v.bonus.escolha ?? '')}.</p>`
      : '';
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
        : `<p class="fine">Modo livre: ${hb.livreWon} vitória${hb.livreWon === 1 ? '' : 's'} em ${hb.livrePlayed} partida${
            hb.livrePlayed === 1 ? '' : 's'
          } (não conta para a sequência).</p>`;
    return `
      <div class="reveal jd-end ${v.won ? 'jd-win' : 'miss'}" role="status" tabindex="-1" data-end>
        <p class="reveal-label">${v.won ? (n === 1 ? 'De primeira!' : `Acertou no ${n}º palpite!`) : 'Não foi dessa vez — era'}</p>
        <p class="reveal-answer jd-resposta">${esc(sec.nome)}</p>
        <p class="reveal-why jd-resposta-sobre">${esc(sec.agenteNome)} · tecla ${esc(TECLAS[sec.tecla])}</p>
        ${bonusTxt}
        ${mode === 'diaria' ? fimDoDiaHtml({ feito: 'Habilidade de hoje concluída', proximo: 'Próxima habilidade' }) : ''}
        ${stats}
        <div class="share">
          <pre class="share-text" aria-label="Texto para compartilhar">${esc(textoShare(v))}</pre>
          <button class="btn primary" data-act="share">Compartilhar resultado</button>
          <p class="fine" role="status" data-share-status>O card não mostra a habilidade nem o agente — sem spoiler.</p>
        </div>
        ${mode === 'diaria' ? '<div data-rk-panel></div>' : ''}
        <div class="hero-actions">
          <button class="btn" data-act="again">${mode === 'livre' ? 'Jogar de novo' : 'Jogar de novo (modo livre)'}</button>
          ${mode === 'diaria' ? '' : '<a class="btn" href="#/habilidade">Habilidade do dia</a>'}
        </div>
      </div>`;
  }

  function wireFim(v: View) {
    if (mode === 'diaria')
      mountRankingPanel(root.querySelector('[data-rk-panel]'), 'habilidade_do_dia', today, undefined, () => {
        const feito = hb.dailies[today];
        if (feito) anotarAcerto('habilidade', today, feito.guesses, feito.extra);
      });
    root.querySelector('[data-act="share"]')!.addEventListener('click', () => {
      void shareOrCopy(textoShare(v), root.querySelector<HTMLElement>('[data-share-status]')!);
    });
    root.querySelector('[data-act="again"]')!.addEventListener('click', () => {
      hb.livre = null;
      persist();
      if (mode === 'livre') void novaLivre();
      else location.hash = '#/habilidade/livre';
    });
    ligarContagem(root);
  }

  void carregar(!matchMedia('(pointer: coarse)').matches);
  return () => {
    disposed = true;
  };
}
