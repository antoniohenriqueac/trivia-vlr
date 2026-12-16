import { APRESSA_MS, CONTAGEM_LOJA_MS, FASE_COMPRA_MS, CAOS_BUFFS, CAOS_DEBUFFS, PRECO_BUFF, PRECO_DEBUFF, RODADA_DUELO_MS, RODADA_MAPA_OCULTO, baseDaConta, fmtMult, precoCompra, type CaosBuff, type CaosDaRodada, type CaosDebuff, type CaosVisto, type CompraLoja, type DueloRodada, type DueloView, type LojaView } from '../game/duelo';
import { avatarHtml, emblemaHtml } from '../online/ranked';
import { bonecoDe } from '../game/avatar';
import { pixelLutadorHtml } from './avatar-pixel';
import { REGRAS_DUELO, nomeExibido, type PalpiteRede, type Ponto } from '../game/mapas';
import { formatPoints } from '../game/scoring';
import { esc } from './html';
import { MAPAS, botaoReporteHtml, chamadaReporteHtml, mapaDe, pistaHtml, pistaInteira, urlAsset } from './mapas';
import { criarContagem } from './contagem';
import { ROTULO_SOM, alternarSom, modoSom, musica, pararMusica, tocar } from './som';
import { minimapaHtml, montarMinimapa, rascunhoAdiado, type Marca, type Minimapa } from './minimapa';

/**
 * Tela do Duelo de Mapas (a partida do ranked; também jogável no 1x1 por código).
 * O servidor manda a `DueloView`; aqui só se desenha e se manda o palpite. O estado local
 * é o que ainda não foi enviado: o ponto marcado e, no mapa escondido, o mapa escolhido.
 */

export interface DueloHost {
  /** Onde a partida é desenhada. */
  root: HTMLElement;
  /** Manda a jogada; false = sem conexão. */
  move(m: Record<string, unknown>): boolean;
  /** Pede o estado de novo (alarme do servidor atrasado). */
  sync(): void;
  /** Ranked: liga de cada lado (null = na colocação); undefined = sala comum, sem emblema. */
  ligaDe?(quem: 'me' | 'opp'): number | null | undefined;
  /** Foto de cada lado (null/undefined = sem foto: fica a inicial do nick). */
  avatarDe?(quem: 'me' | 'opp'): string | null | undefined;
  /** O último avatar pixel salvo de cada lado. */
  pixelDe?(quem: 'me' | 'opp'): string | null | undefined;
  /** O oponente está conectado? (sem isso, o placar não mostra a conexão) */
  oppOnline?(): boolean;
  /** Redesenha (mudou o estado local, não o do servidor). */
  redraw(): void;
  meName(): string;
  oppName(): string;
}

const toPonto = (p: PalpiteRede): Ponto | null => (p ? { x: p[0], y: p[1] } : null);
const pct = (vida: number, max: number) => Math.max(0, Math.min(100, (vida / max) * 100));

/**
 * Um painel do placar novo (a partida, a tela de assistir, as duplas e a revisão usam o mesmo): a cor
 * do painel É a vida (esvazia do centro para fora). `nome` já vem em HTML; `rotulo` é o texto para leitores
 * de tela; `retrato` é a foto (com o emblema), se houver; `golpe` = dano que acabou de levar.
 */
export function painelPlacarHtml(quem: 'me' | 'opp', p: { nome: string; rotulo: string; vida: number; max: number; golpe?: number; retrato?: string }): string {
  const frac = p.max > 0 ? p.vida / p.max : 0;
  return `<div class="sb-lado ${quem === 'me' ? 'du-me' : 'du-opp'}${p.vida <= 0 ? ' du-zerou' : ''}${p.golpe ? ' du-golpe' : ''}${frac <= 0.25 ? ' du-baixa' : ''}">
      <span class="du-vida-barra" role="meter" aria-valuemin="0" aria-valuemax="${p.max}" aria-valuenow="${p.vida}" aria-label="Vida de ${esc(p.rotulo)}"><span style="width:${pct(p.vida, p.max)}%"></span></span>
      ${p.retrato ? `<span class="sb-ret">${p.retrato}</span>` : ''}
      <span class="sb-info"><span class="sb-quem"><span class="sb-nick">${p.nome}</span></span>
      <b class="du-vida-num">${p.golpe ? `<small class="du-dano">−${formatPoints(p.golpe)}</small> ` : ''}<span>${formatPoints(p.vida)}</span></b></span>
    </div>`;
}
/** Quem joga, para o boneco dele: o avatar (o pixel, se usa um) e o apelido (sem avatar pixel, o boneco é o sorteado por ele). */
export interface Lutador {
  avatar?: string | null;
  /** O último avatar pixel salvo (o boneco, mesmo com foto). */
  pixel?: string | null;
  nick: string;
}

/**
 * Os bonecos pixel de quem joga, em pé em cima do placar, um lado virado para o outro (no Duo, os dois de cada
 * dupla). `venceu` = o lado que ganhou a rodada (faz o double bíceps; o outro leva o golpe); com `fim`, a partida (comemora).
 */
export function lutadoresHtml(me: readonly Lutador[], opp: readonly Lutador[], venceu: 'me' | 'opp' | null = null, fim = false): string {
  // Rodada vencida: double bíceps; a partida, a comemoração.
  const pose = fim ? 'comemorar' : 'double-biceps';
  const lado = (quem: 'me' | 'opp', lutadores: readonly Lutador[]) =>
    lutadores.map((l) => pixelLutadorHtml(bonecoDe(l.avatar, l.nick, l.pixel), 'sb-boneco', quem === 'me' ? 'dir' : 'esq', venceu === quem ? pose : null)).join('');
  const esq = lado('me', me);
  const dir = lado('opp', opp);
  const cls = (quem: 'me' | 'opp') => `sb-bonecos sb-bonecos-${quem}${venceu && venceu !== quem ? ' sb-apanha' : ''}`;
  return `<div class="sb-lutadores" aria-hidden="true"><span class="${cls('me')}">${esq}</span><span class="${cls('opp')}">${dir}</span></div>`;
}
/** O meio do placar: um rótulo pequeno em cima (a rodada) e o relógio embaixo. */
export const meioPlacarHtml = (rotulo: string, tempo: string) => `<div class="sb-meio"><span class="sb-rod">${rotulo}</span><b class="sb-tempo" data-du-rel>${tempo}</b></div>`;
/** A etiqueta do multiplicador atual (amarela acima de ×1). */
export const multPlacarHtml = (mult: number, title: string) => `<span class="sb-mult${mult > 1 ? ' sb-mult-on' : ''}" title="${title}">${fmtMult(mult)}</span>`;

/**
 * Aviso da virada para o mapa escondido (sem ele a regra parece surgir do nada): aparece na revelação
 * da última rodada com o mapa à vista (`fechadas` = rodadas já fechadas) e durante a primeira rodada da regra.
 */
