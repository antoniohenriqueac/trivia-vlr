import type { D1Database } from '@cloudflare/workers-types';
import { hashString } from '../../../src/game/daily';
import { prng, type LocalFoto } from '../../../src/game/mapas';
import { camerasAte, historicoCameras } from './cameras';
import { anexarAoSnapshot, estadoSnapshot, gravarSnapshot, lerSnapshot } from './snapshot';

/**
 * Detalhes das fotos do modo Mapas (#/detalhes, só o dono do site): um ponto na foto e o lugar
 * dele no minimapa. A ideia é o recorte com zoom ficar em volta do detalhe e o jogo pontuar o
 * lugar do DETALHE (o que o jogador vê), não o da câmera. O Duelo de Mapas (e as Duplas) usa os
 * detalhes nas rodadas de recorte: ver `detalhesAte`. Só vale no jogo o que o dono PUBLICOU
 * (map_details_publish): ver `corteDetalhes`.
 *
 * Fica no D1 como histórico (map_details_log); vale a última linha de cada foto + slot.
 */
/** Teto de detalhes por foto (na prática, livre: é só uma trava contra lixo). */
export const SLOTS_DETALHE = 500;
export type EstadoDetalhe = 'ok' | 'sem' | 'descartada' | 'apagada';
export const isEstadoDetalhe = (s: unknown): s is EstadoDetalhe => s === 'ok' || s === 'sem' || s === 'descartada' || s === 'apagada';

export interface Detalhe {
  slot: number;
  estado: Exclude<EstadoDetalhe, 'apagada'>;
  /** Ponto na foto (0..1), só com estado 'ok'. */
  fx: number | null;
  fy: number | null;
  /** Lugar no minimapa (0..1), só com estado 'ok'. */
  x: number | null;
  y: number | null;
}

export interface Linha {
  foto_id: string;
  slot: number;
  estado: string;
  fx: number | null;
  fy: number | null;
  x: number | null;
  y: number | null;
  at: number;
}

/** A última marcação de cada foto + slot (as apagadas somem), por foto e em ordem de slot. */
export function ultimosDetalhes(linhas: Linha[]): Map<string, Detalhe[]> {
  const ult = new Map<string, Linha>();
  for (const l of linhas) {
    const k = `${l.foto_id}|${l.slot}`;
    const prev = ult.get(k);
    if (!prev || l.at >= prev.at) ult.set(k, l);
  }
  const out = new Map<string, Detalhe[]>();
  for (const l of ult.values()) {
    if (l.estado !== 'ok' && l.estado !== 'sem' && l.estado !== 'descartada') continue;
    const lista = out.get(l.foto_id) ?? [];
    lista.push({ slot: l.slot, estado: l.estado, fx: l.fx, fy: l.fy, x: l.x, y: l.y });
    out.set(l.foto_id, lista);
  }
  for (const lista of out.values()) lista.sort((a, b) => a.slot - b.slot);
  return out;
}

// ---------------------------------------------------------------- leitura (retrato de 1 linha; o log só se precisar)

/** O histórico no retrato: linhas [foto, slot, estado, fx, fy, x, y, at] e as publicações. */
type LinhaSnap = [string, number, string, number | null, number | null, number | null, number | null, number];
interface DadosSnap {
  linhas: LinhaSnap[];
  pubs: number[];
}
const doSnap = (l: LinhaSnap): Linha => ({ foto_id: l[0], slot: l[1], estado: l[2], fx: l[3], fy: l[4], x: l[5], y: l[6], at: l[7] });
const paraSnap = (l: Linha): LinhaSnap => [l.foto_id, l.slot, l.estado, l.fx, l.fy, l.x, l.y, l.at];

interface Tudo {
  /** Versão do retrato (null = veio direto do log). */
  versao: number | null;
  linhas: Linha[];
  /** Publicações em ordem; null = não se sabe (sem a tabela). */
  pubs: number[] | null;
}
/** O último histórico lido, para não baixar o retrato de novo enquanto a versão não muda. */
let tudo: Tudo | null = null;

