import { fimDoDiaHtml } from './fim-dia';
import { MIN_ROUNDS } from '../data/top5';
import { dailyNumber, formatDateBR, msUntilNextDaily } from '../game/daily';
import { EMOJI_COR, type Cor } from '../game/jogador';
import { shareTop5Text } from '../game/share';
import { computeJogadorStats, saveStore, type JogadorAndamento, type Store } from '../game/storage';
import { MAX_TENTATIVAS, vizinhoLivre } from '../game/top5';
import { esc, loadingHtml, shareOrCopy, showFailure, avisoTemporadaHtml } from './html';
import { mountRankingPanel } from './ranking';
import { liveInviteBox } from './live';
import { queueResult } from '../online/api';
import { guessPayload } from '../online/payload';
import { anotarAcerto, isSeed, newSeed, top5State, type GameRef, type OrdenarState, type PlayResult, type Top5State } from '../online/play';

export interface Top5Options {
  mode: 'diaria' | 'livre';
  /** Data de hoje em America/Sao_Paulo (AAAA-MM-DD). */
  today: string;
}

type View = OrdenarState;

/**
 * O que muda entre os jogos de ordenar 5 itens (Top 5 e Linha do tempo): onde a partida fica
 * guardada, a chamada do servidor, as rotas e os textos. A mecânica (trocar, cores, travas,
 * tentativas) é a mesma.
 */
export interface JogoOrdenar<V extends View = View> {
  /** Onde a partida fica em `store`. */
  slot: 'top5' | 'linha';
  /** Modo da semente do modo livre. */
  seed: 'top5' | 'lt';
  /** Rota do diário (o modo livre é `base + '/livre'`). */
  base: string;
  nome: string;
  classe: string;
  state: (ref: GameRef, attempts: string[]) => Promise<PlayResult<V>>;
  /** Título e explicação, acima da lista. */
  cabecalho: (v: V) => string;
  /** Linha de fonte, no pé do card. */
  rodape: (v: V) => string;
  /** Rótulo de cada posição (0–4). */
  rank: (pos: number) => string;
  listaAria: string;
  respostaAria: string;
  sorteando: string;
  errou: string;
  dica: string;
  fimDia: { feito: string; proximo: string };
  doDia: string;
  share: (o: { mode: 'diaria' | 'livre'; key: string; won: boolean; guesses: number; max: number; grid: string }) => string;
  /** Entra no ranking pela fila de envio das diárias e tem 1x1? (só o Top 5) */
  ranking: boolean;
  /** O fim da diária vai ao servidor pelo `anotarAcerto` (passe, foguinho e ranking da Linha do tempo). */
  acerto?: 'linha';
}

const TOP5: JogoOrdenar<Top5State> = {
  slot: 'top5',
  seed: 'top5',
  base: '#/top5',
  nome: 'Top 5',
  classe: 't5',
  state: top5State,
  cabecalho: (v) => `<p class="mm-evento" title="Os números são só deste campeonato"><span aria-hidden="true">📍</span><span class="sr-only">Campeonato: </span>${esc(v.evento)}</p>
        <h1 class="jd-title">${esc(v.titulo)}</h1>
        <p class="lead">Estes são os 5 primeiros em <b>${esc(v.explica)}</b>. Coloque na ordem certa, do
          <b>1º</b> ao <b>5º</b>.</p>
        ${avisoTemporadaHtml()}`,
  rodape: (v) => `Fonte: estatísticas do evento no VLR.gg${
    v.media ? ` (só quem jogou ${MIN_ROUNDS} rounds ou mais)` : ''
  }. A sigla é o time do jogador naquele evento. <a href="#/como-jogar/top5">Como funciona →</a>`,
  rank: (pos) => `${pos + 1}º`,
  listaAria: 'Sua ordem, do 1º ao 5º',
  respostaAria: 'Ordem certa, com os valores',
  sorteando: 'Sorteando um Top 5…',
  errou: 'Não foi dessa vez — a ordem certa era',
  dica: 'Toque em dois jogadores para trocá-los de lugar, use as setas ou arraste pelo ⠿.',
  fimDia: { feito: 'Top 5 de hoje concluído', proximo: 'Próximo Top 5' },
  doDia: 'Top 5 do dia',
  share: shareTop5Text,
  ranking: true,
};