export function avisoOcultoHtml(g: { round: number; revealUntil: number | null; rodadas: unknown[] }, acabou = false): string {
  const revelando = g.revealUntil !== null;
  if (acabou || (revelando ? g.rodadas.length !== RODADA_MAPA_OCULTO : g.round !== RODADA_MAPA_OCULTO)) return '';
  return `<p class="du-oculto-aviso" role="status">🕵️ <b>${revelando ? 'A partir da próxima rodada' : 'A partir desta rodada'}: mapa escondido.</b> Você escolhe o mapa antes de marcar o lugar; mapa errado vale 0.</p>`;
}

/** "0:18": o relógio do placar. */
export const relogio = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Um lado do placar novo: quem é, a liga (undefined = sem emblema), a foto e se caiu a conexão. */
export interface LadoPlacar {
  nome: string;
  liga?: number | null;
  avatar?: string | null;
  pixel?: string | null;
  offline?: boolean;
}

/**
 * O placar do duelo, no estilo das transmissões (a partida e a tela de assistir usam o mesmo): cada lado
 * é um painel com foto, emblema, nick e a vida; a cor do painel É a vida (esvazia do centro para fora).
 * No meio, a rodada e o relógio (`[data-du-rel]`, atualizado por quem desenha). Embaixo, o multiplicador
 * atual e o que cada um está fazendo (`[data-du-st]`), com `meio` entre os dois (o botão de som).
 * `ultima` = rodada fechada sendo mostrada; `encerrada` = partida acabada (sem relógio nem "pensando…").
 */
export function placarDueloHtml(
  g: DueloView,
  ultima: DueloRodada | null,
  o: { me: LadoPlacar; opp: LadoPlacar; meio?: string; encerrada?: boolean },
): string {
  const st = (quem: 'me' | 'opp') => {
    if (o.encerrada) return { status: '', statusClass: '' };
    if (o[quem].offline) return { status: 'desconectado', statusClass: 'du-st-off' };
    // Com a rodada aberta, quem já palpitou; fechada, os pontos de cada um.
    if (ultima) return { status: `${formatPoints(quem === 'me' ? ultima.pontos : ultima.opp.pontos)} pts<span class="sb-so-pc"> na rodada</span>`, statusClass: ultima.alvo && ultima.alvo !== quem ? 'du-st-ok' : '' };
    const ja = quem === 'me' ? g.atual?.euPalpitei : g.atual?.oppPalpitou;
    return ja ? { status: '✓ já palpitou', statusClass: 'du-st-ok' } : { status: 'pensando…', statusClass: '' };
  };
  const lado = (quem: 'me' | 'opp') => {
    const { nome, liga, avatar } = o[quem];
    return painelPlacarHtml(quem, {
      nome: esc(nome),
      rotulo: nome,
      vida: g.vida[quem],
      max: g.vidaMax,
      golpe: ultima && ultima.alvo === quem ? ultima.dano : 0,
      retrato: `${avatarHtml(avatar, nome, 'sb-foto')}${liga !== undefined ? emblemaHtml(liga, 'sb-emb') : ''}`,
    });
  };
  // Embaixo de cada painel: o multiplicador atual de cada um e o que ele está fazendo.
  const peHtml = (quem: 'me' | 'opp') => {
    const s = st(quem);
    const mult = g.mult[quem];
    const seq = g.sequencia[quem];
    return `<span class="sb-pe sb-pe-${quem}">${multPlacarHtml(mult, `Multiplicador do dano de ${esc(o[quem].nome)} agora${seq > 1 ? ` (${seq} rodadas seguidas vencidas)` : ''}. Dano = diferença de pontos (ou de distância em px, se for maior) × multiplicador. Cresce com rodadas seguidas vencidas e nas rodadas finais.`)}
        <span class="du-vida-st ${s.statusClass}" data-du-st="${quem}">${s.status}</span></span>`;
  };
  // Quem venceu a rodada mostrada (o outro levou o dano); no fim, quem ficou com vida.
  const venceu: 'me' | 'opp' | null = o.encerrada
    ? g.vida.me > g.vida.opp ? 'me' : g.vida.opp > g.vida.me ? 'opp' : null
    : ultima?.alvo ? (ultima.alvo === 'me' ? 'opp' : 'me') : null;
  return `${lutadoresHtml([{ avatar: o.me.avatar, nick: o.me.nome, pixel: o.me.pixel }], [{ avatar: o.opp.avatar, nick: o.opp.nome, pixel: o.opp.pixel }], venceu, !!o.encerrada)}<div class="sb">
      ${lado('me')}
      ${meioPlacarHtml(o.encerrada ? 'Fim' : `Rodada ${g.round + 1}`, ultima || o.encerrada ? '' : relogio(g.roundEnd - Date.now()))}
      ${lado('opp')}
    </div>
    ${o.encerrada ? '' : `<p class="sb-sub">${peHtml('me')}${o.meio ?? '<span></span>'}${peHtml('opp')}</p>`}`;
}

/** Uma rodada fechada do 1x1, para o aviso do placar e a caixa da revelação (a partida, o replay e a tela de assistir). */
export interface RodadaFechada {
  /** Os dois lados: `nome` e `dist` já em HTML ("a 170 px", "sem palpite"…). */
  me: { nome: string; dist: string; pontos: number };
  opp: { nome: string; dist: string; pontos: number };
  /** Quem levou o dano (null = empate), quanto e com que multiplicador. */
  alvo: 'me' | 'opp' | null;
  dano: number;
  mult: number;
  /** O lado "me" é quem está olhando a tela ("Você", "sua vida")? */
  voce: boolean;
}

/**
 * O resultado da rodada logo abaixo do placar, onde o olho já está na hora do golpe: quem venceu e
 * quanto de vida saiu. A cor é a do painel de quem venceu.
 */
export function resultadoRodadaHtml(r: RodadaFechada): string {
  if (r.alvo === null) return '<p class="sb-res" role="status">🤝 <b>Empate na rodada</b> · ninguém perde vida</p>';
  const venceu = r.alvo === 'opp' ? 'me' : 'opp';
  const quem = venceu === 'me' ? (r.voce ? 'Você venceu' : `${r.me.nome} venceu`) : `${r.opp.nome} venceu`;
  const onde = r.alvo === 'opp' ? `na vida de ${r.opp.nome}` : r.voce ? 'na sua vida' : `na vida de ${r.me.nome}`;
  return `<p class="sb-res sb-res-${venceu}" role="status"><b>${quem} a rodada</b> · <span class="sb-res-dano">−${formatPoints(r.dano)}</span> ${onde}</p>`;
}

/**
 * A caixa da revelação: o lugar certo, uma linha por jogador (distância, barra de pontos e pontos, com
 * quem venceu a rodada em destaque) e a conta do dano passo a passo: base → multiplicador → vida.
 */
/**
 * A conta do dano em passos (o 1x1 e o Duo usam a mesma): base → multiplicador → vida. `ganhou` e `perdeu`
 * são os pontos de quem venceu e de quem perdeu a rodada; `onde` diz de quem saiu a vida ("da sua vida").
 */
