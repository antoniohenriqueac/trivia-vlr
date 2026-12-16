import { janelaDaSubida, subidaNoGrupo, type LinhaSubida } from '../game/ranked';
import { formatPoints } from '../game/scoring';
import { getAccount } from '../online/api';
import { EMOJI_MEDALHA, NOME_MEDALHA, classeLiga, emblemaHtml, nomeLiga, type Medalha, type RankedMe } from '../online/ranked';
import { degrauDe } from '../game/skins';
import { ligaDoDegrau, proximoDegrau } from '../game/elo';
import { esc } from './html';

/**
 * Momentos animados do competitivo:
 *   - fim de partida: o rating que a partida valeu e o grupo da semana com a posição do jogador mudando;
 *   - mudança de elo: o brasão grande do elo novo, quando o rating passa de faixa;
 *   - virada da semana: na primeira entrada depois dela, como o grupo fechou (e a medalha, se veio);
 *   - fim da colocação: a tela inteira com o brasão da liga em que o jogador caiu.
 */

const semMovimento = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const sinal = (n: number) => (n > 0 ? `+${formatPoints(n)}` : `−${formatPoints(-n)}`);

// ------------------------------------------------------------------ fim de partida

/** Altura de uma linha da lista (px): as linhas são posicionadas por `transform` para poderem trocar de lugar. */
const ALTURA_LINHA = 46;
const ESPERA_MS = 700;
const TROCA_MS = 900;

/**
 * Desenha em `el` o grupo da semana depois da última partida. Com `animar`, começa em como o grupo
 * estava antes da partida e mostra o jogador indo para o lugar novo, com os pontos contando.
 * Devolve a função que cancela a animação (a tela foi trocada).
 */
/**
 * As barrinhas das partidas de colocação: cada partida jogada na cor do resultado
 * (verde vitória, vermelho derrota, cinza empate).
 */
export function pipsColocacaoHtml(m: RankedMe): string {
  const jogadas = m.form.slice(-m.placement.played);
  const nome = { win: 'vitória', loss: 'derrota', draw: 'empate' } as const;
  const pips = Array.from({ length: m.placement.total }, (_, i) => {
    const r = i < m.placement.played ? jogadas[i - (m.placement.played - jogadas.length)] : undefined;
    return `<i class="rk-pip${i < m.placement.played ? ` rk-pip-ok${r ? ` rk-pip-${r}` : ''}` : ''}"${r ? ` title="Partida ${i + 1}: ${nome[r]}"` : ''}></i>`;
  }).join('');
  return `<p class="rk-pips" aria-hidden="true">${pips}</p>`;
}

/** "+12 de rating · 1.103 · faltam 17 para o Ouro II": o que a última partida fez com o rating. */
export function ratingDaPartidaHtml(m: RankedMe): string {
  const d = m.lastMatch?.delta;
  if (m.league === null || !m.rating || d == null) return '';
  const prox = proximoDegrau(degrauDe(m.league, m.division), m.rating.value);
  const alvo = prox ? ligaDoDegrau(prox.degrau) : null;
  return `<p class="rkf-rating">${emblemaHtml(m.league, '', m.division)}
      <b class="${d > 0 ? 'rkf-bom' : d < 0 ? 'rkf-ruim' : ''}">${d === 0 ? '±0' : sinal(d)}</b> de rating · agora <b>${formatPoints(m.rating.value)}</b>${
        prox && alvo ? ` <span>· faltam ${formatPoints(prox.falta)} para o ${esc(nomeLiga(alvo.league, alvo.division))}</span>` : ''
      }</p>`;
}

