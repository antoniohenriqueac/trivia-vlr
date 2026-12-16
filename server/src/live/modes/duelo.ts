import { hashString } from '../../../../src/game/daily';
import {
  APRESSA_MS,
  MAX_RODADAS,
  REVELA_DUELO_MS,
  RODADA_DUELO_MS,
  RODADA_MAPA_OCULTO,
  VIDA_INICIAL,
  ZOOM_ALVO,
  baseDuelo,
  danoDuelo,
  lerOpcoesDuelo,
  type OpcoesDuelo,
  FOLGA_RADAR,
  RAIO_RADAR,
  fatorCaos,
  sortearCaos,
  type CaosBuff,
  type CaosDaRodada,
  type CaosDebuff,
  type CaosVisto,
  COMPRA_VAZIA,
  CRED_INICIAL,
  CRED_MAX,
  REVELA_COMPRA_MS,
  FASE_COMPRA_MS,
  PRONTO_MS,
  creditosDaRodada,
  ehCaotico,
  lerCompra,
  precoCompra,
  type CompraLoja,
  vencedorDuelo,
  multDuelo,
  type DueloRodada,
  type DueloView,
} from '../../../../src/game/duelo';
import { lerPalpites, prng, revelar, rodadaPublica, rodadasAleatorias, temFoto, type Local, type LocalFoto, type PalpiteRede } from '../../../../src/game/mapas';
import { calloutById, dadosMapas, fotoById, fotosDasDiarias, idsMapas } from '../../core/mapas';
import { todayBRT } from '../../core/dates';
import { inicioDoDiaBRT } from '../../core/cameras';
import { corteDetalhes, detalhesAte, type DetalheJogo } from '../../core/detalhes';
import { semanaDe } from '../../core/leagues';
import { rotacaoDaSemana } from '../../../../src/game/rotacao';
import type { LiveRules } from '../engine';
import { LATE_GRACE_MS } from './trivia';

/**
 * Duelo de Mapas (a regra do ranked): rodadas sincronizadas, vida e dano.
 *
 * Cada rodada abre para os dois ao mesmo tempo, com o MESMO lugar: uma foto inteira, um
 * detalhe da foto, só o nome de um callout ou (das rodadas finais em diante) uma foto com
 * o mapa escondido. O primeiro palpite corta o relógio do outro para APRESSA_MS. Fechada a
 * rodada, quem ficou mais longe perde vida: diferença de pontos × multiplicador (sequência
 * de rodadas vencidas × escalada da rodada). Acaba quando a vida de alguém zera ou em
 * MAX_RODADAS, um teto só de segurança (vence quem tiver mais vida; empate, quem somou mais pontos; depois, o mais rápido).
 *
 * Duelo caótico (a loja entre amigos, `tipo: 'compra'`, e o sorteio na fila do competitivo da Platina para cima): a cada rodada, cada um tira uma vantagem e uma
 * sacanagem (ver src/game/duelo.ts). Aqui entram só o Crítico e o Escudo (no multiplicador) e o círculo do Radar.
 */

export type DueloTipo = 'foto' | 'nome';

export interface DueloItem {
  id: string;
  /** Fotos e callouts dividem ids: o tipo diz qual dos dois é. */
  tipo: DueloTipo;
  zoom: number;
  oculto: boolean;
  /**
   * Rodada que vale pelo DETALHE marcado na foto: o ponto na foto (fx, fy) e o lugar dele no
   * minimapa (x, y). Fica gravado no item: a partida e o replay não mudam se o detalhe for remarcado.
   */
  det?: DetalheJogo;
}

export interface DueloEntry {
  p: PalpiteRede;
  done: boolean;
  /** Tempo até o palpite (ms); sem palpite = a rodada inteira. */
  elapsedMs: number | null;
}

export interface DueloFecho {
  pontos: number[];
  /** Assento que levou o dano (null = empate). */
  alvo: number | null;
  dano: number;
  mult: number;
}