export function contaDanoHtml(o: { ganhou: number; perdeu: number; dano: number; mult: number; onde: string; ruim: boolean }): string {
  const { base, porPontos } = baseDaConta(o.dano, o.mult, o.ganhou - o.perdeu);
  // Pontos iguais (ou diferença menor que a de distância): o dano vem de quem ficou mais perto.
  const passo = porPontos ? `${formatPoints(o.ganhou)} − ${formatPoints(o.perdeu)} = <b>${formatPoints(base)}</b>` : `<b>${formatPoints(base)}</b> px mais perto`;
  return `<p class="du-conta${o.ruim ? ' du-conta-ruim' : ''}" title="Dano = diferença de pontos (ou de distância em px, se for maior) × multiplicador">
        <span class="du-conta-passo">${passo}</span><span class="du-conta-op" aria-hidden="true">→</span>
        <span class="du-conta-passo sb-mult${o.mult > 1 ? ' sb-mult-on' : ''}">${fmtMult(o.mult)}</span>
        <span class="du-conta-fim"><span class="du-conta-op" aria-hidden="true">→ </span><b>−${formatPoints(o.dano)}</b> ${o.onde}</span></p>`;
}
export const CONTA_EMPATE_HTML = '<p class="du-conta du-conta-empate">Empate na rodada: ninguém perde vida.</p>';

export function revelaDueloHtml(lugar: string, mapa: string, r: RodadaFechada): string {
  const venceu = r.alvo === null ? null : r.alvo === 'opp' ? 'me' : 'opp';
  const linha = (q: 'me' | 'opp') => {
    const l = r[q];
    return `<li class="du-rv du-rv-${q}${venceu === q ? ' du-rv-venceu' : venceu ? ' du-rv-perdeu' : ''}">
        <span class="du-rv-nome"><span>${q === 'me' && r.voce ? 'Você' : l.nome}</span>${venceu === q ? '<small class="du-rv-tag">venceu</small>' : ''}</span>
        <span class="du-rv-dist">${l.dist}</span>
        <span class="du-rv-pts">${formatPoints(l.pontos)} <small>pts</small></span>
        <span class="du-rv-barra" aria-hidden="true"><span style="width:${Math.max(0, Math.min(100, l.pontos / 10))}%"></span></span>
      </li>`;
  };
  const conta = venceu
    ? contaDanoHtml({
        ganhou: r[venceu].pontos,
        perdeu: r[venceu === 'me' ? 'opp' : 'me'].pontos,
        dano: r.dano,
        mult: r.mult,
        onde: r.alvo === 'opp' ? `de vida de ${r.opp.nome}` : r.voce ? 'da sua vida' : `de vida de ${r.me.nome}`,
        ruim: r.alvo === 'me' && r.voce,
      })
    : CONTA_EMPATE_HTML;
  return `<div class="mp-revela du-revela">
      <p class="mp-revela-nome">${lugar} <span class="muted">· ${mapa}</span></p>
      <ul class="du-rvs">${linha('me')}${linha('opp')}</ul>
      ${conta}
    </div>`;
}

/** As duas cartas de um jogador no Duelo caótico: a vantagem e a sacanagem que ele sofre (cada uma pode faltar). */
export function cartasCaosHtml(c: CaosVisto, compacto = false): string {
  const carta = (tipo: 'buff' | 'debuff', x: { icone: string; nome: string; desc: string }) =>
    `<span class="du-carta du-carta-${tipo}" title="${esc(`${x.nome}: ${x.desc}`)}"><span aria-hidden="true">${x.icone}</span> <b>${esc(x.nome)}</b>${compacto ? '' : `<small>${esc(x.desc)}</small>`}</span>`;
  if (!c.buff && !c.debuff) return '<span class="du-carta du-carta-nada">nada</span>';
  return `${c.buff ? carta('buff', CAOS_BUFFS[c.buff]) : ''}${c.debuff ? carta('debuff', CAOS_DEBUFFS[c.debuff]) : ''}`;
}

/**
 * Duelo caótico: o sorteio da rodada, logo abaixo do placar. Com a rodada aberta, as cartas vêm com a
 * explicação; na revelação (`compacto`), só os nomes, para lembrar de onde veio o multiplicador.
 */
export function sorteioCaosHtml(c: CaosDaRodada | null | undefined, nomes: { me: string; opp: string }, compacto = false, loja = false): string {
  // Com loja, uma rodada em que ninguém comprou nada não tem o que mostrar.
  if (!c || (loja && !c.me.buff && !c.me.debuff && !c.opp.buff && !c.opp.debuff)) return '';
  const lado = (q: 'me' | 'opp') => `<div class="du-sorteio-lado du-sorteio-${q}"><span class="du-sorteio-quem">${esc(nomes[q])}</span>${cartasCaosHtml(c[q], compacto)}</div>`;
  return `<div class="du-sorteio${compacto ? ' du-sorteio-compacto' : ''}" role="status"><span class="du-sorteio-tit">${loja ? '🛒 Compras da rodada' : '🌀 Sorteio da rodada'}</span>${lado('me')}${lado('opp')}</div>`;
}

/**
 * A loja do Duelo caótico, entre as rodadas: os créditos, uma vantagem para você e uma sacanagem para o outro
 * (clicar de novo desfaz). O que não cabe no saldo fica desligado; trocar devolve o preço da compra anterior.
 */
