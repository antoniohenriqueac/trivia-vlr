import { fimDoDiaHtml, ligarContagem } from './fim-dia';
import { dailyNumber, formatDateBR } from '../game/daily';
import {
  CARTAS_FLASH,
  MAX_OLHADAS,
  PULAR,
  fimDaCarta,
  gradeFlash,
  nomeRegiao,
  statsFlash,
  textoOlhada,
  type CartaFlashView,
  type FlashAndamento,
  type FlashView,
  type JogadasFlash,
} from '../game/flash';
import { estiloRecorte } from '../game/mapas';
import { shareFlashText } from '../game/share';
import { saveStore, type Store } from '../game/storage';
import { sequenciaDe } from '../game/streak';
import { anotarAcerto, flashState } from '../online/play';
import { esc, loadingHtml, shareOrCopy, showFailure } from './html';
import { MAPAS, creditosMapas, mapaDe, urlAsset } from './mapas';
import { mountRankingPanel } from './ranking';

export interface FlashOptions {
  /** Data de hoje em America/Sao_Paulo (AAAA-MM-DD). */
  today: string;
}

/** O elogio pela olhada em que acertou. */
const ACERTOS = ['De primeira!', 'Na segunda olhada!', 'Na terceira olhada!', 'Na quarta olhada!', 'No sufoco!'];
const fmtZoom = (z: number) => `${String(z).replace('.', ',')}×`;
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/**
 * Monta o "Flash" (só diário). As fotos e os mapas certos ficam no servidor: o site recebe a foto da
 * carta em jogo (que fica só na memória e é desenhada num canvas durante a olhada), manda cada jogada e só recebe o mapa quando a carta acaba. As jogadas ficam em
 * `store.flash`, junto com quantas olhadas da carta já começaram (recarregar não repete a olhada).
 */