export function montarSubida(el: HTMLElement, m: RankedMe, animar: boolean): () => void {
  const lm = m.lastMatch;
  if (m.league === null) {
    const falta = m.placement.total - m.placement.played;
    el.innerHTML = `<div class="rkf rkf-colocacao">
        <p class="rkf-tit">${emblemaHtml(null)} Partidas de colocação <span>${m.placement.played} de ${m.placement.total}</span></p>
        ${pipsColocacaoHtml(m)}
        <p class="muted">${falta > 0 ? `Faltam ${falta} para descobrir a sua liga.` : 'Colocação concluída!'}</p>
      </div>`;
    return () => {};
  }
  const ratingLinha = ratingDaPartidaHtml(m);
  if (!m.group || !lm) {
    el.innerHTML = ratingLinha ? `<div class="rkf ${classeLiga(m.league)}">${ratingLinha}</div>` : '';
    return () => {};
  }
  const delta = lm.points;
  const linhas = janelaDaSubida(subidaNoGrupo(m.group.rows, delta, lm.outcome === 'win'));
  const eu = linhas.find((l) => l.me);
  const mover = animar && !semMovimento() && !!eu && (eu.posAntes !== eu.posDepois || delta !== 0);
  // A ordem na tela é a posição relativa dentro da janela (antes ou depois).
  const ordem = (campo: 'posAntes' | 'posDepois') => new Map([...linhas].sort((a, b) => a[campo] - b[campo]).map((l, i) => [l, i]));
  const antes = ordem('posAntes');
  const depois = ordem('posDepois');
  const y = (l: LinhaSubida, quando: Map<LinhaSubida, number>) => `translateY(${quando.get(l)! * ALTURA_LINHA}px)`;
  const inicio = mover ? antes : depois;
  const nota =
    delta === 0
      ? lm.outcome === 'draw'
        ? 'Empate não muda os pontos.'
        : 'Esta partida não valeu pontos do grupo: só as 3 primeiras da semana contra o mesmo adversário pontuam (e, daí em diante, o rating vale metade).'
      : '';
  el.innerHTML = `<div class="rkf ${classeLiga(m.league)}">
      ${ratingLinha}
      <p class="rkf-tit">🏁 Grupo da semana</p>
      <ol class="rkf-lista" style="height:${linhas.length * ALTURA_LINHA}px">${linhas
        .map(
          (l) => `<li class="rkf-linha${l.me ? ' rkf-eu' : ''}" style="transform:${y(l, inicio)}">
            <span class="rkf-pos" data-pos>${mover ? l.posAntes : l.posDepois}</span>
            <span class="rkf-nick">${esc(l.nickname)}${l.me ? ' <span class="you">você</span>' : ''}</span>
            ${l.me && delta ? `<span class="rkf-delta ${delta > 0 ? 'rkf-bom' : 'rkf-ruim'}${mover ? '' : ' rkf-on'}" data-delta>${sinal(delta)}</span>` : ''}
            <b class="rkf-pts" data-pts>${formatPoints(mover ? l.ptsAntes : l.ptsDepois)}</b></li>`,
        )
        .join('')}</ol>
      ${nota ? `<p class="fine">${nota}</p>` : ''}
    </div>`;
  if (!mover) return () => {};

  const itens = [...el.querySelectorAll<HTMLElement>('.rkf-linha')];
  let vivo = true;
  let quadro = 0;
  const espera = window.setTimeout(() => {
    if (!vivo) return;
    linhas.forEach((l, i) => {
      const li = itens[i];
      li.style.transform = y(l, depois);
      li.querySelector<HTMLElement>('[data-pos]')!.textContent = String(l.posDepois);
      if (l.me) {
        li.classList.add(eu!.posDepois < eu!.posAntes ? 'rkf-subiu' : eu!.posDepois > eu!.posAntes ? 'rkf-desceu' : 'rkf-ficou');
        li.querySelector<HTMLElement>('[data-delta]')?.classList.add('rkf-on');
      }
    });
    // Os pontos do jogador contam até o valor novo enquanto a linha anda.
    const pts = itens[linhas.indexOf(eu!)].querySelector<HTMLElement>('[data-pts]')!;
    const t0 = performance.now();
    const passo = (t: number) => {
      if (!vivo) return;
      const k = Math.min(1, (t - t0) / TROCA_MS);
      pts.textContent = formatPoints(Math.round(eu!.ptsAntes + (eu!.ptsDepois - eu!.ptsAntes) * (1 - (1 - k) ** 3)));
      if (k < 1) quadro = requestAnimationFrame(passo);
    };
    quadro = requestAnimationFrame(passo);
  }, ESPERA_MS);
  return () => {
    vivo = false;
    window.clearTimeout(espera);
    cancelAnimationFrame(quadro);
  };
}

// ------------------------------------------------------------------ virada da semana

const VIRADA_KEY = 'triviavlr:virada';
const SEMANA_MS = 7 * 86_400_000;

/** A semana fechada de `m.last` é a que acabou de virar, e este aparelho ainda não mostrou a tela dela? */
export function viradaPendente(m: RankedMe): boolean {
  const acc = getAccount();
  if (!acc || !m.last) return false;
  // Só a semana imediatamente anterior: um resultado antigo (jogador sumido há semanas) não é novidade.
  if (Date.parse(m.week.from) - Date.parse(m.last.week) !== SEMANA_MS) return false;
  try {
    return localStorage.getItem(VIRADA_KEY) !== `${acc.playerId}:${m.last.week}`;
  } catch {
    return false;
  }
}