export function lojaHtml(g: { loja?: LojaView }, oppNome: string, duo = false): string {
  const l = g.loja;
  if (!l) return '';
  const compra: CompraLoja = l.compra ?? { buff: null, debuff: null };
  // O saldo de verdade é o que sobra mais o que já foi gasto nesta loja (trocar devolve).
  const total = l.creditos.me + precoCompra(compra);
  const botao = (lado: 'buff' | 'debuff', id: string, x: { icone: string; nome: string; desc: string }, preco: number) => {
    const meu = (lado === 'buff' ? compra.buff : compra.debuff) === id;
    const outro = lado === 'buff' ? (compra.debuff ? PRECO_DEBUFF[compra.debuff] : 0) : compra.buff ? PRECO_BUFF[compra.buff] : 0;
    const semRadar = id === 'radar' && !!l.semRadar;
    const cabe = !semRadar && (meu || preco + outro <= total);
    return `<button type="button" class="du-loja-item du-carta-${lado}${meu ? ' du-loja-meu' : ''}" data-du-${lado}="${id}" aria-pressed="${meu}"${cabe ? '' : ' disabled'} title="${esc(x.desc)}">
        <span aria-hidden="true">${x.icone}</span> <b>${esc(x.nome)}</b><span class="du-loja-preco">${preco}</span><small>${esc(semRadar ? 'não vale na rodada de mapa escondido' : x.desc)}</small></button>`;
  };
  const ganho = l.ganho ? ` <small class="du-loja-ganho">+${l.ganho.me} nesta rodada</small>` : '';
  const escolha = [compra.buff && CAOS_BUFFS[compra.buff], compra.debuff && CAOS_DEBUFFS[compra.debuff]].filter((x) => !!x);
  const resumo = escolha.length ? `Comprado: ${escolha.map((x) => `${x.icone} ${esc(x.nome)}`).join(' + ')}` : 'Nada comprado ainda';
  return `<div class="du-loja-caixa">
      <header class="du-loja-cab"><b>🛒 Fase de compra</b><span class="du-loja-rel" data-du-loja-rel aria-label="segundos restantes"></span></header>
      <div class="du-loja-tempo" aria-hidden="true"><i data-du-loja-bar></i></div>
      <div class="du-loja-topo"><span class="du-loja-cred">💰 <b>${l.creditos.me}</b> créditos${ganho}</span>
        <span class="du-loja-opp">${esc(oppNome)}: 💰 ${l.creditos.opp}</span></div>
      <p class="du-loja-sub">Para você <small>(uma)</small></p>
      <div class="du-loja-grade">${(Object.keys(PRECO_BUFF) as CaosBuff[]).map((id) => botao('buff', id, CAOS_BUFFS[id], PRECO_BUFF[id])).join('')}</div>
      <p class="du-loja-sub">Na tela de ${esc(oppNome)} <small>(uma)</small></p>
      <div class="du-loja-grade">${(Object.keys(PRECO_DEBUFF) as CaosDebuff[]).map((id) => botao('debuff', id, CAOS_DEBUFFS[id], PRECO_DEBUFF[id])).join('')}</div>
      <p class="feedback" role="status" aria-live="polite" data-fb></p>
      <footer class="du-loja-pe"><span class="du-loja-resumo">${resumo}</span>
        <span class="du-loja-botoes"><button type="button" class="btn btn-ghost du-loja-ver" data-du-loja-min>Ver a rodada</button>
        <button type="button" class="btn primary du-loja-pronto" data-du-loja-pronto${l.pronto?.me ? ' disabled' : ''}>${l.pronto?.me ? '✓ Pronto' : 'Pronto'}</button></span></footer>
      <p class="du-loja-espera" role="status">${l.pronto?.me ? (l.pronto.opp ? 'Todos prontos: começando…' : `Esperando ${duo ? 'os outros' : esc(oppNome)}… (mexer na compra desfaz o seu pronto)`) : l.pronto?.opp ? (duo ? 'Os outros já estão prontos.' : `${esc(oppNome)} já está pronto.`) : duo ? 'Todos prontos, a rodada abre na hora.' : 'Os dois prontos, a rodada abre na hora.'}</p>
      <p class="fine du-loja-nota">Vale só para a próxima rodada. Ninguém vê a compra do outro até ela abrir; dá para trocar até o tempo acabar.</p>
    </div>
    <button type="button" class="du-loja-pill" data-du-loja-abrir>🛒 Loja · <span data-du-loja-rel></span>s</button>`;
}
/** Muda quando a loja precisa ser redesenhada. */
const lojaChave = (g: { round: number; loja?: LojaView }) => (g.loja ? `${g.round}|${g.loja.creditos.me}|${g.loja.creditos.opp}|${g.loja.compra?.buff}|${g.loja.compra?.debuff}|${g.loja.pronto?.me}|${g.loja.pronto?.opp}` : '');

const distTexto = (r: Pick<DueloRodada, 'dist' | 'mapaErrado' | 'palpite'>) =>
  r.mapaErrado ? `mapa errado (${esc(mapaDe(r.mapaErrado).nome)})` : r.dist === null ? 'sem palpite' : `a ${r.dist} px`;

/** O que a loja precisa de uma partida (o Duelo e o Duo mostram a mesma loja). */
type VistaDaLoja = { round: number; revealUntil: number | null; loja?: LojaView };
export const lojaSecaoHtml = () => '<section class="du-loja" role="dialog" aria-label="Fase de compra" data-du-loja hidden></section>';
/**
 * A fase de compra na tela: o modal abre sozinho nos últimos FASE_COMPRA_MS da revelação, é redesenhado quando
 * a compra muda (sem trocar a tela), conta o tempo e manda as jogadas `compra` e `pronto`. `atualizar` roda a
 * cada quadro, com a view mais nova; `wire`, depois de cada redesenho da tela; `novaRodada`, quando a rodada muda.
 */
export function criarLojaUi(o: { root: () => HTMLElement; move: (m: Record<string, unknown>) => unknown; oppNome: () => string; duo?: boolean }) {
  let atual: VistaDaLoja | null = null;
  /** Quem fechou a loja para olhar a rodada fica só com o botão do contador (volta ao normal na loja seguinte). */
  let min = false;
  let naFrente = false;
  function atualizar(g: VistaDaLoja, now?: number) {
    const el = o.root().querySelector<HTMLElement>('[data-du-loja]');
    if (!el || !g.loja) return void (naFrente = false);
    atual = g;
    const chave = lojaChave(g);
    if (el.dataset.chave !== chave) {
      el.dataset.chave = chave;
      el.innerHTML = lojaHtml(g, o.oppNome(), o.duo);
    }
    if (now === undefined || g.revealUntil === null) return;
    // Primeiro o resultado da rodada; a loja abre sozinha quando faltar FASE_COMPRA_MS e fecha nos últimos
    // CONTAGEM_LOJA_MS, que são da contagem 3, 2, 1 antes da rodada.
    const left = g.revealUntil - now;
    const naLoja = left - CONTAGEM_LOJA_MS;
    const aberta = naLoja > 0 && left <= FASE_COMPRA_MS && !!g.loja.compra;
    el.hidden = !aberta;
    el.classList.toggle('du-loja-min', min);
    el.classList.toggle('du-loja-fim', naLoja <= 3000);
    naFrente = aberta && !min;
    const seg = String(Math.max(0, Math.ceil(naLoja / 1000)));
    for (const r of el.querySelectorAll<HTMLElement>('[data-du-loja-rel]')) if (r.textContent !== seg) r.textContent = seg;
    const bar = el.querySelector<HTMLElement>('[data-du-loja-bar]');
    if (bar) bar.style.width = `${Math.max(0, Math.min(100, (naLoja / (FASE_COMPRA_MS - CONTAGEM_LOJA_MS)) * 100))}%`;
  }
  function wire(g: VistaDaLoja) {
    const lojaEl = o.root().querySelector<HTMLElement>('[data-du-loja]');
    if (!lojaEl) return;
    atualizar(g);
    lojaEl.addEventListener('click', (e) => {
      const alvo = e.target as HTMLElement;
      // Fora da caixa ou "Ver a rodada": minimiza; o botão do contador reabre.
      if (alvo === lojaEl || alvo.closest('[data-du-loja-min]')) return void (min = true);
      if (alvo.closest('[data-du-loja-abrir]')) return void (min = false);
      const v = atual;
      if (alvo.closest('[data-du-loja-pronto]')) {
        if (v?.loja && !v.loja.pronto?.me) o.move({ t: 'pronto', round: v.round + 1 });
        // Pronto: a loja sai da frente (fica o botão do contador, que reabre se quiser trocar a compra).
        min = true;
        return;
      }
      const b = alvo.closest<HTMLButtonElement>('[data-du-buff], [data-du-debuff]');
      if (!b || b.disabled || !v?.loja) return;
      const tem: CompraLoja = v.loja.compra ?? { buff: null, debuff: null };
      const compra: CompraLoja = b.dataset.duBuff
        ? { ...tem, buff: tem.buff === b.dataset.duBuff ? null : (b.dataset.duBuff as CaosBuff) }
        : { ...tem, debuff: tem.debuff === b.dataset.duDebuff ? null : (b.dataset.duDebuff as CaosDebuff) };
      tocar('palpite');
      o.move({ t: 'compra', round: v.round + 1, compra });
    });
  }
  return { atualizar, wire, novaRodada: () => void (min = false), naFrente: () => naFrente };
}