export function mountFlash(root: HTMLElement, store: Store, opts: FlashOptions): () => void {
  const { today } = opts;
  const fl = store.flash;
  let disposed = false;
  let enviando = false;
  let timer = 0;
  let view: FlashView | null = null;
  /** Carta terminada cujo resultado está na tela, antes de seguir para a próxima (−1 = nenhuma). */
  let revelada = -1;

  const persist = () => saveStore(store);

  function andamento(): FlashAndamento {
    if (!fl.daily || fl.daily.key !== today) {
      fl.daily = { key: today, jogadas: [], vistas: 0 };
      persist();
    }
    return fl.daily;
  }
  const jogadasSalvas = (): JogadasFlash => fl.dailies[today]?.jogadas ?? andamento().jogadas;
  /** Respostas do bônus de região já dadas hoje. */
  const regioesSalvas = (): string[] => (fl.dailies[today] ? fl.dailies[today].regioes : fl.daily?.key === today ? fl.daily.regioes : undefined) ?? [];

  async function carregar() {
    root.innerHTML = loadingHtml('Preparando as cartas…');
    const r = await flashState(today, jogadasSalvas(), regioesSalvas());
    if (disposed) return;
    if (!r.ok) {
      // Jogadas salvas que não servem mais (as fotos do dia mudaram): recomeça a de hoje.
      if (r.status === 422 && !fl.dailies[today] && andamento().jogadas.some((c) => c.length)) {
        fl.daily = null;
        persist();
        return carregar();
      }
      return showFailure(root, r, () => void carregar());
    }
    aplicar(r.data);
    render();
  }

  /** Guarda o estado novo; se o dia acabou, registra a partida (uma vez). */
  function aplicar(v: FlashView) {
    view = v;
    const regioes = v.cartas.map((c) => c.bonus?.resposta ?? '');
    if (!v.done) {
      if (fl.daily?.key === today && regioes.some(Boolean)) {
        fl.daily.regioes = regioes;
        persist();
      }
      return;
    }
    const jogadas = v.cartas.map((c) => [...c.jogadas]);
    if (!fl.dailies[today]) fl.dailies[today] = { key: today, jogadas, acertos: v.acertos, erros: v.erros, finishedAt: Date.now() };
    // O bônus da última carta é respondido com o dia já terminado.
    fl.dailies[today].regioes = regioes;
    fl.dailies[today].estrelas = v.estrelas;
    fl.daily = null;
    persist();
    anotarAcerto('flash', today, jogadas); // jogada antes de entrar na conta: vale ao reabrir
  }

  function render() {
    window.clearTimeout(timer);
    if (!view) return;
    // Bônus esperando resposta (inclusive depois de recarregar): a carta dele volta para a tela.
    if (revelada < 0 && view.pendente >= 0) revelada = view.pendente;
    if (revelada >= 0) renderRevelada(view, revelada);
    else if (view.done) renderFim(view);
    else renderCarta(view);
  }

  // ------------------------------------------------------------ pedaços comuns

  const topoHtml = () => `<div class="jd-top"><p class="eyebrow">Flash #${dailyNumber(today)} · ${formatDateBR(today)}</p></div>`;

  /** As 5 cartas do dia em fila: o que já foi (quadradinhos), a que está em jogo e as que faltam. */
  function trilhaHtml(v: FlashView, naTela: number): string {
    return `<ol class="fl-trilha" aria-label="Cartas de hoje">${v.cartas
      .map((c, i) => {
        const fim = c.done && c.mapa ? fimDaCarta(c.jogadas, c.mapa) : null;
        const cls = fim ? (fim.won ? 'fl-ok' : 'fl-x') : i === v.atual && v.pendente < 0 ? 'fl-vez' : '';
        const situacao = fim ? (fim.won ? `acertou na ${fim.erros + 1}ª olhada` : 'não acertou') : i === v.atual && v.pendente < 0 ? 'em jogo' : 'ainda não jogada';
        return `<li class="${cls}"${i === naTela ? ' aria-current="step"' : ''}><b>${i + 1}</b><span>${esc(c.nivel)}</span>
          <i aria-hidden="true">${fim ? '🟥'.repeat(Math.min(fim.erros, MAX_OLHADAS)) + (fim.won ? '🟩' : '') + (c.bonus?.ok ? '⭐' : '') : '·'}</i><span class="sr-only">: ${situacao}${
            c.bonus?.ok ? ', com a estrela da região' : ''
          }</span></li>`;
      })
      .join('')}</ol>`;
  }

  function fotoHtml(c: CartaFlashView, inteira: boolean): string {
    const e = c.recorte && !inteira ? estiloRecorte(c.recorte) : null;
    const estilo = e ? ` style="width:${e.width};height:${e.height};left:${e.left};top:${e.top}"` : '';
    return `<img src="${esc(urlAsset(c.foto ?? ''))}" width="1280" height="720" draggable="false" decoding="async" alt="${
      c.mapa ? `Foto de um lugar do mapa ${esc(mapaDe(c.mapa).nome)}` : 'Foto de um lugar de um mapa escondido'
    }"${estilo} data-foto />`;
  }

  // ------------------------------------------------------------ carta em jogo

  function renderCarta(v: FlashView) {
    const i = v.atual;
    const c = v.cartas[i];
    const a = andamento();
    const n = c.jogadas.length;
    const jaOlhou = a.vistas > n;
    const dur = v.olhadas[n];
    const ultima = n === MAX_OLHADAS - 1;
    const proxima = ultima ? '' : textoOlhada(v.olhadas[n + 1]);
    const zoom = c.zoom > 1;
    root.innerHTML = `
      <section class="card jd fl">
        ${topoHtml()}
        <h1 class="jd-title">Que mapa é esse?</h1>
        ${
          i === 0 && n === 0
            ? `<p class="lead">A foto <b>pisca e some</b>. Diga de qual mapa ela é. Errou ou pulou? A próxima olhada dura mais,
          mas são só <b>${MAX_OLHADAS} olhadas</b> por carta.</p>`
            : ''
        }
        ${trilhaHtml(v, i)}
        <div class="fl-jogo">
          <figure class="mp-foto mp-foto-zoom fl-foto" data-quadro>
            <canvas class="fl-tela" width="1280" height="720" data-tela role="img" aria-label="Foto de um lugar de um mapa escondido"></canvas>
            <figcaption class="mp-foto-zoom-tag">${esc(c.nivel)} · ${zoom ? `pedaço da foto, zoom ${fmtZoom(c.zoom)}` : 'foto inteira'}</figcaption>
            <div class="fl-capa" data-capa>${
              jaOlhou
                ? `<b>Qual é o mapa?</b><small>${ultima ? 'Foi a última olhada desta carta.' : `Não sabe? Pule e olhe de novo por ${proxima}.`}</small>`
                : `<button class="btn primary fl-olhar" type="button" data-act="olhar" disabled>Carregando a foto…</button>
                   <small>Olhada ${n + 1} de ${MAX_OLHADAS}: a foto aparece por <b>${textoOlhada(dur)}</b>.</small>`
            }</div>
            <span class="fl-barra" data-barra hidden></span>
          </figure>
          <div class="fl-lado">
            <p class="fl-olhadas" aria-label="Olhada ${Math.min(n + 1, MAX_OLHADAS)} de ${MAX_OLHADAS}">${v.olhadas
              .map((ms, k) => `<span class="${k < n ? 'fl-gasta' : k === n ? 'fl-agora' : ''}">${textoOlhada(ms)}</span>`)
              .join('')}</p>
            <p class="feedback" role="status" aria-live="polite" data-fb></p>
            <div class="mp-mapas-grade fl-mapas" role="group" aria-label="Qual é o mapa?">${MAPAS.map((m) => {
              const errado = c.jogadas.includes(m.id);
              return `<button type="button" class="btn mp-mapa-btn${errado ? ' fl-errado' : ''}" data-mapa="${esc(m.id)}"${errado || !jaOlhou ? ' disabled' : ''}${
                errado ? ' aria-label="' + esc(m.nome) + ' (já chutado, errado)"' : ''
              }>${esc(m.nome)}</button>`;
            }).join('')}</div>
            <button type="button" class="btn ghost fl-pular" data-act="pular"${jaOlhou ? '' : ' disabled'}>${
              ultima ? 'Não sei · ver a resposta' : `Pular · olhar de novo por ${proxima}`
            }</button>
          </div>
        </div>
        <p class="fine"><a href="#/como-jogar/flash">Como funciona →</a></p>
      </section>`;

    const quadro = root.querySelector<HTMLElement>('[data-quadro]')!;
    // A foto da carta em jogo nunca entra na página: fica só na memória e é desenhada num canvas
    // (apenas o pedaço da carta) durante a olhada. Assim o inspetor de elementos não tem o que mostrar.
    const img = new Image();
    img.decoding = 'async';
    const botao = root.querySelector<HTMLButtonElement>('[data-act="olhar"]');
    if (botao) {
      img.src = urlAsset(c.foto ?? '');
      // A olhada só começa com a foto pronta para pintar: senão o 0,1 s passaria em branco.
      const pronta = () => {
        if (disposed || !botao.isConnected) return;
        botao.disabled = false;
        botao.textContent = `⚡ Olhar por ${textoOlhada(dur)}`;
        if (!matchMedia('(pointer: coarse)').matches) botao.focus({ preventScroll: true });
      };
      const falhou = () => {
        if (disposed || !botao.isConnected) return;
        botao.textContent = 'A foto não carregou · tentar de novo';
        botao.disabled = false;
        botao.dataset.act = 'recarregar';
      };
      if (typeof img.decode === 'function') img.decode().then(pronta, () => (img.complete && img.naturalWidth ? pronta() : falhou()));
      else if (img.complete) pronta();
      else {
        img.addEventListener('load', pronta, { once: true });
        img.addEventListener('error', falhou, { once: true });
      }
      botao.addEventListener('click', () => {
        if (botao.dataset.act === 'recarregar') return void carregar();
        olhar(a, n, dur, quadro, img, c);
      });
    }
    root.querySelector('.fl-mapas')!.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-mapa]');
      if (b && !b.disabled) void jogar(b.dataset.mapa!);
    });
    root.querySelector('[data-act="pular"]')!.addEventListener('click', () => void jogar(PULAR));
  }

  /** Mostra a foto por `dur` ms. A olhada é marcada como gasta ANTES de a foto aparecer. */
  /** Desenha no canvas só o pedaço da foto que a carta mostra. */
  function desenhar(tela: HTMLCanvasElement, img: HTMLImageElement, c: CartaFlashView) {
    const r = c.recorte ?? { zoom: 1, x: 0, y: 0 };
    const [w, h] = [img.naturalWidth, img.naturalHeight];
    tela.getContext('2d')?.drawImage(img, r.x * w, r.y * h, w / r.zoom, h / r.zoom, 0, 0, tela.width, tela.height);
  }

  /** Apaga o canvas de verdade (trocar a largura zera os pixels), não só esconde. */
  function apagar() {
    const tela = root.querySelector<HTMLCanvasElement>('[data-tela]');
    if (tela) tela.width = tela.width;
  }

  function olhar(a: FlashAndamento, n: number, dur: number, quadro: HTMLElement, img: HTMLImageElement, c: CartaFlashView) {
    a.vistas = n + 1;
    persist();
    const capa = quadro.querySelector<HTMLElement>('[data-capa]')!;
    const barra = quadro.querySelector<HTMLElement>('[data-barra]')!;
    const ultima = n === MAX_OLHADAS - 1;
    capa.hidden = true;
    desenhar(quadro.querySelector<HTMLCanvasElement>('[data-tela]')!, img, c);
    quadro.classList.add('fl-visivel');
    liberarPalpite(true);
    if (dur >= 1000) {
      barra.hidden = false;
      barra.style.animationDuration = `${dur}ms`;
    }
    const fim = () => {
      if (disposed || !quadro.isConnected) return;
      quadro.classList.remove('fl-visivel');
      apagar();
      barra.hidden = true;
      capa.innerHTML = `<b>Qual é o mapa?</b><small>${
        ultima ? 'Foi a última olhada desta carta.' : `Não sabe? Pule e olhe de novo por ${textoOlhada(view!.olhadas[n + 1])}.`
      }</small>`;
      capa.hidden = false;
    };
    // O relógio começa no quadro em que a foto é pintada, para os 0,1 s serem de foto na tela.
    requestAnimationFrame(() => (timer = window.setTimeout(fim, dur)));
  }

  function liberarPalpite(sim: boolean) {
    root.querySelectorAll<HTMLButtonElement>('.fl-mapas button:not(.fl-errado), [data-act="pular"]').forEach((b) => (b.disabled = !sim));
  }

  async function jogar(mapa: string) {
    if (enviando || !view || view.done) return;
    const v = view;
    const i = v.atual;
    const a = andamento();
    const novas = v.cartas.map((c) => [...c.jogadas]);
    novas[i].push(mapa);
    enviando = true;
    // A olhada acaba na hora do palpite.
    window.clearTimeout(timer);
    root.querySelector('[data-quadro]')?.classList.remove('fl-visivel');
    apagar();
    liberarPalpite(false);
    const r = await flashState(today, novas, regioesSalvas(), true);
    enviando = false;
    if (disposed) return;
    if (!r.ok) {
      liberarPalpite(true);
      const capa = root.querySelector<HTMLElement>('[data-capa]');
      if (capa) {
        capa.innerHTML = '<b>Qual é o mapa?</b>';
        capa.hidden = false;
      }
      const fb = root.querySelector<HTMLElement>('[data-fb]');
      if (fb) fb.innerHTML = `<span class="bad">${esc(r.offline ? 'Sem conexão: o palpite não foi enviado. Tente de novo.' : r.error)}</span>`;
      return;
    }
    const acabou = r.data.cartas[i].done;
    a.jogadas = novas;
    if (acabou) a.vistas = 0;
    persist();
    aplicar(r.data);
    if (acabou) revelada = i;
    render();
    if (acabou) return root.querySelector<HTMLElement>('[data-end]')?.focus({ preventScroll: true });
    const fb = root.querySelector<HTMLElement>('[data-fb]');
    if (fb && mapa !== PULAR) fb.innerHTML = `<span class="bad">Não é ${esc(mapaDe(mapa).nome)}.</span>`;
    const lado = root.querySelector<HTMLElement>('.fl-lado');
    if (lado && mapa !== PULAR) lado.classList.add('shake');
  }

  // ------------------------------------------------------------ resultado de uma carta

  /** Como todo mundo foi na carta: uma barra por olhada e o mapa errado mais chutado. */
  function statsHtml(c: CartaFlashView): string {
    const s = c.stats;
    if (!s || s.n < 1) return '';
    const linhas = [
      ...s.olhadas.map((q, k) => ({ rot: `${k + 1}ª`, nome: `${k + 1}ª olhada`, q, meu: c.won && c.jogadas.length === k + 1 })),
      { rot: '✗', nome: 'não acertaram', q: s.x, meu: !c.won },
    ];
    const max = Math.max(1, ...linhas.map((l) => l.q));
    const engano = s.enganos[0];
    return `<p class="fl-stats-tit">Como foi para ${plural(s.n, 'jogador', 'jogadores')} hoje</p>
      <ul class="hist jd-hist fl-hist">${linhas
        .map(
          (l) => `<li${l.meu ? ' class="jd-meu"' : ''}><span class="h-label" title="${l.nome}">${l.rot}</span>
            <span class="h-bar"><span style="width:${(l.q / max) * 100}%"></span></span><span class="h-n">${Math.round((l.q / s.n) * 100)}%</span></li>`,
        )
        .join('')}</ul>
      ${engano ? `<p class="fine">Engano mais comum: <b>${esc(mapaDe(engano[0]).nome)}</b> (${plural(engano[1], 'chute', 'chutes')}).</p>` : ''}
      ${s.regiao && s.regiao.n > 0 ? `<p class="fine">Bônus da região: <b>${Math.round((s.regiao.ok / s.regiao.n) * 100)}%</b> acertaram (${plural(s.regiao.n, 'resposta', 'respostas')}).</p>` : ''}`;
  }

  /** Bônus das duas últimas cartas: com o mapa certo, em que parte dele a foto foi tirada? Uma tentativa. */
  function renderBonus(v: FlashView, i: number) {
    const c = v.cartas[i];
    const mapa = mapaDe(c.mapa ?? '');
    root.innerHTML = `
      <section class="card jd fl">
        ${topoHtml()}
        <h1 class="jd-title">Que mapa é esse?</h1>
        ${trilhaHtml(v, i)}
        <div class="fl-jogo">
          <figure class="mp-foto mp-foto-zoom fl-foto" data-quadro>
            <canvas class="fl-tela" width="1280" height="720" data-tela role="img" aria-label="O pedaço da foto que você viu, do mapa ${esc(mapa.nome)}"></canvas>
            <figcaption class="mp-foto-zoom-tag">${esc(c.nivel)} · pedaço da foto, zoom ${fmtZoom(c.zoom)}</figcaption>
          </figure>
          <div class="fl-lado">
            <div class="reveal jd-end jd-win fl-revela" role="status" tabindex="-1" data-end>
              <p class="reveal-label">${ACERTOS[Math.min(c.jogadas.length, MAX_OLHADAS) - 1]}</p>
              <p class="reveal-answer jd-resposta">${esc(mapa.nome)}</p>
              <p class="fl-bonus-tit"><span aria-hidden="true">⭐</span> Bônus: em que parte do mapa?</p>
              <p class="fine">Uma tentativa. Acertar vale uma estrela; errar não tira nada.</p>
              <div class="fl-regioes" role="group" aria-label="Em que parte do mapa?">${(c.bonus?.opcoes ?? [])
                .map((r) => `<button type="button" class="btn" data-regiao="${esc(r)}">${esc(nomeRegiao(r))}</button>`)
                .join('')}</div>
              <p class="feedback" role="status" aria-live="polite" data-fb></p>
            </div>
          </div>
        </div>
      </section>`;
    // Aqui a foto fica parada, mas só o pedaço da carta e ainda fora da página (canvas).
    const tela = root.querySelector<HTMLCanvasElement>('[data-tela]')!;
    const img = new Image();
    img.decoding = 'async';
    img.addEventListener('load', () => tela.isConnected && desenhar(tela, img, c), { once: true });
    img.src = urlAsset(c.foto ?? '');
    root.querySelector('.fl-regioes')!.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-regiao]');
      if (b && !b.disabled) void responder(i, b.dataset.regiao!);
    });
  }

  async function responder(i: number, regiao: string) {
    if (enviando || !view) return;
    const regioes = Array.from({ length: CARTAS_FLASH }, (_, k) => (k === i ? regiao : (regioesSalvas()[k] ?? '')));
    const botoes = root.querySelectorAll<HTMLButtonElement>('.fl-regioes button');
    enviando = true;
    botoes.forEach((b) => (b.disabled = true));
    const r = await flashState(today, view.cartas.map((c) => [...c.jogadas]), regioes, true);
    enviando = false;
    if (disposed) return;
    if (!r.ok) {
      botoes.forEach((b) => (b.disabled = false));
      const fb = root.querySelector<HTMLElement>('[data-fb]');
      if (fb) fb.innerHTML = `<span class="bad">${esc(r.offline ? 'Sem conexão: a resposta não foi enviada. Tente de novo.' : r.error)}</span>`;
      return;
    }
    aplicar(r.data);
    revelada = i;
    render();
    root.querySelector<HTMLElement>('[data-end]')?.focus({ preventScroll: true });
  }

  function renderRevelada(v: FlashView, i: number) {
    const c = v.cartas[i];
    if (c.bonus && !c.bonus.resposta) return renderBonus(v, i);
    const b = c.bonus;
    const mapa = mapaDe(c.mapa ?? '');
    const olhadas = c.jogadas.length;
    root.innerHTML = `
      <section class="card jd fl">
        ${topoHtml()}
        <h1 class="jd-title">Que mapa é esse?</h1>
        ${trilhaHtml(v, i)}
        <div class="fl-jogo">
          <figure class="mp-foto fl-foto fl-visivel" data-quadro>${fotoHtml(c, false)}</figure>
          <div class="fl-lado">
            <div class="reveal jd-end ${c.won ? 'jd-win' : 'miss'} fl-revela" role="status" tabindex="-1" data-end>
              <p class="reveal-label">${c.won ? ACERTOS[Math.min(olhadas, MAX_OLHADAS) - 1] : 'Não foi dessa vez. Era'}</p>
              <p class="reveal-answer jd-resposta">${esc(mapa.nome)}</p>
              ${c.nome ? `<p class="fl-lugar">${esc(c.nome)}</p>` : ''}
              ${
                b?.resposta
                  ? b.ok
                    ? `<p class="fl-bonus-res fl-bonus-ok"><span aria-hidden="true">⭐</span> Região certa: <b>${esc(nomeRegiao(b.certa ?? ''))}</b></p>`
                    : `<p class="fl-bonus-res">Bônus: era <b>${esc(nomeRegiao(b.certa ?? ''))}</b>, você disse ${esc(nomeRegiao(b.resposta))}.</p>`
                  : ''
              }
              ${c.autor ? `<p class="mp-foto-autor">📸 Foto enviada por <a href="#/perfil/${encodeURIComponent(c.autor)}">${esc(c.autor)}</a></p>` : ''}
              ${statsHtml(c)}
              <button class="btn primary fl-seguir" type="button" data-act="seguir">${v.done ? 'Ver o resultado do dia' : `Carta ${i + 2} de ${CARTAS_FLASH} ▶`}</button>
            </div>
          </div>
        </div>
      </section>`;
    // A foto abre do pedaço para a foto inteira.
    const img = root.querySelector<HTMLImageElement>('[data-foto]')!;
    requestAnimationFrame(() => requestAnimationFrame(() => img.isConnected && root.querySelector('[data-quadro]')?.classList.add('mp-inteira')));
    root.querySelector('[data-act="seguir"]')!.addEventListener('click', () => {
      revelada = -1;
      render();
      if (view?.done) root.querySelector<HTMLElement>('[data-end]')?.focus({ preventScroll: true });
    });
  }

  // ------------------------------------------------------------ fim do dia

  const fins = (v: FlashView) => v.cartas.map((c) => fimDaCarta(c.jogadas, c.mapa ?? ''));
  const textoShare = (v: FlashView) =>
    shareFlashText({
      key: today,
      acertos: v.acertos,
      cartas: CARTAS_FLASH,
      erros: v.erros,
      estrelas: v.estrelas,
      grid: gradeFlash(fins(v).map((f, i) => ({ ...f, estrela: !!v.cartas[i].bonus?.ok }))),
    });

  function renderFim(v: FlashView) {
    const s = statsFlash(fl, today);
    const seq = sequenciaDe(Object.keys(fl.dailies), today);
    const outros = v.dia ? v.dia.n - 1 : 0;
    const melhorQue = v.dia && outros > 0 ? Math.round((v.dia.piores / outros) * 100) : null;
    const f = fins(v);
    root.innerHTML = `
      <section class="card jd fl">
        ${topoHtml()}
        <div class="reveal jd-end ${v.acertos >= 3 ? 'jd-win' : 'miss'}" role="status" tabindex="-1" data-end>
          <p class="reveal-label">${v.erros === 0 ? 'Perfeito: tudo de primeira!' : 'Flash de hoje'}</p>
          <p class="reveal-answer jd-resposta">⚡ ${v.acertos}/${CARTAS_FLASH} mapas</p>
          <p class="fl-resumo">${v.erros === 0 ? 'Nenhuma olhada a mais.' : `${plural(v.erros, 'olhada', 'olhadas')} a mais.`}${
            v.estrelas ? ` ⭐ ${plural(v.estrelas, 'estrela', 'estrelas')} de região.` : ''
          }${
            melhorQue === null ? '' : ` Você foi melhor que <b>${melhorQue}%</b> dos outros ${plural(outros, 'jogador', 'jogadores')} de hoje.`
          }</p>
          ${fimDoDiaHtml({ feito: 'Flash de hoje concluído', proximo: 'Próximas cartas' })}
          <ol class="fl-cartas">${v.cartas
            .map((c, i) => {
              const st = c.stats;
              const dePrimeira = st && st.n > 0 ? `${Math.round((st.olhadas[0] / st.n) * 100)}% acertaram de primeira` : '';
              return `<li><figure class="mp-foto">${fotoHtml({ ...c, recorte: undefined }, true).replace('decoding="async"', 'decoding="async" loading="lazy"')}</figure>
                <div><b>${esc(mapaDe(c.mapa ?? '').nome)}</b><small>${esc(c.nivel)}${c.nome ? ` · ${esc(c.nome)}` : ''}</small>
                <span class="fl-quadrados" aria-label="${f[i].won ? `Acertou na ${f[i].erros + 1}ª olhada` : 'Não acertou'}">${'🟥'.repeat(f[i].erros)}${f[i].won ? '🟩' : ''}${c.bonus?.ok ? '⭐' : ''}</span>
                ${dePrimeira ? `<small>${dePrimeira}</small>` : ''}</div></li>`;
            })
            .join('')}</ol>
          <div class="jd-stats">
            <div class="stat"><b>${s.jogados}</b><span>Dias jogados</span></div>
            <div class="stat"><b>${s.perfeitos}</b><span>Dias perfeitos</span></div>
            <div class="stat"><b>${String(s.mediaErros).replace('.', ',')}</b><span>Média de olhadas a mais</span></div>
            <div class="stat"><b>🔥 ${seq.current}</b><span>Sequência</span></div>
          </div>
          <div class="share">
            <pre class="share-text" aria-label="Texto para compartilhar">${esc(textoShare(v))}</pre>
            <button class="btn primary" data-act="share">Compartilhar resultado</button>
            <p class="fine" role="status" data-share-status>O card não mostra os mapas: sem spoiler.</p>
          </div>
          <div data-rk-panel></div>
          <div class="hero-actions">
            <a class="btn" href="#/mapas">Jogar o Mapas</a>
            <a class="btn" href="#/">Outros jogos de hoje</a>
          </div>
        </div>
        <p class="fine"><a href="#/como-jogar/flash">Como funciona →</a></p>
      </section>
      ${creditosMapas()}`;
    root.querySelector('[data-act="share"]')!.addEventListener('click', () => {
      void shareOrCopy(textoShare(v), root.querySelector<HTMLElement>('[data-share-status]')!);
    });
    mountRankingPanel(root.querySelector('[data-rk-panel]'), 'flash', today, undefined, () => {
      const feito = fl.dailies[today];
      if (feito) anotarAcerto('flash', today, feito.jogadas);
    });
    ligarContagem(root);
  }

  void carregar();
  return () => {
    disposed = true;
    window.clearTimeout(timer);
  };
}
