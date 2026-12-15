import { formatDateBR, addDays } from '../game/daily';
import { DIFICULDADES, RODADAS_MAPAS, nomeExibido, type PalpiteRede, type Ponto, type SemanalLocal } from '../game/mapas';
import { formatPoints } from '../game/scoring';
import { saveStore, type Store } from '../game/storage';
import { getAccount, onlineEnabled } from '../online/api';
import { enviarSemanal, rankingSemanal, revelacaoSemanal, semanalInfo, semanalRodada, type SemanalInfo } from '../online/play';
import { avatarHtml } from '../online/ranked';
import { esc, loadingHtml, showFailure } from './html';
import { animarPista, creditosMapas, distTexto, escolhaMapaHtml, mapaDe, pistaHtml, relogioRodada, urlAsset } from './mapas';
import { calorHtml } from './mapas-stats';
import { minimapaHtml, montarMinimapa, type Minimapa } from './minimapa';
import { nickForm, wireNickForm } from './ranking';

/**
 * Desafio semanal de mapas (`#/mapas/semanal`): as mesmas 5 fotos da semana para todo mundo,
 * com as regras da Extrema, mais curto (mapa escondido, zoom 3,5×, 30 s). Uma tentativa por apelido.
 * Nada é revelado durante a semana: depois de cada palpite aparece só "Palpite guardado";
 * no fim, o total e a posição. Quando a semana vira, a semana anterior mostra as respostas,
 * os seus palpites e onde todo mundo marcou.
 */

/** Extrema com menos tempo: 30 s por rodada, nítido por 15 s antes de pixelar. */
const REGRAS = { ...DIFICULDADES.extrema, tempo: 30, nitidezMs: 15_000 };
const MAX = RODADAS_MAPAS * 1000 * REGRAS.mult;
const sal = (semana: string) => `semanal|${semana}`;