/** Duelo caótico: o que um assento tirou numa rodada (o deslocamento do Radar fica só no servidor). */
export interface CaosSorteio {
  buff: CaosBuff | null;
  /** A sacanagem que este assento SOFRE na rodada. */
  debuff: CaosDebuff | null;
  /** Do lugar certo até o centro do círculo do Radar (0..1 do minimapa). */
  dx: number;
  dy: number;
}

export interface DueloGame {
  sal: string;
  /** Duelo caótico: caos[rodada][assento]. Ausente nas outras salas e no competitivo abaixo da Platina. */
  caos?: CaosSorteio[][];
  /**
   * Duelo caótico com loja: os créditos de cada assento (sem a compra pendente), quanto cada um ganhou na
   * última rodada e a compra feita para a próxima (cobrada quando ela abre). Com loja, `caos` cresce rodada a rodada.
   */
  loja?: { creditos: number[]; ganho: number[] | null; pend: CompraLoja[]; pronto?: boolean[] };
  itens: DueloItem[];
  startsAt: number;
  round: number;
  roundStart: number;
  roundEnd: number;
  revealUntil: number | null;
  /** entries[rodada][assento] */
  entries: DueloEntry[][];
  fechos: DueloFecho[];
  vida: number[];
  sequencia: number[];
  over: boolean;
}

const emptyEntry = (): DueloEntry => ({ p: null, done: false, elapsedMs: null });

/** Chave de um item em `evitar` / na lista de vistos: "f:<id>" (foto) ou "c:<id>" (callout). */
export const chaveItem = (it: Pick<DueloItem, 'id' | 'tipo'>) => `${it.tipo === 'foto' ? 'f' : 'c'}:${it.id}`;

/** O lugar certo do item: o da câmera (ou do callout) ou, na rodada de detalhe, o lugar do detalhe. */
export const localDoItem = (it: Pick<DueloItem, 'id' | 'tipo' | 'det'>): Local => {
  const l = (it.tipo === 'foto' ? fotoById(it.id) : calloutById(it.id))!;
  return it.det ? { ...l, x: it.det.x, y: it.det.y } : l;
};

/** Até onde o centro do recorte se afasta do detalhe (fração da foto): ele fica sempre dentro do recorte. */
export const FOLGA_FOCO = 0.08;

/** Centro do recorte de uma rodada de detalhe: o detalhe com um pequeno deslocamento, fixo na partida. */
export function focoDoItem(it: Pick<DueloItem, 'id' | 'det'>, sal: string): [number, number] | undefined {
  if (!it.det) return undefined;
  const rand = prng(hashString(`foco|${sal}|${it.id}`));
  const perto = (c: number) => Math.round(Math.min(1, Math.max(0, c + (rand() * 2 - 1) * FOLGA_FOCO)) * 1e4) / 1e4;
  return [perto(it.det.fx), perto(it.det.fy)];
}

/** O que os jogadores veem do item com a rodada aberta (sem posição; na rodada de detalhe, o centro do recorte). */
export function publicaDoItem(it: DueloItem, sal: string) {
  const foco = focoDoItem(it, sal);
  return { ...rodadaPublica(localDoItem(it), it.oculto), ...(foco ? { foco } : {}) };
}

/** Com menos fotos com detalhe publicado do que isto, o sorteio usa todas as fotos (as sem detalhe vêm inteiras). */
const MIN_FOTOS_COM_DETALHE = 15;

/** Rodada fechada de detalhe: o ponto do detalhe na foto, para marcar na foto inteira. */
export const detDoItem = (it: Pick<DueloItem, 'det'>): { det?: [number, number] } => (it.det ? { det: [it.det.fx, it.det.fy] } : {});

/** Com menos fotos com detalhe publicado do que isto nos mapas da semana, a rotação não vale (o sorteio usa todos os mapas). */
export const MIN_FOTOS_ROTACAO = 40;

