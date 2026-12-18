import { fimDoDiaHtml, ligarContagem } from './fim-dia';
import { AGENTES_DIA, GENEROS, type AgenteFicha, type Genero } from '../data/agentes-dia';
import { FUNCOES, type Funcao } from '../data/players';
import { dailyNumber, formatDateBR } from '../game/daily';
import { gradeHab } from '../game/habilidade';
import { ERROS_FUNCAO_FRASE, ERROS_GENERO_FRASE, MAX_PALPITES_FRASE, SITUACOES, type Situacao } from '../game/frase';
import { buscarJogadores, jogadorExato } from '../game/jogador';
import { shareFraseText } from '../game/share';
import { computeJogadorStats, saveStore, type JogadorAndamento, type Store } from '../game/storage';
import { esc, loadingHtml, shareOrCopy, showFailure } from './html';
import { anotarAcerto, fraseState, isSeed, newSeed, type GameRef, type FraseState as View } from '../online/play';
import { mountRankingPanel } from './ranking';

export interface FraseOptions {
  mode: 'diaria' | 'livre';
  /** Data de hoje em America/Sao_Paulo (AAAA-MM-DD). */
  today: string;
}

const nomeFuncao = (f: string) => FUNCOES[f as Funcao]?.nome ?? f;

const nomeGenero = (g: string) => GENEROS[g as Genero] ?? g;
const nomeSituacao = (x: string) => SITUACOES[x as Situacao] ?? x;

/** A fala: o original em inglês e, embaixo, a tradução livre. */
function falaHtml(v: View): string {
  return `<figure class="fr-fala">
      <blockquote class="fr-en" lang="en">“${esc(v.en)}”</blockquote>
      <figcaption class="fr-pt"><span class="fr-pt-rot">Tradução livre:</span> “${esc(v.pt)}”</figcaption>
    </figure>`;
}

/**
 * Monta o modo "Frase do dia" (diário ou livre). A fala e a resposta ficam no servidor: o site recebe a fala do dia,
 * manda cada palpite (um agente) e, no acerto, a escolha do bônus (a situação da fala).
 * Os palpites ficam em `store.frase` (`extra` = escolha do bônus).
 */