function marcarViradaVista(m: RankedMe) {
  const acc = getAccount();
  if (!acc || !m.last) return;
  try {
    localStorage.setItem(VIRADA_KEY, `${acc.playerId}:${m.last.week}`);
  } catch {
    /* modo privado */
  }
}

const ehMedalha = (r: string): r is Medalha => r === 'ouro' || r === 'prata' || r === 'bronze';

/** Um aviso de tela cheia com o brasão (ou a medalha) no meio; fecha no botão ou no Esc. */
function avisoGrande(o: { classe: string; selo: string; brasao: string; titulo: string; frase: string; resumo: string }): boolean {
  const dlg = document.createElement('dialog');
  if (typeof dlg.showModal !== 'function') return false;
  dlg.className = `rkv ${o.classe}`;
  dlg.setAttribute('aria-labelledby', 'rkv-titulo');
  dlg.innerHTML = `<div class="rkv-caixa">
      <p class="rkv-selo">${o.selo}</p>
      <div class="rkv-brasao">${o.brasao}</div>
      <h2 id="rkv-titulo">${o.titulo}</h2>
      <p class="rkv-frase">${o.frase}</p>
      <p class="rkv-resumo">${o.resumo}</p>
      <button type="button" class="btn primary big" data-rkv-ok>Continuar</button>
    </div>`;
  dlg.querySelector('[data-rkv-ok]')!.addEventListener('click', () => {
    dlg.close();
    dlg.remove();
  });
  dlg.addEventListener('cancel', () => dlg.remove());
  document.body.appendChild(dlg);
  dlg.showModal();
  return true;
}

/**
 * Tela da virada: como o grupo da semana passada fechou e, para os três primeiros, a medalha.
 * O elo não muda na virada (ele acompanha o rating). Aparece uma vez por semana por aparelho. `true` se mostrou.
 */
export function mostrarVirada(m: RankedMe): boolean {
  if (!viradaPendente(m) || m.league === null || document.querySelector('.rkv')) return false;
  const l = m.last!;
  marcarViradaVista(m);
  const medalha = ehMedalha(l.result) ? l.result : null;
  const lugar = l.position ? `<b>${l.position}º de ${l.size}</b>` : '';
  return avisoGrande({
    classe: `${medalha ? 'rkv-subiu' : 'rkv-ficou'} ${classeLiga(m.league)}`,
    selo: medalha ? 'Medalha da semana' : 'Semana fechada',
    brasao: medalha ? `<span class="rkv-medalha" aria-hidden="true">${EMOJI_MEDALHA[medalha]}</span>` : emblemaHtml(m.league, 'rkv-emblema', m.division, true),
    titulo: medalha ? `Medalha de ${NOME_MEDALHA[medalha]}!` : 'Semana nova, grupo novo',
    frase: medalha ? 'Ela fica contada no seu perfil.' : 'Os três primeiros de cada grupo levam a medalha da semana.',
    resumo: lugar ? `Semana passada você ficou em ${lugar} no grupo, com <b>${formatPoints(l.points)}</b> pts.` : 'A semana passada fechou.',
  });
}

// ------------------------------------------------------------------ mudança de elo

const ELO_KEY = 'triviavlr:elo';

/** O degrau que este aparelho viu por último para a conta; null = nunca viu. */
function degrauVisto(playerId: string): number | null {
  try {
    const v = JSON.parse(localStorage.getItem(ELO_KEY) ?? 'null') as { playerId: string; degrau: number } | null;
    return v && v.playerId === playerId && Number.isInteger(v.degrau) ? v.degrau : null;
  } catch {
    return null;
  }
}
function guardarDegrau(playerId: string, degrau: number) {
  try {
    localStorage.setItem(ELO_KEY, JSON.stringify({ playerId, degrau }));
  } catch {
    /* modo privado */
  }
}

/**
 * O elo mudou desde a última vez que este aparelho olhou (o rating passou de faixa numa partida)?
 * Mostra o brasão novo, uma vez. Na primeira vez que vê a conta, só guarda o elo. `true` se mostrou.
 */