/**
 * Os mapas do competitivo na semana de `now` (ver src/game/rotacao.ts). null = todos: a rotação
 * ainda não começou, ou os mapas da semana têm fotos com detalhe publicado de menos.
 */
export function rotacaoDoCompetitivo(now: number): string[] | null {
  const mapas = rotacaoDaSemana(semanaDe(new Date(now)), idsMapas);
  if (!mapas) return null;
  const detalhes = detalhesAte(corteDetalhes(inicioDoDiaBRT(todayBRT(new Date(now)))));
  const dentro = new Set(mapas);
  return dadosMapas.fotos.filter((l) => dentro.has(l.mapa) && detalhes.has(l.id)).length >= MIN_FOTOS_ROTACAO ? mapas : null;
}

/**
 * As fotos que o competitivo sorteia hoje, em todos os mapas (sem a rotação): as que têm detalhe
 * publicado ou, com menos de MIN_FOTOS_COM_DETALHE assim, todas. São os "lugares" da maestria.
 */
export function fotosDoCompetitivo(now: number): LocalFoto[] {
  const detalhes = detalhesAte(corteDetalhes(inicioDoDiaBRT(todayBRT(new Date(now)))));
  const comDetalhe = dadosMapas.fotos.filter((l) => detalhes.has(l.id));
  return comDetalhe.length >= MIN_FOTOS_COM_DETALHE ? comDetalhe : dadosMapas.fotos;
}

/**
 * Sorteio da partida: fotos com detalhe em zoom de 3,5× (ou o que a sala pediu), mapas diferentes enquanto houver, fora das
 * diárias de mapas e de `evitar` (chaves de `chaveItem`: o que os dois viram em partidas recentes).
 * O mesmo lugar não aparece duas vezes (como foto e como callout) na mesma partida.
 * `rotacao` (só as partidas da fila): até o mapa escondido o sorteio fica nos mapas da semana e, como eles são
 * menos, as fotos que ninguém viu há pouco vêm primeiro e as vistas (e as das diárias) só depois de elas acabarem.
 * Do mapa escondido em diante (RODADA_MAPA_OCULTO) o sorteio volta a usar todos os mapas.
 */