async function lerLog(db: D1Database): Promise<Linha[]> {
  return (await db.prepare('SELECT foto_id, slot, estado, fx, fy, x, y, at FROM map_details_log ORDER BY at').all<Linha>()).results;
}

/**
 * O histórico inteiro dos detalhes e as publicações. Lê o retrato (1 linha; e só baixa de novo se a
 * versão mudou); sem retrato, ou com o retrato atrasado, relê o log e regrava o retrato. Sem a
 * tabela do retrato (migração pendente), lê o log como antes. Erro no log sobe para quem chamou.
 */
async function lerTudo(db: D1Database): Promise<Tudo> {
  try {
    const e = await estadoSnapshot(db, 'detalhes');
    if (e.emDia) {
      if (tudo && tudo.versao === e.versao) return tudo;
      const snap = await lerSnapshot<DadosSnap>(db, 'detalhes');
      if (!snap) throw new Error('retrato sumiu');
      return (tudo = { versao: snap.versao, linhas: snap.dados.linhas.map(doSnap), pubs: snap.dados.pubs });
    }
    const linhas = await lerLog(db);
    const pubs = (await db.prepare('SELECT at FROM map_details_publish ORDER BY at').all<{ at: number }>()).results.map((r) => r.at);
    const ate = Math.max(0, ...pubs, linhas.reduce((m, l) => Math.max(m, l.at), 0));
    const versao = await gravarSnapshot(db, 'detalhes', { linhas: linhas.map(paraSnap), pubs } satisfies DadosSnap, ate);
    return (tudo = { versao, linhas, pubs });
  } catch {
    /* sem a tabela do retrato ou das publicações: lê o log, como antes */
  }
  const linhas = await lerLog(db);
  let pubs: number[] | null = null;
  try {
    pubs = (await db.prepare('SELECT at FROM map_details_publish ORDER BY at').all<{ at: number }>()).results.map((r) => r.at);
  } catch {
    /* sem a tabela das publicações */
  }
  return (tudo = { versao: null, linhas, pubs });
}

/** O histórico inteiro, linha a linha (a tela do dono). Sem a tabela (migração pendente) = vazio. */
export async function lerLinhasDetalhes(db: D1Database | null | undefined): Promise<Linha[]> {
  if (!db) return [];
  try {
    return (await lerTudo(db)).linhas;
  } catch {
    return [];
  }
}
export const lerDetalhes = async (db: D1Database | null | undefined): Promise<Map<string, Detalhe[]>> => ultimosDetalhes(await lerLinhasDetalhes(db));

export interface MarcacaoDetalhe {
  estado: EstadoDetalhe;
  fx?: number;
  fy?: number;
  x?: number;
  y?: number;
}