export function mostrarMudancaDeElo(m: RankedMe): boolean {
  const acc = getAccount();
  if (!acc || m.league === null) return false;
  const agora = degrauDe(m.league, m.division);
  const antes = degrauVisto(acc.playerId);
  if (antes === agora) return false;
  guardarDegrau(acc.playerId, agora);
  if (antes === null || document.querySelector('.rkv, .rkc')) return false;
  const subiu = agora > antes;
  const de = ligaDoDegrau(antes);
  const nome = esc(nomeLiga(m.league, m.division));
  const prox = m.rating ? proximoDegrau(agora, m.rating.value) : null;
  const alvo = prox ? ligaDoDegrau(prox.degrau) : null;
  return avisoGrande({
    classe: `${subiu ? 'rkv-subiu' : 'rkv-caiu'} ${classeLiga(m.league)}`,
    selo: subiu ? (de.league !== m.league ? 'Promoção' : 'Subida') : de.league !== m.league ? 'Rebaixamento' : 'Queda',
    brasao: `<span class="rkv-antes">${emblemaHtml(de.league, '', de.division)}</span>${emblemaHtml(m.league, 'rkv-emblema', m.division, true)}`,
    titulo: subiu ? `Você subiu para o ${nome}!` : `Você caiu para o ${nome}`,
    frase: subiu ? 'O seu rating passou para a faixa de cima.' : 'O seu rating saiu da faixa. Bora recuperar.',
    resumo: m.rating
      ? `Rating: <b>${formatPoints(m.rating.value)}</b>${prox && alvo ? ` · faltam ${formatPoints(prox.falta)} para o ${esc(nomeLiga(alvo.league, alvo.division))}` : ''}.`
      : '',
  });
}

// ------------------------------------------------------------------ fim da colocação

const COLOCACAO_KEY = 'triviavlr:colocacao';

/**
 * O jogador acabou de fechar as partidas de colocação e este aparelho ainda não mostrou a liga dele?
 * Só vale enquanto ele não jogou mais nada depois delas: quem já tem liga há tempos não vê a tela.
 */
export function colocacaoPendente(m: RankedMe): boolean {
  const acc = getAccount();
  if (!acc || m.league === null || m.record.games > m.placement.total) return false;
  try {
    return localStorage.getItem(COLOCACAO_KEY) !== acc.playerId;
  } catch {
    return false;
  }
}

/**
 * Tela do fim da colocação: toma a tela toda, com o brasão da liga bem grande e o "Parabéns! Você pegou …".
 * Aparece uma vez por conta neste aparelho; clique, Esc ou o botão fecham. `true` se mostrou.
 */
export function mostrarColocacao(m: RankedMe): boolean {
  if (!colocacaoPendente(m) || m.league === null || document.querySelector('.rkc')) return false;
  const dlg = document.createElement('dialog');
  if (typeof dlg.showModal !== 'function') return false;
  try {
    localStorage.setItem(COLOCACAO_KEY, getAccount()!.playerId);
  } catch {
    /* modo privado */
  }
  // O elo da colocação já foi mostrado aqui: não vira "você subiu" depois.
  guardarDegrau(getAccount()!.playerId, degrauDe(m.league, m.division));
  const jogadas = m.form.slice(-m.placement.total);
  const v = jogadas.filter((r) => r === 'win').length;
  const d = jogadas.filter((r) => r === 'loss').length;
  const e = jogadas.length - v - d;
  const partes = [v ? `${v} vitória${v === 1 ? '' : 's'}` : '', d ? `${d} derrota${d === 1 ? '' : 's'}` : '', e ? `${e} empate${e === 1 ? '' : 's'}` : ''].filter(Boolean);
  dlg.className = `rkc ${classeLiga(m.league)}`;
  dlg.setAttribute('aria-labelledby', 'rkc-titulo');
  dlg.innerHTML = `<div class="rkc-caixa">
      <p class="rkc-selo">Colocação concluída</p>
      <div class="rkc-brasao"><i class="rkc-raios" aria-hidden="true"></i>${emblemaHtml(m.league, 'rkc-emblema', m.division, true)}</div>
      <h2 id="rkc-titulo"><span>Parabéns! Você pegou</span><b>${esc(nomeLiga(m.league, m.division))}</b></h2>
      ${partes.length ? `<p class="rkc-frase">${partes.join(' · ')} nas partidas de colocação</p>` : ''}
      <p class="rkc-sub">${m.rating ? `Seu rating começa em <b>${formatPoints(m.rating.value)}</b>. ` : ''}Daqui em diante o elo acompanha o rating: venceu e passou de faixa, subiu na hora.</p>
      <button type="button" class="btn primary big" data-rkc-ok>Continuar</button>
    </div>`;
  const fechar = () => {
    if (dlg.open) dlg.close();
    dlg.remove();
  };
  dlg.querySelector('[data-rkc-ok]')!.addEventListener('click', fechar);
  dlg.addEventListener('cancel', () => dlg.remove());
  document.body.appendChild(dlg);
  dlg.showModal();
  return true;
}