/** O Radar comprado: o círculo no minimapa (depois de montá-lo), com o lugar certo dentro. */
export function radarNoMinimapa(el: Element | null, regiao: [number, number, number] | undefined) {
  if (!el || !regiao) return;
  const [x, y, raio] = regiao;
  el.querySelector('[data-zoom]')?.insertAdjacentHTML('beforeend', `<i class="du-radar" style="left:${x * 100}%;top:${y * 100}%;width:${raio * 200}%" title="Radar: o lugar certo está dentro deste círculo" aria-hidden="true"></i>`);
}
/** Os atributos do bloco da foto de quem sofre uma sacanagem (o efeito é só CSS; `--caos-t` acerta as animações ao reabrir a tela). */
export const caosAttrHtml = (sacanagem: CaosDebuff | null | undefined, roundStart: number) =>
  sacanagem ? ` class="du-caos du-caos-${sacanagem}" data-du-caos="${sacanagem}" style="--caos-t:${-Math.max(0, Date.now() - roundStart)}ms"` : '';

/**
 * Paranoia: o círculo visível segue o mouse ou o dedo. Ouve na janela (e não na foto, que é redesenhada no meio
 * da rodada e perderia a posição) e segura o "arrastar imagem" do navegador, que cancelava o movimento e deixava
 * o círculo travado. `aplicar()` devolve o círculo ao lugar depois de um redesenho; `zerar()` a cada rodada nova.
 */
export function criarParanoia(root: () => HTMLElement) {
  let pos: { x: number; y: number } | null = null;
  const alvo = () => root().querySelector<HTMLElement>('[data-du-caos="paranoia"]');
  const aplicar = () => {
    const el = alvo();
    if (!el || !pos) return;
    el.style.setProperty('--px', `${pos.x}%`);
    el.style.setProperty('--py', `${pos.y}%`);
  };
  const mover = (cx: number, cy: number) => {
    const q = alvo()?.querySelector('.mp-foto')?.getBoundingClientRect();
    if (!q?.width || !q.height) return;
    const lim = (n: number) => Math.max(-30, Math.min(130, n));
    pos = { x: lim(((cx - q.left) / q.width) * 100), y: lim(((cy - q.top) / q.height) * 100) };
    aplicar();
  };
  const noPonteiro = (e: PointerEvent) => mover(e.clientX, e.clientY);
  const noToque = (e: TouchEvent) => {
    const t = e.touches[0];
    if (t) mover(t.clientX, t.clientY);
  };
  const semArrastar = (e: Event) => {
    if (e.target instanceof Element && e.target.closest('[data-du-caos="paranoia"]')) e.preventDefault();
  };
  const passivo = { passive: true } as const;
  window.addEventListener('pointermove', noPonteiro, passivo);
  window.addEventListener('pointerdown', noPonteiro, passivo);
  window.addEventListener('touchstart', noToque, passivo);
  window.addEventListener('touchmove', noToque, passivo);
  window.addEventListener('dragstart', semArrastar, true);
  return {
    aplicar,
    zerar: () => void (pos = null),
    destroy: () => {
      window.removeEventListener('pointermove', noPonteiro);
      window.removeEventListener('pointerdown', noPonteiro);
      window.removeEventListener('touchstart', noToque);
      window.removeEventListener('touchmove', noToque);
      window.removeEventListener('dragstart', semArrastar, true);
    },
  };
}