export function dueloItens(seed: string, now: number, cal: Parameters<typeof fotosDasDiarias>[1], evitar: string[] = [], horizonDays = 1, so?: OpcoesDuelo['tipo'], rotacao = false): DueloItem[] {
  const diarias = fotosDasDiarias(todayBRT(new Date(now)), cal, horizonDays).map((id) => `f:${id}`);
  const fora = [...diarias, ...evitar];
  const rand = prng(hashString(`duelo|${seed}`));
  // Valem os detalhes que o dono publicou (sem publicação conhecida: os marcados antes de o dia começar).
  const detalhes = detalhesAte(corteDetalhes(inicioDoDiaBRT(todayBRT(new Date(now)))));
  // O sorteio trabalha com ids únicos ("f:"/"c:"); o id de verdade volta no item.
  // Sem `so` (competitivo, Duo e sala "como no competitivo") e na sala só de zoom: só fotos com
  // detalhe publicado. `so`: a sala pediu só fotos inteiras ou só callouts.
  const comDetalhe = dadosMapas.fotos.filter((l) => detalhes.has(l.id));
  const fotos = so !== 'foto' && comDetalhe.length >= MIN_FOTOS_COM_DETALHE ? comDetalhe : dadosMapas.fotos;
  const daSemana = rotacao && !so ? rotacaoDoCompetitivo(now) : null;
  const pool: Local[] = so === 'nome' ? dadosMapas.callouts.map((l) => ({ ...l, id: `c:${l.id}` })) : fotos.filter((l) => !daSemana || daSemana.includes(l.mapa)).map((l) => ({ ...l, id: `f:${l.id}` }));
  const vistos = new Set<string>();
  const sorteados = (() => {
    if (!daSemana) return rodadasAleatorias(pool, MAX_RODADAS, fora, rand);
    const [dasDiarias, jaVistas] = [new Set(diarias), new Set(evitar)];
    const novas = pool.filter((l) => !dasDiarias.has(l.id) && !jaVistas.has(l.id));
    const repetidas = pool.filter((l) => !dasDiarias.has(l.id) && jaVistas.has(l.id));
    const ultimas = pool.filter((l) => dasDiarias.has(l.id));
    const semana = [novas, repetidas, ultimas].flatMap((parte) => rodadasAleatorias(parte, MAX_RODADAS, [], rand)).slice(0, RODADA_MAPA_OCULTO);
    // Do mapa escondido em diante vale qualquer mapa: saber os mapas da semana não pode ajudar a adivinhar.
    const usadas = new Set(semana.map((l) => l.id));
    const todas: Local[] = fotos.map((l) => ({ ...l, id: `f:${l.id}` })).filter((l) => !usadas.has(l.id));
    return [...semana, ...rodadasAleatorias(todas, MAX_RODADAS, fora, rand)];
  })();
  const locais = sorteados
    .filter((l) => {
      const base = l.id.slice(2);
      if (vistos.has(base)) return false;
      vistos.add(base);
      return true;
    })
    .slice(0, MAX_RODADAS);
  return locais.map((l, i) => {
    const id = l.id.slice(2);
    if (!temFoto(l)) return { id, tipo: 'nome', zoom: 1, oculto: false };
    // Mapa escondido só no sorteio do competitivo, da rodada 10 em diante.
    const oculto = !so && i >= RODADA_MAPA_OCULTO;
    // Recorte de 3,5× em volta de um detalhe publicado, valendo o lugar do DETALHE (também com o
    // mapa escondido). Foto sem detalhe publicado, ou sala de fotos inteiras: a foto toda, valendo a câmera.
    const ds = so === 'foto' ? undefined : detalhes.get(id);
    const sorteio = rand();
    if (!ds?.length) return { id, tipo: 'foto', zoom: 1, oculto };
    return { id, tipo: 'foto', zoom: ZOOM_ALVO, oculto, det: ds[Math.floor(sorteio * ds.length) % ds.length] };
  });
}

/** O sorteio do Duelo caótico para a partida inteira: uma vantagem e uma sacanagem por rodada, para cada assento. */
export function sorteiosDoCaos(seed: string, itens: readonly Pick<DueloItem, 'oculto'>[], seats: number): CaosSorteio[][] {
  const rand = prng(hashString(`caos|${seed}`));
  return itens.map((item) =>
    Array.from({ length: seats }, () => {
      const s = sortearCaos(rand);
      // Mapa escondido (só no competitivo): o Radar não tem mapa onde aparecer; vira Escudo.
      if (item.oculto && s.buff === 'radar') s.buff = 'escudo';
      // Centro do Radar: um ponto qualquer a até FOLGA_RADAR do lugar certo (que fica sempre dentro do círculo).
      return { ...s, ...deslocRadar(rand) };
    }),
  );
}

/** Deslocamento do círculo do Radar (o lugar certo fica dentro dele): a até FOLGA_RADAR, pelo `rand`. */
export function deslocRadar(rand: () => number): { dx: number; dy: number } {
  const [ang, r] = [rand() * 2 * Math.PI, (Math.sqrt(rand()) * FOLGA_RADAR) / 1024];
  return { dx: Math.round(Math.cos(ang) * r * 1e4) / 1e4, dy: Math.round(Math.sin(ang) * r * 1e4) / 1e4 };
}

/**
 * Loja: a rodada que abre recebe as compras. Cada assento fica com a vantagem que comprou e sofre a
 * sacanagem que o OUTRO comprou; os créditos saem agora, e a loja zera para a rodada seguinte.
 */