/** Grava uma marcação (estado 'ok' leva os quatro números; os outros estados, nenhum). */
export async function marcarDetalhe(db: D1Database, fotoId: string, slot: number, m: MarcacaoDetalhe, agora: number) {
  const ok = m.estado === 'ok';
  await db
    .prepare('INSERT OR REPLACE INTO map_details_log (foto_id, slot, estado, fx, fy, x, y, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(fotoId, slot, m.estado, ok ? m.fx! : null, ok ? m.fy! : null, ok ? m.x! : null, ok ? m.y! : null, agora)
    .run();
  const nova: LinhaSnap = [fotoId, slot, m.estado, ok ? m.fx! : null, ok ? m.fy! : null, ok ? m.x! : null, ok ? m.y! : null, agora];
  await anexarAoSnapshot<DadosSnap>(db, 'detalhes', agora, (d) => {
    // Mesma foto + slot no mesmo milissegundo: a linha do log foi trocada; troca aqui também.
    const i = d.linhas.findIndex((l) => l[0] === fotoId && l[1] === slot && l[7] === agora);
    if (i >= 0) d.linhas[i] = nova;
    else d.linhas.push(nova);
  });
}

// ---------------------------------------------------------------- descartes (cache por isolate)

/**
 * O jogo só precisa saber de UMA coisa desta tabela: quais fotos novas foram descartadas (uma foto
 * nova com câmera entra no jogo, a não ser que esteja descartada). Como nas câmeras, vale o estado
 * de antes do dia começar, para a diária de hoje não mudar no meio do dia.
 */
interface Descarte {
  fotoId: string;
  descartada: boolean;
  at: number;
}
let descartes: Descarte[] = [];
let descartesEm = -Infinity;
export const DESCARTES_TTL_MS = 2 * 60_000;
export const historicoDescartes = () => descartes;

/** De que leitura veio `descartes` (para não trocar a lista, e refazer as fotos do dia, sem mudança). */
let descartesDe: Tudo | null = null;

/** Confere os descartes (slot 0 do histórico) se o cache venceu. Falha no D1 = segue com o que tinha. */
export async function sincronizarDescartes(db: D1Database | null | undefined, agora: number, forcar = false): Promise<void> {
  if (!db || (!forcar && agora - descartesEm < DESCARTES_TTL_MS)) return;
  try {
    const t = await lerTudo(db);
    if (t !== descartesDe) {
      descartes = t.linhas.filter((l) => l.slot === 0).map((l) => ({ fotoId: l.foto_id, descartada: l.estado === 'descartada', at: l.at }));
      descartesDe = t;
    }
    descartesEm = agora;
  } catch {
    /* sem a tabela (migração pendente) ou D1 fora */
  }
}

/** Fotos descartadas antes de `corte` (ms): a última linha do slot 0 de cada foto é 'descartada'. */
export function descartadasAte(historico: Descarte[], corte: number): Set<string> {
  const ult = new Map<string, Descarte>();
  for (const d of historico) {
    if (d.at >= corte) continue;
    const prev = ult.get(d.fotoId);
    if (!prev || d.at >= prev.at) ult.set(d.fotoId, d);
  }
  return new Set([...ult.values()].filter((d) => d.descartada).map((d) => d.fotoId));
}

/** Para testes: esquece o cache. */
export function zerarCacheDescartes() {
  descartes = [];
  descartesEm = -Infinity;
  descartesDe = null;
  tudo = null;
}

// ---------------------------------------------------------------- detalhes no jogo (cache por isolate)

/** Um detalhe pronto para o jogo: o ponto na foto e o lugar dele no minimapa. */
export interface DetalheJogo {
  fx: number;
  fy: number;
  x: number;
  y: number;
}
let historico: Linha[] = [];
let historicoEm = -Infinity;
/** Instante da última publicação (ms); null = não se sabe (sem a tabela): vale a regra antiga, do começo do dia. */
let publicado: number | null = null;
/** Todas as publicações, em ordem (para saber o que valia num certo momento). */
let publicacoes: number[] = [];
/** `detalhesAte` já calculado por corte (zera quando o histórico é relido). */
let porCorte = new Map<number, Map<string, DetalheJogo[]>>();

/** Todas as publicações gravadas, em ordem ([] se nunca houve ou se a tabela ainda não existe). */
export async function lerPublicacoes(db: D1Database | null | undefined): Promise<number[]> {
  if (!db) return [];
  try {
    return (await db.prepare('SELECT at FROM map_details_publish ORDER BY at').all<{ at: number }>()).results.map((r) => r.at);
  } catch {
    return [];
  }
}

/** A última publicação gravada (null se nunca houve ou se a tabela ainda não existe). */
export async function lerPublicacao(db: D1Database | null | undefined): Promise<number | null> {
  if (!db) return null;
  try {
    const r = await db.prepare('SELECT MAX(at) AS at FROM map_details_publish').first<{ at: number | null }>();
    return r?.at ?? null;
  } catch {
    return null;
  }
}

/** Publica: tudo o que está marcado até `agora` passa a valer no jogo. */
export async function publicarDetalhes(db: D1Database, agora: number): Promise<number> {
  await db.prepare('INSERT OR IGNORE INTO map_details_publish (at) VALUES (?)').bind(agora).run();
  await anexarAoSnapshot<DadosSnap>(db, 'detalhes', agora, (d) => {
    if (!d.pubs.includes(agora)) d.pubs.push(agora);
  });
  // Este isolate já passa a usar; os outros releem no próximo vencimento do cache.
  historicoEm = -Infinity;
  await sincronizarDetalhes(db, agora, true);
  return agora;
}

/**
 * Até quando valem os detalhes no jogo: a última publicação. Sem saber dela (tabela ausente),
 * fica a regra antiga: o começo do dia.
 */
export const corteDetalhes = (inicioDoDia: number): number => publicado ?? inicioDoDia;

/** De que leitura veio `historico` (sem mudança, os cortes já calculados continuam valendo). */
let historicoDe: Tudo | null = null;

/** Confere o histórico e as publicações se o cache venceu (o mesmo prazo dos descartes). Falha no D1 = segue com o que tinha. */
export async function sincronizarDetalhes(db: D1Database | null | undefined, agora: number, forcar = false): Promise<void> {
  if (!db || (!forcar && agora - historicoEm < DESCARTES_TTL_MS)) return;
  try {
    const t = await lerTudo(db);
    if (t !== historicoDe) {
      historico = t.linhas;
      publicacoes = t.pubs ?? [];
      publicado = t.pubs?.length ? t.pubs[t.pubs.length - 1] : null;
      porCorte = new Map();
      historicoDe = t;
    }
    historicoEm = agora;
  } catch {
    /* sem a tabela (migração pendente) ou D1 fora */
  }
}

/**
 * O marcador antigo de cada foto do jogo (o rótulo do lugar na wiki). O admin Detalhes já sugeriu esse ponto como
 * lugar do primeiro detalhe e o Enter o gravava: um detalhe com exatamente esse lugar não aponta para o que a mira
 * mostra (muitas vezes cai fora da área jogável). O jogo ignora esses detalhes até o dono corrigir.
 */
let marcadores = new Map<string, { x: number; y: number }>();
export function definirMarcadores(m: Map<string, { x: number; y: number }>) {
  marcadores = m;
  porCorte = new Map();
}
/** Até esta distância da câmera (px do minimapa de 1024) o detalhe é tido como salvo em cima dela. */
export const PERTO_DA_CAMERA = 10;
/**
 * Também fica de fora o detalhe salvo em cima da CÂMERA da foto: o "Sugerir lugar" do admin parava na primeira
 * "parede" e, com a câmera fora da área jogável, gravava o detalhe a 2 px dela.
 */
export function noMarcador(foto: string, x: number, y: number): boolean {
  const m = marcadores.get(foto);
  if (m && Math.abs(m.x - x) < 0.0005 && Math.abs(m.y - y) < 0.0005) return true;
  const cam = camerasAte(historicoCameras(), Infinity).get(foto);
  return !!cam && Math.hypot(cam.x - x, cam.y - y) * 1024 <= PERTO_DA_CAMERA;
}

/**
 * Os detalhes marcados ('ok') ANTES de `corte`, por foto. `cru` (admin): sem tirar os que estão no marcador antigo. No jogo o corte é a última publicação
 * (`corteDetalhes`); a partida guarda o detalhe no item, então não muda no meio.
 */
export function detalhesAte(corte: number, linhas: Linha[] = historico, cru = false): Map<string, DetalheJogo[]> {
  const out = new Map<string, DetalheJogo[]>();
  for (const [foto, lista] of ultimosDetalhes(linhas.filter((l) => l.at < corte))) {
    const ok = lista.flatMap((d) =>
      d.estado === 'ok' && d.fx !== null && d.fy !== null && d.x !== null && d.y !== null && (cru || !noMarcador(foto, d.x, d.y)) ? [{ fx: d.fx, fy: d.fy, x: d.x, y: d.y }] : [],
    );
    if (ok.length) out.set(foto, ok);
  }
  return out;
}

/** Para testes: esquece o cache dos detalhes do jogo (ou põe um histórico no lugar). */
export function zerarCacheDetalhes(linhas: Linha[] = [], pub: number | number[] | null = null) {
  historico = linhas;
  historicoDe = null;
  tudo = null;
  publicado = Array.isArray(pub) ? (pub.length ? Math.max(...pub) : null) : pub;
  publicacoes = pub === null ? [] : Array.isArray(pub) ? [...pub].sort((a, b) => a - b) : [pub];
  porCorte = new Map();
  historicoEm = linhas.length ? Infinity : -Infinity;
}

// ---------------------------------------------------------------- detalhe nas rodadas de zoom 3,5×

/** A partir deste zoom a rodada vale pelo detalhe (Difícil, Extrema, diária e semanal). */
export const ZOOM_COM_DETALHE = 3.5;

/** A última publicação feita ANTES de `t` (0 = nenhuma: nada valia ainda). */
export function publicacaoAntesDe(t: number): number {
  let ult = 0;
  for (const p of publicacoes) if (p < t) ult = p;
  return ult;
}

/** Os detalhes que estavam no ar no momento `t` (publicados antes dele), por foto. */
export function detalhesNoArEm(t: number): Map<string, DetalheJogo[]> {
  const corte = publicacaoAntesDe(t);
  let m = porCorte.get(corte);
  if (!m) {
    m = corte ? detalhesAte(corte) : new Map();
    if (porCorte.size > 50) porCorte.clear();
    porCorte.set(corte, m);
  }
  return m;
}

/**
 * A foto como rodada de DETALHE: sorteia (pelo sal, sempre igual) um dos detalhes que estavam no ar em
 * `t`, e o lugar certo passa a ser o do detalhe; `foco` é o centro do recorte (o próprio detalhe, como na
 * mira do admin: o site põe um ponto nele) e `det` o mesmo ponto, para mostrar na foto inteira depois. Foto sem detalhe no ar
 * volta como veio: recorte sorteado, valendo a câmera.
 */
export function comDetalhe(l: LocalFoto, sal: string, t: number): LocalFoto {
  const ds = detalhesNoArEm(t).get(l.id);
  if (!ds?.length) return l;
  const rand = prng(hashString(`detalhe|${sal}|${l.id}`));
  const d = ds[Math.floor(rand() * ds.length)];
  return { ...l, x: d.x, y: d.y, det: [d.fx, d.fy], foco: [d.fx, d.fy] };
}

// ---------------------------------------------------------------- sorteio só de fotos com detalhe

/**
 * Dia em que o sorteio dos modos de zoom 3,5× passou a ser só de fotos com detalhe. Nesse dia o
 * dono pediu para trocar a diária já em andamento: vale o publicado até `PRIMEIRO_CORTE`.
 */
const PRIMEIRO_DIA_SO_DETALHE = '2026-12-11';
const PRIMEIRO_CORTE = Date.parse('2026-12-11T15:40:00Z');

/**
 * De `fotos`, só as que tinham detalhe publicado antes de o dia `date` começar (o que o dono
 * publica hoje entra no sorteio de amanhã, e o sorteio do dia não muda no meio). Com menos de
 * `min` fotos assim, o sorteio fica com todas.
 */
export function soComDetalhe<T extends { id: string }>(fotos: T[], date: string, min: number): T[] {
  const m = detalhesNoArEm(date === PRIMEIRO_DIA_SO_DETALHE ? PRIMEIRO_CORTE : Date.parse(`${date}T03:00:00Z`));
  const com = fotos.filter((f) => m.has(f.id));
  return com.length >= min ? com : fotos;
}