const COR_TEXTO: Record<Cor, string> = {
  certo: 'posição certa',
  parcial: 'a uma posição de distância',
  errado: 'longe da posição certa',
};

/** Tentativa no formato atual: as 5 letras (a–e) dos itens, na ordem escolhida. */
const tentativaValida = (t: string) => /^[a-e]{5}$/.test(t) && new Set(t).size === 5;

/** Posições confirmadas (verdes) em alguma tentativa: ficam travadas. */
function posicoesTravadas(v: View): Set<number> {
  const travadas = new Set<number>();
  for (const a of v.attempts) a.colors.forEach((c, pos) => c === 'certo' && travadas.add(pos));
  return travadas;
}

const gradeDe = (v: View) => v.attempts.map((a) => a.colors.map((c) => EMOJI_COR[c]).join('')).join('\n');

/**
 * Monta o modo "Top 5" (diário ou livre). A ordem certa fica no servidor: o site mostra os
 * 5 itens embaralhados (identificados por letras a–e), manda cada tentativa e recebe as cores;
 * a resposta com os valores só chega no fim. As tentativas ficam em `store.top5`
 * (sobrevivem a recarregar a página). Retorna uma função de limpeza (timers e listeners globais).
 */
/** Aviso das tentativas, acima da lista: são poucas, então fica bem à vista. */
export function avisoTentativasHtml(usadas: number): string {
  const restam = MAX_TENTATIVAS - usadas;
  if (restam <= 1)
    return `<p class="t5-aviso t5-aviso-ultima" role="note"><span aria-hidden="true">🔥</span> <span><b>Última tentativa!</b>
      Use as cores da tentativa anterior: verde já está no lugar, amarelo está a uma posição.</span></p>`;
  if (usadas > 0)
    return `<p class="t5-aviso" role="note"><span aria-hidden="true">⚠️</span> <span>Restam <b>${restam} tentativas</b>.
      Use as cores: verde já está no lugar, amarelo está a uma posição.</span></p>`;
  return `<p class="t5-aviso" role="note"><span aria-hidden="true">⚠️</span> <span>Você tem <b>${MAX_TENTATIVAS} tentativas</b>.
    Pense bem antes de conferir: depois da 1ª, as cores mostram o que já está certo.</span></p>`;
}

export function mountTop5(root: HTMLElement, store: Store, opts: Top5Options): () => void {
  return mountOrdenar(root, store, opts, TOP5);
}