export function criarDuelo(h: DueloHost) {
  const paranoia = criarParanoia(() => h.root);
  const loja = criarLojaUi({ root: () => h.root, move: (m) => h.move(m), oppNome: () => h.oppName() });
  let rodada = -1;
  let palpite: Ponto | null = null;
  let mapaEscolhido = '';
  let enviando = false;
  let mm: Minimapa | null = null;
  let lastSync = 0;
  /** Vida de cada um antes do golpe da rodada (a barra desce a partir daqui). */
  let vidaAntes: { me: number; opp: number } | null = null;
  /** Rodada cujo golpe já foi animado. */
  let fxRodada = -1;
  /** Rodada em que o alarme de "o oponente já palpitou" tocou. */
  let pressaRodada = -1;
  let fx: HTMLElement | null = null;
  let timers: number[] = [];
  let raf = 0;
  const semAnimacao = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const depois = (ms: number, f: () => void) => timers.push(window.setTimeout(f, ms));
  function pararFx() {
    timers.forEach((t) => window.clearTimeout(t));
    timers = [];
    cancelAnimationFrame(raf);
    fx?.remove();
    fx = null;
  }

  /** Contagem grande por cima do jogo ("3", "2", "1", "GO!"). */
  const cdGrande = criarContagem(() => h.root);
  const contagem = (txt: string) => cdGrande.mostrar(txt);

  /**
   * O golpe da rodada: os pontos dos dois aparecem grandes no meio da tela, viram o dano, o dano voa
   * até a vida de quem perdeu, o placar treme e a barra desce com o número contando.
   */
  function animarGolpe(g: DueloView, r: DueloRodada) {
    pararFx();
    if (semAnimacao()) return;
    const alvoEl = r.alvo ? h.root.querySelector<HTMLElement>(`.sb-lado.${r.alvo === 'me' ? 'du-me' : 'du-opp'}`) : null;
    const final = r.alvo ? g.vida[r.alvo] : 0;
    const inicial = r.alvo ? Math.min(g.vidaMax, vidaAntes ? vidaAntes[r.alvo] : final + r.dano) : 0;
    const barra = alvoEl?.querySelector<HTMLElement>('.du-vida-barra span') ?? null;
    const num = alvoEl?.querySelector<HTMLElement>('.du-vida-num > span') ?? null;
    if (alvoEl && barra && num && inicial > final) {
      // Segura a vida no valor de antes até o golpe chegar.
      alvoEl.classList.remove('du-golpe');
      alvoEl.classList.add('du-fx-espera');
      barra.style.transition = 'none';
      barra.style.width = `${pct(inicial, g.vidaMax)}%`;
      num.textContent = formatPoints(inicial);
    }
    fx = document.createElement('div');
    fx.className = 'du-fx';
    fx.setAttribute('aria-hidden', 'true');
    fx.innerHTML = `<b class="du-fx-n" data-fx="me">${formatPoints(r.pontos)}</b><span class="du-fx-x">×</span><b class="du-fx-n" data-fx="opp">${formatPoints(r.opp.pontos)}</b>`;
    const q = h.root.getBoundingClientRect();
    fx.style.left = `${q.left + q.width / 2}px`;
    document.body.append(fx);
    const caixa = fx;
    // Dano antes do multiplicador (o que aparece primeiro) e o tempo a mais que a multiplicação leva na tela.
    const comMult = r.mult > 1 && r.dano > 0;
    const base = comMult ? Math.round(r.dano / r.mult) : r.dano;
    const extra = comMult ? 600 : 0;
    depois(1100, () => {
      if (!r.alvo) {
        caixa.innerHTML = '<b class="du-fx-n du-fx-empate">Empate</b>';
        return;
      }
      // Fica só o dano. Com multiplicador: primeiro o dano base, depois o multiplicador chega e o número sobe.
      caixa.innerHTML = `<b class="du-fx-n du-fx-dano">−<span data-fx-v>${formatPoints(base)}</span></b>`;
    });
    if (r.alvo && comMult) {
      depois(1500, () => {
        // Ao lado do número (fora dele: o degradê do número pintaria o multiplicador junto).
        caixa.insertAdjacentHTML('beforeend', `<small class="du-fx-mult">${fmtMult(r.mult)}</small>`);
        tocar('conta');
      });
      depois(1900, () => {
        const v = caixa.querySelector<HTMLElement>('[data-fx-v]');
        const n = caixa.querySelector<HTMLElement>('.du-fx-dano');
        if (!v || !n) return;
        n.classList.add('du-fx-sobe');
        const t0 = performance.now();
        const sobe = (t: number) => {
          const k = Math.min(1, (t - t0) / 400);
          v.textContent = formatPoints(Math.round(base + (r.dano - base) * k));
          if (k < 1 && v.isConnected) raf = requestAnimationFrame(sobe);
        };
        raf = requestAnimationFrame(sobe);
      });
    }
    depois(1900 + extra, () => {
      const n = caixa.querySelector<HTMLElement>('.du-fx-n');
      const destino = alvoEl?.isConnected ? alvoEl.querySelector<HTMLElement>('.du-vida-num') : null;
      if (!n) return;
      if (!destino) return void n.classList.add('du-fx-some');
      const a = n.getBoundingClientRect();
      const b = destino.getBoundingClientRect();
      caixa.querySelector('.du-fx-mult')?.remove();
      // A animação de entrada segura o `transform`: solta antes do voo.
      n.style.animation = 'none';
      void n.offsetWidth;
      n.style.transition = 'transform 0.42s cubic-bezier(0.5, 0, 0.9, 0.4), opacity 0.42s ease-in';
      n.style.transform = `translate(${b.left + b.width / 2 - (a.left + a.width / 2)}px, ${b.top + b.height / 2 - (a.top + a.height / 2)}px) scale(0.25)`;
      n.style.opacity = '0.4';
    });
    depois(2320 + extra, () => {
      caixa.remove();
      if (fx === caixa) fx = null;
      if (!alvoEl?.isConnected || !barra || !num || inicial <= final) return;
      alvoEl.classList.remove('du-fx-espera');
      alvoEl.classList.add('du-golpe', 'du-fx-hit');
      // O baque do golpe; se a vida acabou, o som do fim da partida logo depois.
      tocar('golpe');
      if (final <= 0) depois(700, () => tocar(r.alvo === 'me' ? 'derrota' : 'vitoria'));
      barra.style.transition = 'width 0.9s cubic-bezier(0.2, 0.8, 0.2, 1), background-color 0.3s';
      barra.style.width = `${pct(final, g.vidaMax)}%`;
      const t0 = performance.now();
      const passo = (t: number) => {
        const k = Math.min(1, (t - t0) / 900);
        num.textContent = formatPoints(Math.round(inicial + (final - inicial) * (1 - (1 - k) ** 3)));
        if (k < 1 && num.isConnected) raf = requestAnimationFrame(passo);
      };
      raf = requestAnimationFrame(passo);
    });
  }

  const novaRodada = (g: DueloView) => {
    if (rodada === g.round) return;
    // Rodada nova na tela (não ao reabrir a página no meio de uma): "GO!".
    if (g.atual && g.revealUntil === null && (rodada !== -1 || g.round === 0)) contagem('GO!');
    rodada = g.round;
    loja.novaRodada();
    paranoia.zerar();
    palpite = null;
    mapaEscolhido = '';
    enviando = false;
  };

  /** Muda quando a área principal precisa ser redesenhada. */
  function key(g: DueloView): string {
    return `${g.round}|${g.revealUntil !== null}|${g.atual?.euPalpitei ? 1 : 0}|${mapaEscolhido}`;
  }

  const placar = (g: DueloView, ultima: DueloRodada | null) =>
    placarDueloHtml(g, ultima, {
      me: { nome: h.meName(), liga: h.ligaDe?.('me'), avatar: h.avatarDe?.('me'), pixel: h.pixelDe?.('me') },
      opp: { nome: h.oppName(), liga: h.ligaDe?.('opp'), avatar: h.avatarDe?.('opp'), pixel: h.pixelDe?.('opp'), offline: h.oppOnline?.() === false },
      meio: `<button type="button" class="du-som" data-du-som title="Som da partida: clique para trocar entre som e música, só efeitos e mudo">${ROTULO_SOM[modoSom()]}</button>`,
    });

  function html(g: DueloView): string {
    novaRodada(g);
    if (g.revealUntil === null && g.atual) vidaAntes = { ...g.vida };
    if (g.revealUntil !== null || !g.atual) {
      const r = g.rodadas[g.rodadas.length - 1];
      if (!r) return '<p class="muted">Carregando a rodada…</p>';
      const mapa = mapaDe(r.mapa);
      const fim = g.vida.me <= 0 || g.vida.opp <= 0;
      const fechada: RodadaFechada = {
        me: { nome: esc(h.meName()), dist: distTexto(r), pontos: r.pontos },
        opp: { nome: esc(h.oppName()), dist: distTexto(r.opp), pontos: r.opp.pontos },
        alvo: r.alvo,
        dano: r.dano,
        mult: r.mult,
        voce: true,
      };
      // Loja: entre as rodadas (não depois do golpe final), por cima da tela nos últimos segundos da revelação.
      const loja = g.loja && !fim ? '<section class="du-loja" role="dialog" aria-label="Fase de compra" data-du-loja hidden></section>' : '';
      return `<div class="mapas live-mapas duelo">${placar(g, r)}${resultadoRodadaHtml(fechada)}${loja}${sorteioCaosHtml(r.caos, { me: 'Você', opp: h.oppName() }, true, !!g.loja)}${avisoOcultoHtml(g, fim)}
        <div class="mp-jogo"><div class="mp-pista">${pistaHtml(r.foto ? { mapa: r.mapa, foto: r.foto, det: r.det, autor: r.autor } : { mapa: r.mapa, nome: r.nome, nomePt: r.nomePt })}<div class="du-revela-sob">${revelaDueloHtml(esc(nomeExibido(r)), esc(mapa.nome), fechada)}</div></div>
          <div class="mp-lado"><p class="mp-mapa">Mapa: <b>${esc(mapa.nome)}</b></p>${minimapaHtml(mapa, urlAsset(mapa.minimapa))}
            ${
              fim
                ? `<p class="du-fim ${g.vida.opp <= 0 ? 'du-fim-vitoria' : 'du-fim-derrota'}" role="status">${
                    g.vida.opp <= 0 ? `💥 <b>Golpe final!</b> Você zerou a vida de ${esc(h.oppName())}.` : `💀 <b>Golpe final.</b> ${esc(h.oppName())} zerou a sua vida.`
                  }</p><button type="button" class="btn primary" data-du-resultado>Ver resultado →</button>`
                : '<p class="live-pulse">Próxima rodada em <b data-du-next></b>…</p>'
            }</div></div></div>`;
    }
    const a = g.atual;
    const regras = { ...REGRAS_DUELO, nome: 'Detalhe', zoom: a.zoom };
    const idMapa = a.oculto ? mapaEscolhido : a.mapa;
    const mapa = idMapa ? mapaDe(idMapa) : null;
    const lado = a.euPalpitei
      ? `<p class="mp-mapa">${mapa ? `Mapa: <b>${esc(mapa.nome)}</b>` : 'Mapa escondido'}</p>${mapa ? minimapaHtml(mapa, urlAsset(mapa.minimapa)) : ''}
          <div class="mp-acoes"><button class="btn big mp-confirmar" disabled>Palpite enviado ✓</button></div>`
      : !mapa
        ? `<p class="mp-mapa">Mapa: <b>???</b></p>
          <div class="mp-escolha-mapa" role="group" aria-label="Qual é o mapa?">
            <p class="mp-escolha-tit">Mapa escondido: qual é o mapa? <small>(mapa errado vale 0)</small></p>
            <div class="mp-mapas-grade">${MAPAS.map((m) => `<button type="button" class="btn mp-mapa-btn" data-du-mapa="${esc(m.id)}">${esc(m.nome)}</button>`).join('')}</div>
          </div>`
        : `<p class="mp-mapa">${a.oculto ? 'Seu palpite: ' : 'Mapa: '}<b>${esc(mapa.nome)}</b>${
            a.oculto ? ' <button type="button" class="btn small ghost mp-trocar" data-du-trocar>Trocar mapa</button>' : ''
          }</p>${minimapaHtml(mapa, urlAsset(mapa.minimapa))}
          <div class="mp-acoes"><button class="btn primary big mp-confirmar" data-act="du-pin" disabled>Clique no minimapa</button></div>${
            g.rascunhos ? `<p class="fine mp-vale-marcado">Não precisa confirmar: se o tempo acabar, vale o ponto marcado. Confirmar trava o palpite e deixa só ${APRESSA_MS / 1000} s para o outro.</p>` : ''
          }`;
    // Duelo caótico: a sacanagem é uma classe em volta da foto. As animações (flash, piscada) contam do começo
    // da rodada, não do último redesenho: o atraso negativo retoma de onde estavam.
    const sacanagem = g.caos?.me.debuff ?? null;
    const caosAttr = caosAttrHtml(sacanagem, g.roundStart);
    return `<div class="mapas live-mapas duelo">${placar(g, null)}${sorteioCaosHtml(g.caos, { me: 'Você', opp: h.oppName() }, false, !!g.loja)}${avisoOcultoHtml(g)}
      <div class="mp-jogo"><div class="mp-pista"><div${caosAttr}>${pistaHtml(a, regras, g.sal)}</div>
          <div class="mp-tempo"><span class="mp-tempo-barra"><span data-du-bar></span></span></div>
          <p class="du-aviso" role="status" aria-live="polite" data-du-aviso></p></div>
        <div class="mp-lado">${lado}<p class="feedback" role="status" aria-live="polite" data-fb></p></div></div></div>`;
  }

  function wire(g: DueloView) {
    loja.wire(g);
    h.root.querySelector<HTMLButtonElement>('[data-du-som]')?.addEventListener('click', (e) => {
      const b = e.currentTarget as HTMLButtonElement;
      b.textContent = ROTULO_SOM[alternarSom()];
    });
    mm?.destroy();
    mm = null;
    const el = h.root.querySelector<HTMLElement>('[data-minimapa]');
    if (g.revealUntil !== null || !g.atual) {
      const r = g.rodadas[g.rodadas.length - 1];
      if (!el || !r) return;
      pistaInteira(h.root);
      mm = montarMinimapa(el);
      const marcas: Marca[] = [];
      // Palpite em outro mapa (mapa escondido) não tem lugar neste minimapa.
      const meu = r.mapaErrado ? null : toPonto(r.palpite);
      const dele = r.opp.mapaErrado ? null : toPonto(r.opp.palpite);
      if (dele) marcas.push({ p: dele, tipo: 'outro', rotulo: h.oppName() });
      if (meu) marcas.push({ p: meu, tipo: 'palpite', rotulo: 'Você' });
      mm.revelar(r, marcas);
      if (fxRodada !== g.rodadas.length) {
        fxRodada = g.rodadas.length;
        animarGolpe(g, r);
      }
      return;
    }
    const a = g.atual;
    h.root.querySelectorAll<HTMLButtonElement>('[data-du-mapa]').forEach((b) =>
      b.addEventListener('click', () => {
        mapaEscolhido = b.dataset.duMapa!;
        palpite = null;
        h.redraw();
      }),
    );
    h.root.querySelector('[data-du-trocar]')?.addEventListener('click', () => {
      mapaEscolhido = '';
      palpite = null;
      h.redraw();
    });
    if (!el) return;
    const btn = h.root.querySelector<HTMLButtonElement>('[data-act="du-pin"]');
    const enviar = () => {
      if (!palpite || enviando || a.euPalpitei) return;
      enviando = true;
      tocar('palpite');
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Enviando…';
      }
      const p = a.oculto ? [palpite.x, palpite.y, mapaEscolhido] : [palpite.x, palpite.y];
      if (!h.move({ t: 'pin', round: g.round, p })) enviando = false;
    };
    // O ponto marcado vai para o servidor mesmo sem confirmar: se o tempo acabar, é ele que vale.
    const rascunho = rascunhoAdiado(() => {
      if (!g.rascunhos || !palpite || enviando || a.euPalpitei || (a.oculto && !mapaEscolhido)) return;
      h.move({ t: 'pin', round: g.round, rascunho: true, p: a.oculto ? [palpite.x, palpite.y, mapaEscolhido] : [palpite.x, palpite.y] });
    });
    mm = montarMinimapa(el, {
      onPalpite: a.euPalpitei
        ? undefined
        : (p) => {
            palpite = p;
            rascunho();
            if (btn && !enviando) {
              btn.disabled = false;
              btn.textContent = 'Confirmar palpite';
            }
          },
      onConfirmar: enviar,
    });
    btn?.addEventListener('click', enviar);
    if (palpite) {
      mm.setPalpite(palpite);
      if (btn && !enviando && !a.euPalpitei) {
        btn.disabled = false;
        btn.textContent = 'Confirmar palpite';
      }
    }
    if (a.euPalpitei) mm.travar(true);
    // Radar (Duelo caótico): o círculo fica dentro da camada do zoom, para acompanhar o mapa.
    radarNoMinimapa(el, a.regiao);
    // Paranoia: o círculo volta para onde estava (a tela foi redesenhada).
    paranoia.aplicar();
    const f = h.root.querySelector<HTMLImageElement>('[data-foto]');
    if (f && !f.complete) f.decoding = 'sync';
  }

  /** Relógio e avisos, pelo relógio do servidor (não redesenha a tela). */
  function tick(g: DueloView, now: number) {
    loja.atualizar(g, now);
    const next = h.root.querySelector<HTMLElement>('[data-du-next]');
    const rel = h.root.querySelector<HTMLElement>('[data-du-rel]');
    if (next && g.revealUntil !== null) {
      const left = g.revealUntil - now;
      // No placar, o relógio (apagado) conta para a próxima rodada.
      if (rel) rel.textContent = relogio(left);
      rel?.closest('.sb-meio')?.classList.add('sb-meio-espera');
      next.textContent = `${Math.max(0, Math.ceil(left / 1000))}s`;
      // Últimos 3 s antes da próxima rodada: 3, 2, 1 por cima da tela (não quando a partida acabou).
      const n = Math.ceil(left / 1000);
      // (a loja fecha antes desses 3 s; minimizada, ela não tampa a contagem.)
      if (n >= 1 && n <= 3 && g.vida.me > 0 && g.vida.opp > 0 && !loja.naFrente()) contagem(String(n));
      if (left <= -1500) pedirEstado();
    }
    const bar = h.root.querySelector<HTMLElement>('[data-du-bar]');
    // Música de tensão só enquanto a rodada está valendo; acelera quando o relógio aperta.
    if (!bar || !rel || !g.atual || g.revealUntil !== null) return void musica(false);
    const left = Math.max(0, g.roundEnd - now);
    musica(left > 0, left < APRESSA_MS);
    if (g.atual.oppPalpitou && !g.atual.euPalpitei && pressaRodada !== g.round) {
      pressaRodada = g.round;
      tocar('pressa');
    }
    bar.style.width = `${Math.min(100, (left / RODADA_DUELO_MS) * 100)}%`;
    rel.textContent = relogio(left);
    // O placar não é redesenhado a cada palpite: o "já palpitou" de cada lado é atualizado aqui.
    for (const [quem, ja] of [['me', g.atual.euPalpitei], ['opp', g.atual.oppPalpitou]] as const) {
      const el = h.root.querySelector<HTMLElement>(`[data-du-st="${quem}"]`);
      if (!el) continue;
      if (quem === 'opp' && h.oppOnline?.() === false) {
        if (el.textContent !== 'desconectado') el.textContent = 'desconectado';
        el.classList.remove('du-st-ok');
        el.classList.add('du-st-off');
        continue;
      }
      el.classList.remove('du-st-off');
      const txt = ja ? '✓ já palpitou' : 'pensando…';
      if (el.textContent !== txt) el.textContent = txt;
      el.classList.toggle('du-st-ok', ja);
    }
    const pressa = g.atual.oppPalpitou !== g.atual.euPalpitei;
    bar.closest('.mp-tempo')?.classList.toggle('mp-tempo-fim', left < APRESSA_MS || pressa);
    rel.closest('.sb-meio')?.classList.toggle('sb-meio-fim', left < APRESSA_MS || pressa);
    const aviso = h.root.querySelector<HTMLElement>('[data-du-aviso]');
    if (aviso) {
      const txt = g.atual.euPalpitei
        ? g.atual.oppPalpitou
          ? ''
          : `Você palpitou primeiro: ${h.oppName()} tem só ${Math.ceil(left / 1000)} s.`
        : g.atual.oppPalpitou
          ? `⚡ ${h.oppName()} já palpitou! Você tem ${Math.ceil(left / 1000)} s.`
          : `Quem palpitar primeiro deixa só ${APRESSA_MS / 1000} s para o outro.`;
      if (aviso.textContent !== txt) aviso.textContent = txt;
      aviso.classList.toggle('du-aviso-pressa', g.atual.oppPalpitou && !g.atual.euPalpitei);
    }
    // O servidor fecha a rodada no alarme; se ele atrasar, pede o estado.
    if (now >= g.roundEnd + 2500) pedirEstado();
  }

  function pedirEstado() {
    if (Date.now() - lastSync < 1500) return;
    lastSync = Date.now();
    h.sync();
  }

  /** O servidor recusou a jogada: mostra o motivo e libera o botão. */
  function onError(msg: string) {
    const fb = h.root.querySelector<HTMLElement>('[data-fb]');
    if (fb) fb.innerHTML = msg;
    enviando = false;
    const b = h.root.querySelector<HTMLButtonElement>('[data-act="du-pin"]');
    if (b) {
      b.disabled = !palpite;
      b.textContent = palpite ? 'Confirmar palpite' : 'Clique no minimapa';
    }
  }

  /** Lista rodada a rodada, para a tela de resultado. */
  function resumoHtml(g: DueloView): string {
    if (!g.rodadas.length) return '';
    const linha = (lado: 'me' | 'opp', x: Pick<DueloRodada, 'dist' | 'mapaErrado' | 'palpite' | 'pontos'>, won: boolean) => {
      const nome = lado === 'me' ? h.meName() : h.oppName();
      return `<div class="duel-line${won ? ' won' : ''}"><span class="duel-who">${avatarHtml(h.avatarDe?.(lado) ?? null, nome, 'duel-foto')}<span>${esc(nome)}</span></span>
        <span class="duel-ans">${x.palpite ? distTexto(x) : '<span class="muted">sem palpite</span>'}</span>
        <span class="res-pts">${formatPoints(x.pontos)}</span></div>`;
    };
    const rows = g.rodadas
      .map((r, i) => {
        const dano =
          r.alvo === null ? 'empate' : `${r.alvo === 'opp' ? esc(h.meName()) : esc(h.oppName())} tirou ${formatPoints(r.dano)} (${fmtMult(r.mult)})`;
        const caos = r.caos ? `<div class="du-res-caos">${(['me', 'opp'] as const).map((q) => `<span>${esc(q === 'me' ? h.meName() : h.oppName())}: ${cartasCaosHtml(r.caos![q], true)}</span>`).join('')}</div>` : '';
        const reportar = r.foto && r.det ? botaoReporteHtml({ foto: r.foto, mapa: r.mapa, det: r.det, certo: [r.x, r.y] }) : '';
        return `<li class="res-row"><div class="res-top"><span class="res-n">${i + 1}</span>
          <span class="res-q">${esc(nomeExibido(r))} <span class="muted">· ${esc(mapaDe(r.mapa).nome)}${r.oculto ? ' · mapa escondido' : r.zoom > 1 ? ' · detalhe' : r.foto ? '' : ' · nome do lugar'}</span></span>${reportar}</div>
          ${linha('me', r, r.pontos > r.opp.pontos)}
          ${linha('opp', r.opp, r.opp.pontos > r.pontos)}
          <p class="fine du-res-dano">${dano}</p>${caos}</li>`;
      })
      .join('');
    const comDetalhe = g.rodadas.some((r) => r.foto && r.det);
    return `<h2>Rodada a rodada</h2>${comDetalhe ? chamadaReporteHtml() : ''}<ol class="res-list">${rows}</ol>`;
  }

  return {
    key,
    html,
    wire,
    tick,
    onError,
    resumoHtml,
    destroy: () => {
      mm?.destroy();
      pararFx();
      pararMusica();
      cdGrande.destroy();
      paranoia.destroy();
    },
  };
}
