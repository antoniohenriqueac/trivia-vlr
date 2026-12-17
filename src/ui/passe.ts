import { ESPECIAIS_PIXEL, PECAS_PIXEL, POSES_PIXEL, type BonecoPixel, type ItemPixel } from '../game/avatar-pixel';
import { NIVEL_FINAL, PREMIOS, TRILHA, idPremio, nomePremio, proximoPremio, type Premio } from '../game/passe';
import { formatPoints } from '../game/scoring';
import { getAccount, onlineEnabled } from '../online/api';
import { getPasse, type MissaoPasse, type Passe } from '../online/passe';
import { passeVisto } from './passe-ponto';
import { meuBoneco } from '../online/ranked';
import { pixelGiroHtml, pixelHtml } from './avatar-pixel';
import { esc } from './html';

/**
 * #/passe — o Passe: as missões de hoje e da semana, o nível e a trilha de prêmios (peças, poses e
 * personagens do avatar pixel). Abrir a página é o que confere e grava as missões completadas.
 */

/** "5h 12min", "3 dias", "menos de 1 min". */
export function faltaHtml(ms: number): string {
  const min = Math.max(0, Math.floor(ms / 60_000));
  if (min >= 2 * 1440) return `${Math.floor(min / 1440)} dias`;
  if (min >= 1440) return `1 dia e ${Math.floor((min - 1440) / 60)}h`;
  if (min >= 60) return `${Math.floor(min / 60)}h ${min % 60}min`;
  return min >= 1 ? `${min} min` : 'menos de 1 min';
}

function missaoHtml(m: MissaoPasse): string {
  return `<li class="ps-missao${m.done ? ' ps-feita' : ''}">
      <p class="ps-missao-txt"><span>${esc(m.text)}</span><b>${m.done ? '✓' : `+${m.points}`}</b></p>
      <div class="ps-barra" role="img" aria-label="${m.progress} de ${m.n}"><i style="width:${Math.round((m.progress / m.n) * 100)}%"></i></div>
      <p class="ps-missao-num">${m.done ? 'Completa' : `${m.progress} de ${m.n}`}</p>
    </li>`;
}

export function missoesHtml(p: Passe): string {
  const bloco = (titulo: string, falta: number, ms: MissaoPasse[]) =>
    `<div class="ps-bloco"><h2>${titulo} <small>troca em ${faltaHtml(falta)}</small></h2><ul class="ps-missoes">${ms.map(missaoHtml).join('')}</ul></div>`;
  return `<div class="ps-blocos">${bloco('☀️ Hoje', p.daily.endsIn, p.daily.missions)}${bloco('📅 Semana', p.weekly.endsIn, p.weekly.missions)}</div>`;
}

/** O desenho de um prêmio no boneco do jogador. */
function premioImg(pr: Premio, eu: BonecoPixel): string {
  if (pr.tipo === 'pose') return pixelGiroHtml({ ...eu, especial: 0, pose: POSES_PIXEL.findIndex((x) => x.id === pr.id) }, 'av-px-mini');
  if (pr.tipo === 'especial') return pixelHtml({ ...eu, especial: ESPECIAIS_PIXEL.findIndex((x) => x.id === pr.id), veste: 0 }, 'av-px-mini', { corpo: true, semFundo: true });
  const i = (PECAS_PIXEL[pr.peca] as readonly ItemPixel[]).findIndex((x) => x.arq === pr.arq);
  // Cabelo e cabeça de perto (o rosto); o resto no corpo inteiro. Para mostrar o cabelo, sem chapéu por cima.
  const b = { ...eu, especial: 0, [pr.peca]: i, ...(pr.peca === 'cabelo' ? { cabeca: 0 } : {}) };
  return pixelHtml(b, 'av-px-mini', { corpo: pr.peca !== 'cabelo' && pr.peca !== 'cabeca', semFundo: true });
}

export function nivelHtml(p: Passe): string {
  const noFim = p.level >= NIVEL_FINAL;
  const noNivel = noFim ? p.perLevel : p.points - p.level * p.perLevel;
  const prox = proximoPremio(p.level);
  return `<div class="ps-nivel">
      <p class="ps-nivel-num"><span>Nível <b>${p.level}</b></span><small>${formatPoints(p.points)} pontos</small></p>
      <div class="ps-barra ps-barra-nivel" role="img" aria-label="${noNivel} de ${p.perLevel} pontos neste nível"><i style="width:${Math.round((noNivel / p.perLevel) * 100)}%"></i></div>
      <p class="ps-nivel-prox">${
        noFim || !prox
          ? 'Você liberou tudo o que o passe tem hoje. Prêmios novos entram no fim da trilha.'
          : prox.nivel === p.level + 1
            ? `Faltam <b>${p.perLevel - noNivel}</b> pontos para o nível ${p.level + 1}: <b>${esc(nomePremio(prox.premio))}</b>`
            : `Faltam <b>${p.perLevel - noNivel}</b> pontos para o nível ${p.level + 1}. Próximo prêmio: <b>${esc(nomePremio(prox.premio))}</b>, no nível ${prox.nivel}.`
      }</p>
    </div>`;
}