function abrirRodadaDaLoja(g: DueloGame) {
  const loja = g.loja!;
  const rodada = loja.pend.map((c, seat) => ({
    buff: c.buff,
    debuff: loja.pend[1 - seat]?.debuff ?? null,
    ...deslocRadar(prng(hashString(`radar|${g.sal}|${g.round}|${seat}`))),
  }));
  loja.creditos = loja.creditos.map((v, seat) => Math.max(0, v - precoCompra(loja.pend[seat])));
  loja.pend = loja.pend.map(() => ({ ...COMPRA_VAZIA }));
  loja.pronto = loja.pend.map(() => false);
  (g.caos ??= [])[g.round] = rodada;
}

/** O que os dois veem do sorteio de um assento: a Limpeza anula a sacanagem. */
export const caosVisto = (s: CaosSorteio): CaosVisto => ({ buff: s.buff, debuff: s.buff === 'limpeza' ? null : s.debuff });
const caosDaRodada = (g: DueloGame, rodada: number, seat: number): CaosDaRodada | null => {
  const r = g.caos?.[rodada];
  return r?.[seat] && r[1 - seat] ? { me: caosVisto(r[seat]), opp: caosVisto(r[1 - seat]) } : null;
};
/** Multiplicador da rodada se `seat` vencer, com as vantagens do Duelo caótico (Crítico de um, Escudo do outro). */
const fatorDoCaos = (g: DueloGame, rodada: number, seat: number) => {
  const r = g.caos?.[rodada];
  return r ? fatorCaos(r[seat]?.buff, r[1 - seat]?.buff) : 1;
};

const lastRound = (g: DueloGame) => g.round === g.itens.length - 1;

function closeRound(g: DueloGame, at: number) {
  const l = localDoItem(g.itens[g.round]);
  const es = g.entries[g.round];
  for (const e of es) {
    if (!e.done) {
      e.done = true;
      e.elapsedMs = Math.max(0, g.roundEnd - g.roundStart);
    }
  }
  const rev = es.map((e) => revelar(l, e.p));
  const pontos = rev.map((r) => r.pontos);
  const fecho: DueloFecho = { pontos, alvo: null, dano: 0, mult: 1 };
  // Vence quem fez mais pontos; com os dois zerados (longe demais, sem palpite), quem ficou mais perto.
  const v = rev.length === 2 ? vencedorDuelo(rev[0], rev[1]) : null;
  if (v !== null) {
    fecho.mult = multDuelo(g.round, g.sequencia[v]) * fatorDoCaos(g, g.round, v);
    fecho.dano = danoDuelo(baseDuelo(rev[v], rev[1 - v]), 0, fecho.mult);
    fecho.alvo = 1 - v;
    g.vida[1 - v] = Math.max(0, g.vida[1 - v] - fecho.dano);
    g.sequencia[v] += 1;
    g.sequencia[1 - v] = 0;
  }
  g.fechos[g.round] = fecho;
  // Loja: os créditos da rodada (base + pontos ÷ 10 + bônus de quem perdeu) e a revelação mais longa, para comprar.
  if (g.loja) {
    g.loja.ganho = pontos.map((p, seat) => creditosDaRodada(p, fecho.alvo === seat));
    g.loja.creditos = g.loja.creditos.map((v, seat) => Math.min(CRED_MAX, v + (g.loja!.ganho![seat] ?? 0)));
  }
  g.revealUntil = at + (g.loja ? REVELA_COMPRA_MS : REVELA_DUELO_MS);
  if (g.vida.some((v) => v <= 0) || lastRound(g)) g.over = true;
}