export function mountFrase(root: HTMLElement, store: Store, opts: FraseOptions): () => void {
  const { mode, today } = opts;
  const fr = store.frase;
  let disposed = false;
  let enviando = false;
  let ativo = -1;
  let sugestoes: AgenteFicha[] = [];
  const agentes = AGENTES_DIA;

  const persist = () => saveStore(store);

  function partida(): JogadorAndamento | null {
    if (mode === 'diaria') {
      const feito = fr.dailies[today];
      if (feito) {
        anotarAcerto('frase', today, feito.guesses, feito.extra); // jogada antes de entrar na conta: vale ao reabrir
        return feito;
      }
      if (!fr.daily || fr.daily.key !== today) {
        fr.daily = { key: today, secretId: '', guesses: [] };
        persist();
      }
      return fr.daily;
    }
    return fr.livre && isSeed(fr.livre.key, 'fr') ? fr.livre : null;
  }

  const refOf = (j: JogadorAndamento): GameRef => (mode === 'diaria' ? { date: today } : { seed: j.key });

  async function novaLivre() {
    root.innerHTML = loadingHtml('Sorteando uma fala…');
    const r = await newSeed('fr');
    if (disposed) return;
    if (!r.ok) return showFailure(root, r, () => void novaLivre());
    fr.livre = { key: r.data, secretId: '', guesses: [] };
    persist();
    await carregar(true);
  }

  async function carregar(focar: boolean) {
    const jogo = partida();
    if (!jogo) return novaLivre();
    if (!root.querySelector('.jd')) root.innerHTML = loadingHtml();
    const st = await fraseState(refOf(jogo), jogo.guesses, jogo.extra);
    if (disposed) return;
    if (!st.ok) {
      if (mode === 'livre' && st.status === 400) return novaLivre();
      // Partida salva que não bate mais com o servidor (lista atualizada): recomeça a de hoje.
      if (mode === 'diaria' && st.status === 422 && !fr.dailies[today] && jogo.guesses.length) {
        fr.daily = { key: today, secretId: '', guesses: [] };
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
      if (fr.dailies[today]) return;
      fr.dailies[today] = {
        key: today,
        secretId: v.secret ? `${v.secret.agente}` : '',
        guesses: [...jogo.guesses],
        won: v.won,
        finishedAt: Date.now(),
        ...(jogo.extra ? { extra: jogo.extra } : {}),
      };
      anotarAcerto('frase', today, jogo.guesses, jogo.extra);
      fr.daily = null;
    } else {
      if (jogo.won !== undefined) return;
      jogo.won = v.won;
      jogo.secretId = v.secret?.agente ?? '';
      fr.livrePlayed++;
      if (v.won) fr.livreWon++;
    }
    persist();
  }

  function render(jogo: JogadorAndamento, v: View, focar: boolean, _nova = false) {
    const eyebrow = mode === 'diaria' ? `Frase do dia #${dailyNumber(today)} · ${formatDateBR(today)}` : 'Frase do dia · modo livre';
    const errados = v.guesses.filter((g) => !v.won || g.id !== v.guesses[v.guesses.length - 1].id);
    const pistas = [
      v.funcao && !v.won ? `<li>Função do agente: <b>${esc(nomeFuncao(v.funcao))}</b></li>` : '',
      v.genero && !v.won ? `<li>Gênero: <b>${esc(nomeGenero(v.genero))}</b></li>` : '',
    ].join('');
    const proxima = v.done ? '' : !v.funcao ? `Com ${ERROS_FUNCAO_FRASE} erros aparece a função do agente.` : !v.genero ? `Com ${ERROS_GENERO_FRASE} erros aparece o gênero.` : '';
    const form = v.done
      ? ''
      : `<form class="guess jd-form" autocomplete="off">
          <div class="jd-combo">
            <label class="sr-only" for="fr-input">Nome do agente</label>
            <input id="fr-input" type="text" role="combobox" aria-expanded="false" aria-controls="fr-list"
              aria-autocomplete="list" placeholder="Quem disse essa frase?" autocapitalize="off"
              autocorrect="off" spellcheck="false" enterkeyhint="send" />
            <ul id="fr-list" class="jd-list" role="listbox" aria-label="Agentes" hidden></ul>
          </div>
          <button class="btn primary" type="submit">Chutar</button>
        </form>
        <p class="feedback" role="status" aria-live="polite" data-fb></p>
        <p class="jd-count">Palpite <b>${v.guesses.length + 1}</b> de ${v.max}${proxima ? ` · ${proxima}` : ''}</p>`;
    const bonus =
      v.won && v.bonus && !v.fim
        ? `<div class="hb-bonus" data-bonus>
            <p class="reveal-label">Acertou o agente: era ${esc(agentes.find((a) => a.id === v.guesses[v.guesses.length - 1].id)?.nome ?? '')}!</p>
            <p class="hb-bonus-tit"><b>Bônus:</b> em que situação essa fala aparece no jogo? Você tem uma tentativa.</p>
            <div class="hb-opcoes">${v.bonus.opcoes.map((o) => `<button class="btn" data-opcao="${esc(o)}">${esc(nomeSituacao(o))}</button>`).join('')}</div>
          </div>`
        : '';
    root.innerHTML = `
      <section class="card jd hb fr">
        <div class="jd-top">
          <p class="eyebrow">${eyebrow}</p>
          <nav class="jd-tabs" aria-label="Modo">
            <a href="#/frase"${mode === 'diaria' ? ' aria-current="page"' : ''}>Diário</a>
            <a href="#/frase/livre"${mode === 'livre' ? ' aria-current="page"' : ''}>Modo livre</a></nav>
        </div>
        <h1 class="jd-title">Quem disse essa frase?</h1>
        <p class="lead">Uma fala de agente, do jogo. Você tem <b>${MAX_PALPITES_FRASE} palpites</b> para dizer quem fala; com os
          erros aparecem pistas.</p>
        ${v.fim ? fimHtml(v) : ''}
        ${bonus}
        ${falaHtml(v)}
        ${pistas && !v.fim ? `<ul class="tj-extras hb-pistas" aria-label="Pistas extras">${pistas}</ul>` : ''}
        ${form}
        ${errados.length ? `<p class="tj-erros"><span class="sr-only">Palpites errados: </span>${errados.map((g) => `<s>${esc(g.nome)}</s>`).join(' ')}</p>` : ''}
        <p class="fine">Fala original em inglês, da wiki de VALORANT (Fandom); a tradução é nossa, não a dublagem. Falas que
          dizem o nome do agente ou de uma habilidade dele ficam de fora. <a href="#/como-jogar/frase">Como funciona →</a></p>
      </section>`;
    if (v.fim) wireFim(v);
    else if (v.won) wireBonus(jogo);
    else wireForm(jogo, focar);
  }

  async function enviar(jogo: JogadorAndamento, guesses: string[], extra: string | undefined, onErro: (msg: string) => void) {
    if (enviando) return;
    enviando = true;
    const r = await fraseState(refOf(jogo), guesses, extra);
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
      if (fb) fb.innerHTML = `<span class="bad">Não é ${esc(nome)}.</span>`;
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
    const input = root.querySelector<HTMLInputElement>('#fr-input')!;
    const list = root.querySelector<HTMLElement>('#fr-list')!;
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
        input.setAttribute('aria-activedescendant', `fr-opt-${ativo}`);
        list.children[ativo]?.scrollIntoView({ block: 'nearest' });
      } else input.removeAttribute('aria-activedescendant');
    };
    const atualizar = () => {
      sugestoes = buscarJogadores(input.value, agentes, jogo.guesses);
      ativo = -1;
      if (!sugestoes.length) return fechar();
      list.innerHTML = sugestoes.map((a, i) => `<li id="fr-opt-${i}" role="option" aria-selected="false" data-id="${esc(a.id)}">${esc(a.nome)}</li>`).join('');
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
    shareFraseText({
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
    const s = computeJogadorStats(fr, today, MAX_PALPITES_FRASE);
    const maxD = Math.max(1, ...s.distribution);
    const sec = v.secret!;
    const bonusTxt = v.bonus
      ? v.bonus.certo
        ? '<p class="hb-bonus-res ok">⭐ Bônus: acertou a situação!</p>'
        : `<p class="hb-bonus-res bad">Bônus: você escolheu “${esc(nomeSituacao(v.bonus.escolha ?? ''))}”.</p>`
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
        : `<p class="fine">Modo livre: ${fr.livreWon} vitória${fr.livreWon === 1 ? '' : 's'} em ${fr.livrePlayed} partida${
            fr.livrePlayed === 1 ? '' : 's'
          } (não conta para a sequência).</p>`;
    return `
      <div class="reveal jd-end ${v.won ? 'jd-win' : 'miss'}" role="status" tabindex="-1" data-end>
        <p class="reveal-label">${v.won ? (n === 1 ? 'De primeira!' : `Acertou no ${n}º palpite!`) : 'Não foi dessa vez — era'}</p>
        <p class="reveal-answer jd-resposta">${esc(sec.agenteNome)}</p>
        <p class="reveal-why jd-resposta-sobre">Situação: ${esc(nomeSituacao(sec.situacao))}</p>
        ${bonusTxt}
        ${mode === 'diaria' ? fimDoDiaHtml({ feito: 'Frase de hoje concluída', proximo: 'Próxima frase' }) : ''}
        ${stats}
        <div class="share">
          <pre class="share-text" aria-label="Texto para compartilhar">${esc(textoShare(v))}</pre>
          <button class="btn primary" data-act="share">Compartilhar resultado</button>
          <p class="fine" role="status" data-share-status>O card não mostra a frase nem o agente — sem spoiler.</p>
        </div>
        ${mode === 'diaria' ? '<div data-rk-panel></div>' : ''}
        <div class="hero-actions">
          <button class="btn" data-act="again">${mode === 'livre' ? 'Jogar de novo' : 'Jogar de novo (modo livre)'}</button>
          ${mode === 'diaria' ? '' : '<a class="btn" href="#/frase">Frase do dia</a>'}
        </div>
      </div>`;
  }

  function wireFim(v: View) {
    if (mode === 'diaria')
      mountRankingPanel(root.querySelector('[data-rk-panel]'), 'frase_do_dia', today, undefined, () => {
        const feito = fr.dailies[today];
        if (feito) anotarAcerto('frase', today, feito.guesses, feito.extra);
      });
    root.querySelector('[data-act="share"]')!.addEventListener('click', () => {
      void shareOrCopy(textoShare(v), root.querySelector<HTMLElement>('[data-share-status]')!);
    });
    root.querySelector('[data-act="again"]')!.addEventListener('click', () => {
      fr.livre = null;
      persist();
      if (mode === 'livre') void novaLivre();
      else location.hash = '#/frase/livre';
    });
    ligarContagem(root);
  }

  void carregar(!matchMedia('(pointer: coarse)').matches);
  return () => {
    disposed = true;
  };
}