export function trilhaHtml(p: Passe, eu: BonecoPixel): string {
  const tenho = new Set(p.owned);
  const prox = proximoPremio(p.level)?.nivel;
  return `<ol class="ps-trilha">${PREMIOS.map(({ nivel: nv, premio: pr }) => {
    const id = idPremio(pr);
    const meu = tenho.has(id);
    const estado = meu ? (nv <= p.level ? '✓ Liberado' : '✓ Já é seu') : nv === prox ? 'Próximo' : '🔒';
    // Antes do prêmio final, o trecho da trilha que ainda não tem prêmio.
    const salto = nv === NIVEL_FINAL && nv > TRILHA.length + 1 ? `<li class="ps-salto">Níveis ${TRILHA.length + 1} a ${nv - 1}: prêmios novos chegam com o tempo. No fim do passe:</li>` : '';
    return `${salto}<li class="ps-premio${meu ? ' ps-meu' : ''}${!meu && nv === prox ? ' ps-prox' : ''}${pr.tipo !== 'peca' ? ' ps-grande' : ''}">
        <span class="ps-premio-nv">Nível ${nv}</span>
        <span class="ps-premio-img">${premioImg(pr, eu)}</span>
        <b>${esc(nomePremio(pr))}</b>
        <small>${estado}</small>
      </li>`;
  }).join('')}</ol>`;
}

/** O que acabou de acontecer ao abrir o passe: missões completadas e prêmios liberados. */
export function novidadesHtml(p: Passe): string {
  if (!p.earned.length && !p.unlocked.length) return '';
  const premios = p.unlocked.map((id) => PREMIOS.find((x) => idPremio(x.premio) === id)?.premio).filter((x): x is Premio => !!x);
  return `<div class="ps-novo" role="status">
      ${p.earned.length ? `<p>✅ ${p.earned.length === 1 ? 'Missão completa' : 'Missões completas'}: ${p.earned.map((e) => `${esc(e.text)} <b>+${e.points}</b>`).join(' · ')}</p>` : ''}
      ${premios.length ? `<p>🎁 ${premios.length === 1 ? 'Você liberou' : 'Você liberou'}: <b>${premios.map((x) => esc(nomePremio(x))).join(', ')}</b>. Já ${premios.length === 1 ? 'está' : 'estão'} no editor do avatar.</p>` : ''}
    </div>`;
}

export function passeHtml(p: Passe, eu: BonecoPixel): string {
  return `${novidadesHtml(p)}${nivelHtml(p)}${missoesHtml(p)}
    <h2>🎁 Prêmios</h2>
    <p class="muted">Um prêmio por nível, para sempre seu. O passe não tem prazo: jogue no seu ritmo.</p>
    ${trilhaHtml(p, eu)}
    <p class="fine">As missões contam o que você vence no site: acertar os jogos diários (a missão do dia diz quais 2 valem hoje) e vencer partidas ao vivo (1x1, duo, competitivo e campeonato). Jogar sem vencer não conta. A missão é conferida quando você abre esta página; as de ontem e da semana passada ainda entram.</p>`;
}

export function mountPasse(main: HTMLElement): () => void {
  let alive = true;
  const casca = (corpo: string) => `<section class="card ps"><p class="eyebrow">Passe de Batalha</p><h1>🎟️ Passe de Batalha do Trivia VLR</h1>${corpo}</section>`;
  const acc = onlineEnabled() ? getAccount() : null;
  if (!acc) {
    main.innerHTML = casca(`<p class="lead">Complete missões diárias e semanais, suba de nível e libere roupas, poses e personagens para o seu avatar. É de graça e não tem prazo.</p>
      <p class="hero-actions"><button type="button" class="btn primary" data-ps-entrar>Entrar para começar</button></p>`);
    main.querySelector('[data-ps-entrar]')?.addEventListener('click', () => document.querySelector<HTMLButtonElement>('.me-entrar')?.click());
    return () => {};
  }
  const carregar = async () => {
    main.innerHTML = casca('<p class="muted">Carregando o seu passe…</p>');
    const r = await getPasse();
    if (!alive) return;
    if (!r.ok) {
      main.innerHTML = casca('<p class="muted">Não deu para carregar o passe agora.</p><p><button type="button" class="btn" data-ps-de-novo>Tentar de novo</button></p>');
      main.querySelector('[data-ps-de-novo]')?.addEventListener('click', () => void carregar());
      return;
    }
    main.innerHTML = casca(`<p class="lead">Complete missões, suba de nível e libere peças para o seu avatar.</p>${passeHtml(passeVisto(r.data), meuBoneco(acc.nickname))}`);
  };
  void carregar();
  return () => {
    alive = false;
  };
}