export const dueloRules: LiveRules<DueloGame> = {
  mode: 'duelo',
  maxMs: MAX_RODADAS * (RODADA_DUELO_MS + LATE_GRACE_MS + Math.max(REVELA_DUELO_MS, REVELA_COMPRA_MS)) + 10_000,

  create({ seed, startsAt, seats, cal, pickAt, horizonDays, evitar, opts, rotacao, caos: caosDaFila }) {
    const o = lerOpcoesDuelo(opts);
    const tipo = o && o !== 'erro' ? o.tipo : undefined;
    // Duelo caótico com loja: na sala de amigos que pediu (as fotos de sempre, com o mapa escondido) e em toda
    // partida da fila do competitivo e de campeonato (o sorteio de fotos delas não muda; o motor avisa com `caos`). As cartas vêm das compras, rodada a rodada
    // (a 1ª, sem nada).
    const loja = seats === 2 && (!!caosDaFila || (!rotacao && tipo === 'compra'));
    const itens = dueloItens(seed, pickAt ?? startsAt, cal, evitar, horizonDays, ehCaotico(tipo) ? undefined : tipo, rotacao);
    return {
      sal: hashString(`duelo-sal|${seed}`).toString(36),
      ...(loja
        ? {
            caos: [Array.from({ length: seats }, () => ({ buff: null, debuff: null, dx: 0, dy: 0 }))],
            loja: { creditos: Array.from({ length: seats }, () => CRED_INICIAL), ganho: null, pend: Array.from({ length: seats }, () => ({ ...COMPRA_VAZIA })) },
          }
        : {}),
      itens,
      startsAt,
      round: 0,
      roundStart: startsAt,
      roundEnd: startsAt + RODADA_DUELO_MS,
      revealUntil: null,
      entries: [Array.from({ length: seats }, emptyEntry)],
      fechos: [],
      vida: Array.from({ length: seats }, () => VIDA_INICIAL),
      sequencia: Array.from({ length: seats }, () => 0),
      over: false,
    };
  },

  move(g, seat, msg, now) {
    // Loja: só entre as rodadas, para a próxima. Troca a compra inteira (devolve a anterior) e não pode passar do saldo.
    if (msg.t === 'compra') {
      if (!g.loja || g.over || g.revealUntil === null || now >= g.revealUntil) return { ok: false, error: 'a loja só abre entre as rodadas' };
      if (msg.round !== g.round + 1) return { ok: false, error: 'essa loja já fechou' };
      const c = lerCompra(msg.compra);
      if (!c) return { ok: false, error: 'compra inválida' };
      if (c.buff === 'radar' && g.itens[g.round + 1]?.oculto) return { ok: false, error: 'o Radar não vale com o mapa escondido' };
      if (precoCompra(c) > (g.loja.creditos[seat] ?? 0)) return { ok: false, error: 'créditos insuficientes' };
      g.loja.pend[seat] = c;
      // Mexeu na compra: deixa de estar pronto.
      (g.loja.pronto ??= g.loja.pend.map(() => false))[seat] = false;
      return { ok: true, changed: true };
    }
    // "Pronto": quando os dois confirmam, a rodada abre logo (nunca antes de o resultado da rodada ter sido mostrado).
    if (msg.t === 'pronto') {
      if (!g.loja || g.over || g.revealUntil === null || now >= g.revealUntil) return { ok: false, error: 'a loja só abre entre as rodadas' };
      if (msg.round !== g.round + 1) return { ok: false, error: 'essa loja já fechou' };
      const pronto = (g.loja.pronto ??= g.loja.pend.map(() => false));
      if (pronto[seat]) return { ok: true, changed: false };
      pronto[seat] = true;
      if (pronto.every(Boolean)) g.revealUntil = Math.min(g.revealUntil, Math.max(now + PRONTO_MS, g.revealUntil - FASE_COMPRA_MS));
      return { ok: true, changed: true };
    }
    if (msg.t !== 'pin') return { ok: false, error: 'jogada desconhecida' };
    const e = g.entries[g.round]?.[seat];
    // Rascunho: o ponto que o jogador marcou no mapa, sem confirmar. Não trava o palpite nem aperta o relógio
    // de ninguém; se a rodada fechar sem ele confirmar, vale o último ponto marcado. Fora de hora, é só ignorado.
    if (msg.rascunho === true) {
      if (!e || g.over || e.done || msg.round !== g.round || g.revealUntil !== null || now < g.roundStart || now > g.roundEnd + LATE_GRACE_MS) return { ok: true, changed: false };
      const r = lerPalpites([msg.p ?? null], 1, g.itens[g.round].oculto && msg.p != null ? idsMapas : undefined);
      if (typeof r === 'string') return { ok: true, changed: false };
      e.p = r[0];
      return { ok: true, changed: true };
    }
    if (!e || g.over) return { ok: false, error: 'a partida já acabou' };
    if (msg.round !== g.round || g.revealUntil !== null || now < g.roundStart || now > g.roundEnd + LATE_GRACE_MS) {
      return { ok: false, error: 'essa rodada já fechou' };
    }
    if (e.done) return { ok: false, error: 'você já palpitou nesta rodada' };
    const item = g.itens[g.round];
    const lido = lerPalpites([msg.p ?? null], 1, item.oculto && msg.p != null ? idsMapas : undefined);
    if (typeof lido === 'string') return { ok: false, error: lido };
    const at = Math.min(now, g.roundEnd);
    e.p = lido[0];
    e.done = true;
    e.elapsedMs = at - g.roundStart;
    if (g.entries[g.round].every((x) => x.done)) closeRound(g, now);
    // Primeiro palpite: o outro tem só APRESSA_MS (nunca mais do que já tinha).
    else g.roundEnd = Math.min(g.roundEnd, at + APRESSA_MS);
    return { ok: true, changed: true, reply: { kind: 'ok' } };
  },

  tick(g, now) {
    let changed = false;
    for (let guard = 0; guard < 2 * g.itens.length + 2; guard++) {
      if (g.revealUntil === null && now >= g.roundEnd + LATE_GRACE_MS) {
        closeRound(g, g.roundEnd + LATE_GRACE_MS);
        changed = true;
      } else if (g.revealUntil !== null && !g.over && now >= g.revealUntil) {
        g.roundStart = g.revealUntil;
        g.roundEnd = g.roundStart + RODADA_DUELO_MS;
        g.revealUntil = null;
        g.round += 1;
        g.entries.push(g.entries[0].map(emptyEntry));
        if (g.loja) abrirRodadaDaLoja(g);
        changed = true;
      } else break;
    }
    return changed;
  },

  wake(g) {
    if (g.revealUntil === null) return g.roundEnd + LATE_GRACE_MS;
    return g.over ? null : g.revealUntil;
  },

  isOver: (g) => g.over,

  // O duelo não existe por link (precisa dos dois ao mesmo tempo): nunca é chamado.
  combine: (games, base) => games[base]!,

  outcome(g, seat) {
    const mine = g.entries.map((r) => r[seat]);
    const timeMs = mine.reduce((s, e) => s + (e?.elapsedMs ?? 0), 0);
    const vida = g.vida[seat] ?? 0;
    const pontos = g.fechos.reduce((s, f) => s + (f.pontos[seat] ?? 0), 0);
    return { finished: g.over, solved: vida > 0, attempts: g.fechos.length, timeMs, score: vida, key: [vida, pontos, -timeMs] };
  },

  reason: (index) => (index === 0 ? 'vida' : index === 1 ? 'pontos' : 'tempo'),

  view(g, seat, finished): DueloView {
    const other = 1 - seat;
    const closed = g.revealUntil !== null || finished;
    const item = g.itens[g.round];
    const es = g.entries[g.round] ?? [];
    const rodadas: DueloRodada[] = g.fechos.map((f, i) => {
      const l = localDoItem(g.itens[i]);
      const me = revelar(l, g.entries[i][seat]?.p ?? null);
      const op = revelar(l, g.entries[i][other]?.p ?? null);
      return {
        ...me,
        ...detDoItem(g.itens[i]),
        zoom: g.itens[i].zoom,
        oculto: g.itens[i].oculto,
        opp: { palpite: op.palpite, dist: op.dist, pontos: op.pontos, ...(op.mapaErrado ? { mapaErrado: op.mapaErrado } : {}) },
        alvo: f.alvo === null ? null : f.alvo === seat ? 'me' : 'opp',
        dano: f.dano,
        mult: f.mult,
        ...(caosDaRodada(g, i, seat) ? { caos: caosDaRodada(g, i, seat)! } : {}),
      };
    });
    // Com a rodada aberta, o multiplicador já conta o Crítico e o Escudo dela; fechada, o sorteio da próxima ainda não saiu.
    const multDe = (s: number) => multDuelo(g.round + (closed ? 1 : 0), g.sequencia[s] ?? 0) * (closed ? 1 : fatorDoCaos(g, g.round, s));
    const meu = closed ? undefined : g.caos?.[g.round]?.[seat];
    const certo = meu?.buff === 'radar' ? localDoItem(item) : null;
    return {
      total: g.itens.length,
      round: g.round,
      roundStart: g.roundStart,
      roundEnd: g.roundEnd,
      revealUntil: g.revealUntil,
      vidaMax: VIDA_INICIAL,
      vida: { me: g.vida[seat] ?? 0, opp: g.vida[other] ?? 0 },
      sequencia: { me: g.sequencia[seat] ?? 0, opp: g.sequencia[other] ?? 0 },
      // Com a rodada fechada, o que interessa é o multiplicador da PRÓXIMA.
      mult: { me: multDe(seat), opp: multDe(other) },
      sal: g.sal,
      ...(g.caos ? { caos: closed ? null : caosDaRodada(g, g.round, seat) } : {}),
      ...(g.loja
        ? {
            loja: {
              creditos: { me: (g.loja.creditos[seat] ?? 0) - precoCompra(g.loja.pend[seat] ?? COMPRA_VAZIA), opp: g.loja.creditos[other] ?? 0 },
              ganho: g.loja.ganho ? { me: g.loja.ganho[seat] ?? 0, opp: g.loja.ganho[other] ?? 0 } : null,
              compra: closed && !g.over ? (g.loja.pend[seat] ?? COMPRA_VAZIA) : null,
              ...(closed && !g.over ? { pronto: { me: !!g.loja.pronto?.[seat], opp: !!g.loja.pronto?.[other] } } : {}),
              ...(closed && g.itens[g.round + 1]?.oculto ? { semRadar: true } : {}),
            },
          }
        : {}),
      rascunhos: true,
      // Do oponente, com a rodada aberta: só se já palpitou. O palpite aparece quando ela fecha.
      atual: closed
        ? null
        : {
            ...publicaDoItem(item, g.sal),
            zoom: item.zoom,
            oculto: item.oculto,
            euPalpitei: !!es[seat]?.done,
            oppPalpitou: !!es[other]?.done,
            ...(certo && meu ? { regiao: [Math.round((certo.x + meu.dx) * 1e4) / 1e4, Math.round((certo.y + meu.dy) * 1e4) / 1e4, Math.round((RAIO_RADAR / 1024) * 1e4) / 1e4] as [number, number, number] } : {}),
          },
      rodadas,
    };
  },

  summary: (g) => ({
    itens: g.itens,
    rodadas: g.entries.slice(0, g.fechos.length).map((r, i) => ({ palpites: r.map((e) => e.p), tempos: r.map((e) => e.elapsedMs), ...g.fechos[i] })),
    vida: g.vida,
    ...(g.caos ? { caos: g.caos.slice(0, g.fechos.length).map((r) => r.map(caosVisto)) } : {}),
  }),
};