function fimTexto(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${String(m).padStart(2, '0')}min` : `${m}min ${String(s % 60).padStart(2, '0')}s`;
}

export function mountMapasSemanal(root: HTMLElement, store: Store): () => void {
  let vivo = true;
  let mm: Minimapa | null = null;
  let pararRelogio = () => {};
  let contagem: number | undefined;
  const persist = () => saveStore(store);
  const st = store.mapas;
  const limpar = () => {
    pararRelogio();
    pararRelogio = () => {};
    mm?.destroy();
    mm = null;
    if (contagem !== undefined) window.clearInterval(contagem);
    contagem = undefined;
  };

  if (!onlineEnabled()) {
    root.innerHTML = `<section class="card prose"><p class="eyebrow">Mapas · Semanal</p><h1>🏆 Desafio semanal</h1>
      <p class="lead">Este modo precisa do servidor do Trivia VLR, que não está ativo nesta versão do site.</p><a class="btn" href="#/mapas">Voltar</a></section>`;
    return () => {};
  }

  let info: SemanalInfo | null = null;
  const local = (): SemanalLocal => (st.semanal[info!.semana] ??= { palpites: [] });

  const cabecalho = (sub = '') => `<div class="mp-head">
      <div><p class="eyebrow">Mapas · Desafio semanal${sub ? ` · ${sub}` : ''}</p><h1>🏆 Desafio semanal</h1></div>
      <a class="btn small" href="#/mapas">← Jogos de mapas</a>
    </div>`;
  const regrasTxt = () =>
    `Semana de ${formatDateBR(info!.semana)} a ${formatDateBR(addDays(info!.semana, 6))} · ${RODADAS_MAPAS} fotos · mapa escondido · zoom 3,5×, desfocado e depois pixelado · ${REGRAS.tempo} s por rodada · uma tentativa`;

  async function abrir() {
    limpar();
    root.innerHTML = loadingHtml('Abrindo o desafio da semana…');
    const r = await semanalInfo();
    if (!vivo) return;
    if (!r.ok) return showFailure(root, r, () => void abrir());
    info = r.data;
    const l = local();
    if (info.meu) {
      l.enviado = { raw: info.meu.raw, rank: info.meu.rank, jogadores: info.jogadores };
      persist();
      return telaJogado();
    }
    if (!getAccount()) return telaApelido();
    if (l.palpites.length >= RODADAS_MAPAS) return void enviar();
    if (!l.palpites.length && !l.inicio) return telaIntro();
    void rodada(l.palpites.length);
  }

  function telaApelido() {
    root.innerHTML = `<section class="card mapas prose">${cabecalho()}
      <p class="lead">As mesmas ${RODADAS_MAPAS} fotos para todo mundo a semana inteira, com as regras da <b>Extrema</b>, mas só 30 s por foto: descubra o mapa e o lugar.
        Ranking próprio, revelado só quando a semana vira.</p>
      <p>Para entrar no ranking você precisa de um <b>apelido</b> (uma tentativa por apelido):</p>
      <div data-nick>${nickForm('sem-nick', 'Criar apelido')}</div>
    </section>${anteriorSlot()}${creditosMapas()}`;
    wireNickForm(root.querySelector<HTMLElement>('[data-nick]')!, () => void abrir());
    montarAnterior();
  }

  function telaIntro() {
    root.innerHTML = `<section class="card mapas prose">${cabecalho()}
      <p class="lead">As mesmas ${RODADAS_MAPAS} fotos para todo mundo até domingo. Ninguém vê resposta nenhuma até a semana virar —
        nem você: depois de cada palpite aparece só “Palpite guardado”.</p>
      <p class="muted">${esc(regrasTxt())}. Até ${formatPoints(MAX)} pts. Não entra no Geral.</p>
      <p><b>${formatPoints(info!.jogadores)}</b> ${info!.jogadores === 1 ? 'pessoa jogou' : 'pessoas jogaram'} esta semana · vira em <b>${fimTexto(info!.fimEm - Date.now())}</b></p>
      <div class="mp-acoes"><button class="btn primary big" type="button" data-ir>Começar (uma tentativa)</button>
        <a class="btn" href="#/mapas/semanal" data-ranking>Ver o ranking da semana</a></div>
      <div data-rk></div>
    </section>${anteriorSlot()}${creditosMapas()}`;
    root.querySelector('[data-ir]')!.addEventListener('click', () => void rodada(0));
    root.querySelector('[data-ranking]')!.addEventListener('click', (e) => {
      e.preventDefault();
      void montarRanking(root.querySelector('[data-rk]'));
    });
    montarAnterior();
  }

  async function rodada(i: number) {
    limpar();
    root.innerHTML = loadingHtml(`Rodada ${i + 1}…`);
    const r = await semanalRodada(info!.semana, i);
    if (!vivo) return;
    if (!r.ok) {
      if (r.status === 422) return void abrir(); // a semana virou
      return showFailure(root, r, () => void rodada(i));
    }
    const l = local();
    // Recarregar a página não devolve tempo: a rodada continua de onde estava.
    if (!l.inicio || l.inicio.rodada !== i) {
      l.inicio = { rodada: i, em: Date.now() };
      persist();
    }
    const resta = REGRAS.tempo * 1000 - (Date.now() - l.inicio.em);
    if (resta <= 0) return guardar(i, null);
    let mapa: string | null = null;
    let palpite: Ponto | null = null;
    root.innerHTML = `<section class="card mapas">
        ${cabecalho(`Rodada ${i + 1} de ${r.data.total}`)}
        <p class="muted mp-sub">${esc(regrasTxt())}</p>
        <div class="mp-jogo">
          <div class="mp-pista">${pistaHtml(r.data.atual, REGRAS, sal(info!.semana))}<div class="mp-tempo" data-tempo></div></div>
          <div class="mp-lado" data-lado></div>
        </div>
      </section>${creditosMapas()}`;
    animarPista(root);
    const lado = () => {
      const el = root.querySelector<HTMLElement>('[data-lado]');
      if (!el) return;
      mm?.destroy();
      mm = null;
      if (!mapa) {
        el.innerHTML = `${escolhaMapaHtml()}<div class="mp-acoes" data-acoes></div>`;
        el.querySelectorAll<HTMLButtonElement>('[data-mapa]').forEach((b) =>
          b.addEventListener('click', () => {
            mapa = b.dataset.mapa!;
            palpite = null;
            lado();
            el.querySelector<HTMLElement>('[data-minimapa]')?.focus({ preventScroll: true });
          }),
        );
      } else {
        const m = mapaDe(mapa);
        el.innerHTML = `<p class="mp-mapa">Seu palpite: <b>${esc(m.nome)}</b> <button type="button" class="btn small ghost mp-trocar" data-trocar>Trocar mapa</button></p>
          ${minimapaHtml(m, urlAsset(m.minimapa))}<div class="mp-acoes" data-acoes></div>`;
        el.querySelector('[data-trocar]')!.addEventListener('click', () => {
          mapa = null;
          palpite = null;
          lado();
        });
        mm = montarMinimapa(el.querySelector<HTMLElement>('[data-minimapa]')!, {
          onPalpite: (p) => {
            palpite = p;
            acoes();
          },
          onConfirmar: () => confirmar(),
        });
        if (palpite) mm.setPalpite(palpite);
      }
      acoes();
    };
    const acoes = () => {
      const el = root.querySelector<HTMLElement>('[data-acoes]');
      if (!el) return;
      el.innerHTML = `<button type="button" class="btn primary big mp-confirmar" data-confirmar${palpite ? '' : ' disabled'}>${
        palpite ? 'Confirmar palpite' : mapa ? 'Clique no minimapa' : 'Escolha o mapa'
      }</button>`;
      el.querySelector('[data-confirmar]')!.addEventListener('click', () => confirmar());
    };
    const confirmar = (tempo = false) => {
      if (!palpite && !tempo) return;
      guardar(i, palpite && mapa ? [palpite.x, palpite.y, mapa] : null);
    };
    lado();
    pararRelogio = relogioRodada(root.querySelector('[data-tempo]'), Math.ceil(resta / 1000), () => confirmar(true));
  }

  /** Grava o palpite ANTES de seguir (recarregar não devolve a rodada) e mostra só "guardado". */
  function guardar(i: number, p: PalpiteRede) {
    limpar();
    const l = local();
    if (l.palpites.length === i) l.palpites.push(p);
    delete l.inicio;
    persist();
    const ultima = l.palpites.length >= RODADAS_MAPAS;
    root.innerHTML = `<section class="card mapas prose mp-guardado">${cabecalho(`Rodada ${i + 1} de ${RODADAS_MAPAS}`)}
      <p class="lead">${p ? '✅ Palpite guardado.' : '⌛ Sem palpite nesta rodada (vale 0).'}</p>
      <p class="muted">A resposta só aparece quando a semana virar.</p>
      <div class="mp-acoes"><button class="btn primary big" type="button" data-prox>${ultima ? 'Enviar e ver minha posição' : `Rodada ${i + 2} →`}</button></div>
    </section>`;
    const b = root.querySelector<HTMLButtonElement>('[data-prox]')!;
    b.addEventListener('click', () => (ultima ? void enviar() : void rodada(i + 1)));
    b.focus({ preventScroll: true });
  }

  async function enviar() {
    limpar();
    root.innerHTML = loadingHtml('Enviando…');
    const r = await enviarSemanal(info!.semana, local().palpites.slice(0, RODADAS_MAPAS));
    if (!vivo) return;
    if (!r.ok) {
      if (r.status === 409 || r.status === 422) return void abrir(); // já enviado (outro aparelho) ou a semana virou
      if (r.status === 401) return telaApelido();
      return showFailure(root, r, () => void enviar());
    }
    local().enviado = { raw: r.data.raw, rank: r.data.rank, jogadores: r.data.jogadores };
    persist();
    telaJogado();
  }

  function telaJogado() {
    limpar();
    const e = local().enviado!;
    root.innerHTML = `<section class="card result mapas">${cabecalho()}
        <p class="big-score"><b>${formatPoints(e.raw)}</b> <span>/ ${formatPoints(MAX)}</span></p>
        <p class="lead">Você está em <b>${e.rank}º</b> de ${formatPoints(Math.max(e.jogadores, e.rank))} nesta semana.</p>
        <p class="muted">As respostas, os seus palpites e onde todo mundo marcou aparecem quando a semana virar, em <b data-vira>${fimTexto(info!.fimEm - Date.now())}</b>.</p>
        <div class="hero-actions"><a class="btn primary" href="#/mapas">Jogos de mapas</a><a class="btn" href="#/mapas/diario">Diário de mapas</a></div>
      </section>
      <div data-rk></div>${anteriorSlot()}${creditosMapas()}`;
    void montarRanking(root.querySelector('[data-rk]'));
    montarAnterior();
    const vira = root.querySelector<HTMLElement>('[data-vira]');
    contagem = window.setInterval(() => {
      const ms = info!.fimEm - Date.now();
      if (vira) vira.textContent = fimTexto(ms);
      if (ms <= 0) void abrir();
    }, 1000);
  }

  async function montarRanking(el: HTMLElement | null) {
    if (!el) return;
    el.innerHTML = `<section class="card"><h2>Ranking da semana</h2><p class="muted">Carregando…</p></section>`;
    const r = await rankingSemanal(info!.semana);
    if (!vivo) return;
    if (!r.ok) {
      el.innerHTML = `<section class="card"><h2>Ranking da semana</h2><p class="muted">Não deu para carregar o ranking agora.</p></section>`;
      return;
    }
    const eu = getAccount()?.nickname;
    el.innerHTML = `<section class="card mp-sem-rk"><h2>Ranking da semana</h2>
      ${
        r.data.top.length
          ? `<ol class="res-list">${r.data.top
              .map((t) => `<li${t.nickname === eu ? ' class="mp-sem-eu"' : ''}><span>${t.rank}. ${avatarHtml(t.avatar ?? null, t.nickname, 'rk-mini-foto')}<b>${esc(t.nickname)}</b></span> <b>${formatPoints(t.raw)}</b></li>`)
              .join('')}</ol>`
          : '<p class="muted">Ninguém jogou ainda esta semana. Seja o primeiro!</p>'
      }
      ${r.data.meu && r.data.meu.rank > r.data.top.length ? `<p>Você: <b>${r.data.meu.rank}º</b> · ${formatPoints(r.data.meu.raw)} pts</p>` : ''}
      <p class="fine muted">${formatPoints(r.data.jogadores)} ${r.data.jogadores === 1 ? 'jogador' : 'jogadores'} · empate: vale quem enviou antes.</p>
    </section>`;
  }

  // ---------------------------------------------------------------- semana passada (revelada)
  const anteriorSlot = () => (info?.anterior ? '<div data-anterior></div>' : '');

  function montarAnterior() {
    const el = root.querySelector<HTMLElement>('[data-anterior]');
    const semana = info?.anterior;
    if (!el || !semana) return;
    el.innerHTML = `<section class="card"><h2>Resultado da semana passada</h2><p class="muted">Carregando…</p></section>`;
    void revelacaoSemanal(semana).then((r) => {
      if (!vivo || !el.isConnected) return;
      if (!r.ok) {
        el.innerHTML = `<section class="card"><h2>Resultado da semana passada</h2><p class="muted">Não deu para carregar agora.</p></section>`;
        return;
      }
      const d = r.data;
      // Palpite no mapa errado não vai para o minimapa certo.
      const doServidor = d.meus ? d.meus.map((x) => (x.mapaErrado ? null : x.palpite)) : null;
      // Reserva: o servidor não achou envio desta conta, mas este aparelho guardou os palpites daquela semana.
      const guardados = st.semanal[semana]?.palpites ?? [];
      const doAparelho =
        !d.meus && guardados.some(Boolean)
          ? d.rodadas.map((x, i) => {
              const p = guardados[i];
              return p && p.length === 3 && p[2] === x.mapa ? p : null;
            })
          : null;
      const meus = doServidor ?? doAparelho;
      const nick = getAccount()?.nickname;
      const aviso = d.meu
        ? ''
        : doAparelho
          ? `<p class="mp-sem-aviso">Não achamos um envio ${nick ? `da conta <b>${esc(nick)}</b>` : 'seu'} nesta semana no servidor. Os pontos amarelos são os palpites guardados <b>neste aparelho</b>${
              doAparelho.some(Boolean) ? '' : ' (nenhum caiu no mapa certo)'
            }.</p>`
          : `<p class="mp-sem-aviso">${
              nick
                ? `A conta <b>${esc(nick)}</b> não tem envio na semana de ${formatDateBR(semana)}, por isso só aparecem as respostas.
                  Se você jogou com outra conta, entre com ela para ver onde marcou. Se jogou nesta semana (de ${formatDateBR(addDays(semana, 7))}), o resultado sai quando ela virar.`
                : 'Entre com o seu apelido para ver onde você marcou.'
            }</p>`;
      const linhas = d.meus
        ? `<ol class="res-list">${d.meus
            .map(
              (x, i) => `<li class="res-row"><div class="res-top"><span class="res-n">${i + 1}</span>
                <span class="res-q">${esc(nomeExibido(x))} <span class="muted">· ${esc(mapaDe(x.mapa).nome)}</span></span>
                <span class="res-pts">${formatPoints(x.pontos * REGRAS.mult)}</span></div>
                <div class="res-a muted">${x.palpite ? `Distância: ${esc(distTexto(x))}` : 'Sem palpite'}</div></li>`,
            )
            .join('')}</ol>`
        : '';
      el.innerHTML = `<section class="card mp-stats">
          <h2>Resultado da semana passada <span class="muted">· ${formatDateBR(semana)}</span></h2>
          ${d.meu ? `<p class="mp-st-lead">Você ficou em <b>${d.meu.rank}º</b> de ${formatPoints(d.jogadores)} com <b>${formatPoints(d.meu.raw)}</b> pts.</p>` : `<p class="mp-st-lead">${formatPoints(d.jogadores)} ${d.jogadores === 1 ? 'jogador' : 'jogadores'}.</p>`}
          ${aviso}
          ${linhas}
          ${calorHtml({ rodadas: d.rodadas }, meus)}
          <p class="fine muted">Os pontos no mapa de calor são de quem acertou o mapa: ${d.rodadas.map((x, i) => `${i + 1}ª ${x.acertaramMapa}`).join(' · ')}.</p>
        </section>`;
    });
  }

  void abrir();
  return () => {
    vivo = false;
    limpar();
  };
}