export function mountOrdenar<V extends View>(root: HTMLElement, store: Store, opts: Top5Options, J: JogoOrdenar<V>): () => void {
  const { mode, today } = opts;
  const t5 = store[J.slot];
  let timer: number | undefined;
  let disposed = false;
  let enviando = false;
  /** Arrumação atual na tela (letras dos itens, ainda não enviada). */
  let ordem: string[] = [];
  /** Posição selecionada para trocar (toque/clique), ou null. */
  let selecionada: number | null = null;
  let aviso = '';
  let soltarArrasto: (() => void) | null = null;
  let jogo: JogadorAndamento | null = null;
  let view: V | null = null;

  const stopTimer = () => {
    if (timer !== undefined) window.clearInterval(timer);
    timer = undefined;
  };
  const persist = () => saveStore(store);

  function partida(): JogadorAndamento | null {
    if (mode === 'diaria') {
      const feito = t5.dailies[today];
      if (feito) {
        if (J.acerto) anotarAcerto(J.acerto, today, feito.guesses); // jogada antes de entrar na conta: vale ao reabrir
        return feito;
      }
      // Partida de antes da mudança de formato (tentativas em números): recomeça.
      if (!t5.daily || t5.daily.key !== today || !t5.daily.guesses.every(tentativaValida)) {
        t5.daily = { key: today, secretId: '', guesses: [] };
        persist();
      }
      // Partida em andamento de quando eram 4 tentativas: as que passaram do limite não valem.
      if (t5.daily.guesses.length > MAX_TENTATIVAS) {
        t5.daily.guesses = t5.daily.guesses.slice(0, MAX_TENTATIVAS);
        persist();
      }
      return t5.daily;
    }
    return t5.livre && isSeed(t5.livre.key, J.seed) && t5.livre.guesses.every(tentativaValida) && t5.livre.guesses.length <= MAX_TENTATIVAS
      ? t5.livre
      : null;
  }

  const refOf = (j: JogadorAndamento): GameRef => (mode === 'diaria' ? { date: today } : { seed: j.key });

  async function novaLivre() {
    root.innerHTML = loadingHtml(J.sorteando);
    const r = await newSeed(J.seed);
    if (disposed) return;
    if (!r.ok) return showFailure(root, r, () => void novaLivre());
    t5.livre = { key: r.data, secretId: '', guesses: [] };
    persist();
    await carregar();
  }

  async function carregar() {
    jogo = partida();
    if (!jogo) return novaLivre();
    // Diária já terminada com mais tentativas do que o limite atual (de quando eram 4): só avisa.
    if (!jogo.guesses.every(tentativaValida) || jogo.guesses.length > MAX_TENTATIVAS) return legado();
    root.innerHTML = loadingHtml();
    const r = await J.state(refOf(jogo), jogo.guesses);
    if (disposed) return;
    if (!r.ok) {
      if (mode === 'livre' && r.status === 400) return novaLivre();
      return showFailure(root, r, () => void carregar());
    }
    view = r.data;
    registrarFim(jogo, view);
    render(true);
  }

  /** Diária de hoje terminada no formato antigo (no dia da atualização): só avisa. */
  function legado() {
    root.innerHTML = `<section class="card jd t5"><p class="eyebrow">${J.nome} #${dailyNumber(today)} · ${formatDateBR(today)}</p>
      <h1 class="jd-title">Você já jogou hoje</h1>
      <p class="lead">O jogo foi atualizado e esta partida não pode ser mostrada de novo. Volte amanhã para o próximo!</p>
      <div class="hero-actions"><a class="btn primary" href="${J.base}/livre">Jogar no modo livre</a></div></section>`;
  }

  function registrarFim(j: JogadorAndamento, v: V) {
    if (!v.done) return;
    if (mode === 'diaria') {
      if (t5.dailies[today]) return;
      t5.dailies[today] = { key: today, secretId: '', guesses: [...j.guesses], won: v.won, finishedAt: Date.now() };
      if (J.acerto) anotarAcerto(J.acerto, today, j.guesses);
      t5.daily = null;
      if (J.ranking) queueResult(today, guessPayload('top5', t5.dailies[today]));
    } else {
      if (j.won !== undefined) return;
      j.won = v.won;
      t5.livrePlayed++;
      if (v.won) t5.livreWon++;
    }
    persist();
  }

  function render(reiniciarOrdem: boolean, focar?: string) {
    stopTimer();
    soltarArrasto?.();
    const v = view!;
    const fim = v.done;
    if (reiniciarOrdem || ordem.length === 0) {
      const ultima = v.attempts[v.attempts.length - 1];
      ordem = ultima ? [...ultima.order] : v.items.map((i) => i.k);
      selecionada = null;
      aviso = '';
    }
    const eyebrow = mode === 'diaria' ? `${J.nome} #${dailyNumber(today)} · ${formatDateBR(today)}` : `${J.nome} · modo livre`;

    root.innerHTML = `
      <section class="card jd t5 ${J.classe}">
        <div class="jd-top">
          <p class="eyebrow">${eyebrow}</p>
          <nav class="jd-tabs" aria-label="Modo">
            <a href="${J.base}"${mode === 'diaria' ? ' aria-current="page"' : ''}>Diário</a>
            <a href="${J.base}/livre"${mode === 'livre' ? ' aria-current="page"' : ''}>Modo livre</a></nav>
        </div>
        ${J.cabecalho(v)}
        ${fim ? fimHtml(v) : jogoHtml(v)}
        ${historicoHtml(v)}
        <ul class="jd-legend" aria-label="Legenda">
          <li><span class="jd-dot jd-certo"></span>Posição certa (trava)</li>
          <li><span class="jd-dot jd-parcial"></span>A uma posição de distância</li>
          <li><span class="jd-dot jd-errado"></span>Mais longe</li>
        </ul>
        <p class="fine">${J.rodape(v)}</p>
      </section>`;

    if (fim) wireFim(v);
    else wireJogo(v);
    // `focar` pode trazer alternativas separadas por " || ": vale a primeira que existir.
    for (const sel of focar?.split(' || ') ?? []) {
      const el = root.querySelector<HTMLElement>(sel);
      if (el) {
        el.focus({ preventScroll: true });
        break;
      }
    }
  }

  // ------------------------------------------------------------ jogo

  function jogoHtml(v: V): string {
    const travadas = posicoesTravadas(v);
    const ultima = v.attempts[v.attempts.length - 1];
    const itemDe = new Map(v.items.map((i) => [i.k, i]));
    const itens = ordem
      .map((k, pos) => {
        const { nome, time } = itemDe.get(k)!;
        const travada = travadas.has(pos);
        // A cor da última tentativa só vale enquanto o item não saiu do lugar.
        const cor = travada ? 'certo' : ultima && ultima.order[pos] === k ? ultima.colors[pos] : null;
        const sel = selecionada === pos;
        const sobe = !travada && vizinhoLivre(pos, -1, travadas) !== null;
        const desce = !travada && vizinhoLivre(pos, 1, travadas) !== null;
        return `<li class="t5-item${cor ? ` t5-${cor}` : ''}${travada ? ' t5-lock' : ''}${sel ? ' t5-sel' : ''}" data-pos="${pos}">
          <span class="t5-rank" aria-hidden="true">${J.rank(pos)}</span>
          <button type="button" class="t5-pick" data-pick="${pos}" ${travada ? 'disabled' : `aria-pressed="${sel}"`}
            aria-label="${J.rank(pos)}: ${esc(nome)} (${esc(time)})${cor ? ` — ${COR_TEXTO[cor]}` : ''}${
              travada ? '' : sel ? '. Selecionado: escolha outro para trocar' : '. Toque para selecionar e trocar'
            }">
            <span class="t5-nome">${esc(nome)}</span><span class="t5-time">${esc(time)}</span>
          </button>
          ${
            travada
              ? '<span class="t5-ok" aria-hidden="true">✓</span>'
              : `<span class="t5-moves">
                  <button type="button" class="t5-mv" data-mv="-1" data-from="${pos}" ${sobe ? '' : 'disabled'} aria-label="Subir ${esc(nome)}">↑</button>
                  <button type="button" class="t5-mv" data-mv="1" data-from="${pos}" ${desce ? '' : 'disabled'} aria-label="Descer ${esc(nome)}">↓</button>
                  <span class="t5-grip" data-grip="${pos}" aria-hidden="true" title="Arraste para trocar">⠿</span>
                </span>`
          }
        </li>`;
      })
      .join('');
    return `
      ${avisoTentativasHtml(v.attempts.length)}
      <ol class="t5-list" aria-label="${J.listaAria}">${itens}</ol>
      <p class="feedback" role="status" aria-live="polite" data-fb>${aviso ? `<span class="bad">${esc(aviso)}</span>` : ''}</p>
      <div class="actions">
        <button class="btn primary big" data-act="conferir">${
          v.attempts.length + 1 >= MAX_TENTATIVAS ? 'Conferir — última tentativa' : 'Conferir ordem'
        }
          <span class="t5-tent">${v.attempts.length + 1}/${MAX_TENTATIVAS}</span></button>
      </div>
      <p class="fine t5-dica">${J.dica}</p>`;
  }

  function historicoHtml(v: V): string {
    if (!v.attempts.length) return '';
    return `<ol class="t5-hist" aria-label="Tentativas anteriores">${v.attempts
      .map((a, i) => {
        const certos = a.colors.filter((c) => c === 'certo').length;
        return `<li><span class="t5-hist-n">Tentativa ${i + 1}</span>
          <span class="t5-hist-sq" aria-label="${certos} de 5 na posição certa">${a.colors.map((c) => EMOJI_COR[c]).join('')}</span></li>`;
      })
      .join('')}</ol>`;
  }

  function mover(a: number, b: number, focar?: string) {
    const nova = [...ordem];
    [nova[a], nova[b]] = [nova[b], nova[a]];
    ordem = nova;
    selecionada = null;
    aviso = '';
    render(false, focar);
  }

  async function conferir() {
    if (enviando || !jogo) return;
    const cod = ordem.join('');
    if (jogo.guesses.includes(cod)) {
      aviso = 'Você já tentou essa ordem. Troque alguém de lugar.';
      return render(false, '[data-act="conferir"]');
    }
    enviando = true;
    const btn = root.querySelector<HTMLButtonElement>('[data-act="conferir"]');
    if (btn) btn.disabled = true;
    const guesses = [...jogo.guesses, cod];
    const r = await J.state(refOf(jogo), guesses);
    enviando = false;
    if (disposed) return;
    if (!r.ok) {
      aviso = r.offline ? 'Sem conexão — a tentativa não foi enviada. Tente de novo.' : r.error;
      return render(false, '[data-act="conferir"]');
    }
    jogo.guesses = guesses;
    persist();
    view = r.data;
    registrarFim(jogo, view);
    render(true, view.done ? '[data-end]' : '[data-act="conferir"]');
  }

  function wireJogo(v: V) {
    const travadas = posicoesTravadas(v);
    const list = root.querySelector<HTMLElement>('.t5-list')!;

    list.addEventListener('click', (e) => {
      const alvo = e.target as HTMLElement;
      const mv = alvo.closest<HTMLElement>('[data-mv]');
      if (mv) {
        const de = Number(mv.dataset.from);
        const dir = Number(mv.dataset.mv) as -1 | 1;
        const para = vizinhoLivre(de, dir, travadas);
        // O foco acompanha o jogador que foi movido.
        if (para !== null) mover(de, para, `[data-mv="${dir}"][data-from="${para}"]:not(:disabled) || [data-pick="${para}"]`);
        return;
      }
      const pick = alvo.closest<HTMLElement>('[data-pick]');
      if (!pick) return;
      const pos = Number(pick.dataset.pick);
      if (selecionada === null) {
        selecionada = pos;
        render(false, `[data-pick="${pos}"]`);
      } else if (selecionada === pos) {
        selecionada = null;
        render(false, `[data-pick="${pos}"]`);
      } else mover(selecionada, pos, `[data-pick="${pos}"]`);
    });

    // Arrastar pelo ⠿ (mouse ou dedo): solta em cima de outro jogador para trocar os dois.
    list.addEventListener('pointerdown', (e) => {
      const grip = (e.target as HTMLElement).closest<HTMLElement>('[data-grip]');
      if (!grip) return;
      e.preventDefault();
      const de = Number(grip.dataset.grip);
      const item = grip.closest<HTMLElement>('.t5-item')!;
      const y0 = e.clientY;
      let alvo: number | null = null;
      const livres = [...list.querySelectorAll<HTMLElement>('.t5-item:not(.t5-lock)')];
      item.classList.add('t5-drag');
      const onMove = (ev: PointerEvent) => {
        item.style.transform = `translateY(${ev.clientY - y0}px)`;
        alvo = null;
        for (const li of livres) {
          if (li === item) continue;
          const r = li.getBoundingClientRect();
          const dentro = ev.clientY >= r.top && ev.clientY <= r.bottom;
          li.classList.toggle('t5-alvo', dentro);
          if (dentro) alvo = Number(li.dataset.pos);
        }
      };
      const fim = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', fim);
        soltarArrasto = null;
        item.classList.remove('t5-drag');
        item.style.transform = '';
        livres.forEach((li) => li.classList.remove('t5-alvo'));
      };
      const onUp = () => {
        const para = alvo;
        fim();
        if (para !== null) mover(de, para);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', fim);
      soltarArrasto = fim;
    });

    root.querySelector('[data-act="conferir"]')!.addEventListener('click', () => void conferir());
  }

  // ------------------------------------------------------------ fim de jogo

  function textoShare(v: V): string {
    return J.share({
      mode,
      key: today,
      won: v.won,
      guesses: v.attempts.length,
      max: MAX_TENTATIVAS,
      grid: gradeDe(v),
    });
  }

  function fimHtml(v: V): string {
    const venceu = v.won;
    const n = v.attempts.length;
    const s = computeJogadorStats(t5, today, MAX_TENTATIVAS);
    const maxD = Math.max(1, ...s.distribution);
    const ultima = v.attempts[n - 1];
    const resposta = (v.answer ?? [])
      .map(({ k, nome, time, valor }, real) => {
        const acertou = ultima?.order[real] === k;
        return `<li class="t5-item ${acertou ? 't5-certo' : 't5-errado'}">
          <span class="t5-rank" aria-hidden="true">${J.rank(real)}</span>
          <span class="t5-pick"><span class="t5-nome">${esc(nome)}</span><span class="t5-time">${esc(time)}</span></span>
          <b class="t5-valor">${esc(valor)}</b></li>`;
      })
      .join('');
    const stats =
      mode === 'diaria'
        ? `<div class="jd-stats">
            <div class="stat"><b>${s.played}</b><span>Jogos</span></div>
            <div class="stat"><b>${s.played ? Math.round((s.won / s.played) * 100) : 0}%</b><span>Vitórias</span></div>
            <div class="stat"><b>🔥 ${s.currentStreak}</b><span>Sequência</span></div>
            <div class="stat"><b>${s.bestStreak}</b><span>Recorde</span></div>
          </div>
          <ul class="hist jd-hist" aria-label="Vitórias por número de tentativas">${s.distribution
            .map(
              (q, i) => `<li${venceu && i === n - 1 ? ' class="jd-meu"' : ''}><span class="h-label">${i + 1}</span>
                <span class="h-bar"><span style="width:${(q / maxD) * 100}%"></span></span><span class="h-n">${q}</span></li>`,
            )
            .join('')}</ul>`
        : `<p class="fine">Modo livre: ${t5.livreWon} vitória${t5.livreWon === 1 ? '' : 's'} em ${t5.livrePlayed} partida${
            t5.livrePlayed === 1 ? '' : 's'
          } (não conta para a sequência).</p>`;
    return `
      <div class="reveal jd-end ${venceu ? 'jd-win' : 'miss'}" role="status" tabindex="-1" data-end>
        <p class="reveal-label">${
          venceu ? (n === 1 ? 'De primeira!' : `Acertou na ${n}ª tentativa!`) : J.errou
        }</p>
        <ol class="t5-list t5-resposta" aria-label="${J.respostaAria}">${resposta}</ol>
        ${mode === 'diaria' ? fimDoDiaHtml(J.fimDia) : ''}
        ${stats}
        <div class="share">
          <pre class="share-text" aria-label="Texto para compartilhar">${esc(textoShare(v))}</pre>
          <button class="btn primary" data-act="share">Compartilhar resultado</button>
          <p class="fine" role="status" data-share-status>O card não mostra os nomes nem a pergunta — sem spoiler.</p>
        </div>
        ${mode === 'diaria' && (J.ranking || J.acerto) ? '<div data-rk-panel></div>' : ''}
        ${J.ranking ? liveInviteBox('top5') : ''}
        <div class="hero-actions">
          <button class="btn" data-act="again">${mode === 'livre' ? 'Jogar de novo' : 'Jogar de novo (modo livre)'}</button>
          ${mode === 'diaria' ? '' : `<a class="btn" href="${J.base}">${J.doDia}</a>`}
        </div>
      </div>`;
  }

  function wireFim(v: V) {
    root.querySelector('[data-act="share"]')!.addEventListener('click', () => {
      void shareOrCopy(textoShare(v), root.querySelector<HTMLElement>('[data-share-status]')!);
    });
    root.querySelector('[data-act="again"]')!.addEventListener('click', () => {
      t5.livre = null;
      persist();
      if (mode === 'livre') void novaLivre();
      else location.hash = `${J.base}/livre`;
    });
    if (mode === 'diaria' && J.ranking) {
      // Partida terminada ainda no prazo e não enviada (ex.: jogada antes de criar o apelido): entra na fila.
      const feito = t5.dailies[today];
      if (feito) queueResult(today, guessPayload('top5', feito));
      mountRankingPanel(root.querySelector('[data-rk-panel]'), 'top5', today);
    } else if (mode === 'diaria' && J.acerto) {
      const acerto = J.acerto;
      mountRankingPanel(root.querySelector('[data-rk-panel]'), 'linha_do_tempo', today, undefined, () => {
        const feito = t5.dailies[today];
        if (feito) anotarAcerto(acerto, today, feito.guesses);
      });
    }
    const cd = root.querySelector<HTMLElement>('[data-countdown]');
    if (cd) {
      const tick = () => {
        const ms = msUntilNextDaily();
        const parts = [Math.floor(ms / 3600000), Math.floor((ms % 3600000) / 60000), Math.floor((ms % 60000) / 1000)];
        cd.textContent = parts.map((x) => String(x).padStart(2, '0')).join(':');
      };
      tick();
      timer = window.setInterval(tick, 1000);
    }
  }

  void carregar();
  return () => {
    disposed = true;
    stopTimer();
    soltarArrasto?.();
  };
}
