import type { D1Database } from '@cloudflare/workers-types';
import detalheJson from '../../data/flash-detalhe.json';
import { LAUNCH_DATE, addDays, daysBetween, pickDaily } from '../../../src/game/daily';
import {
  CARTAS_COM_BONUS,
  CARTAS_FLASH,
  MAX_OLHADAS,
  NIVEIS_FLASH,
  OLHADAS_FLASH,
  PULAR,
  fimDaCarta,
  lerJogadasFlash,
  lerRegioesFlash,
  recorteFlash,
  totalFlash,
  type CartaFlashView,
  type FlashView,
  type JogadasFlash,
  type StatsCartaFlash,
} from '../../../src/game/flash';
import { codigoFoto, semanaDe } from '../../../src/game/mapas';
import { saltFor, type Calendar } from './calendar';
import { historicoCameras } from './cameras';
import { fotosDaComunidade } from './comunidade';
import { historicoDescartes } from './detalhes';
import { fotosParaFlash, idsMapas, mapasDaSemana, mapasDoDiaServer, regioesDoMapa, type FotoFlash } from './mapas';

/**
 * Flash no servidor: as 5 fotos do dia, o estado da partida a partir das jogadas e as
 * estatísticas de como todo mundo foi. O site nunca recebe o mapa de uma carta em jogo.
 */

/** Mapa de detalhe de cada foto (scripts/flash/gerar-detalhe.py), pelo código do nome neutro. */
const detalhe = detalheJson as Record<string, string>;

/**
 * Os dias são sorteados em blocos: dentro de um bloco, nenhuma foto sai duas vezes. Cada dia do
 * bloco depende dos anteriores, então o bloco é curto para o cálculo ser barato.
 */
const BLOCO = 14;

/**
 * Do dia em que o bônus da região entrou em diante, as duas últimas cartas (as do bônus) são sempre de
 * fotos com região conhecida. Os dias anteriores ficam como foram sorteados.
 */
export const BONUS_INICIO = '2026-12-17';

let memo: { cam: unknown; desc: unknown; com: unknown; dias: Map<string, FotoFlash[]> } | null = null;

/** Fotos que o Flash não usa no dia: as do diário de mapas (ontem e hoje) e as do desafio semanal, que esconde o mapa. */
function reservadas(date: string, cal: Calendar | null | undefined): Set<string> {
  return new Set([
    ...mapasDoDiaServer(addDays(date, -1), cal).map((f) => f.id),
    ...mapasDoDiaServer(date, cal).map((f) => f.id),
    ...mapasDaSemana(semanaDe(date), cal).map((f) => f.id),
  ]);
}

/** As 5 fotos do Flash do dia, de mapas diferentes, na ordem das cartas (com o sal secreto do calendário). */
export function flashDoDia(date: string, cal: Calendar | null | undefined): FotoFlash[] {
  const [cam, desc, com] = [historicoCameras(), historicoDescartes(), fotosDaComunidade()];
  if (!memo || memo.cam !== cam || memo.desc !== desc || memo.com !== com) memo = { cam, desc, com, dias: new Map() };
  const chave = (d: string) => `${d}|${saltFor(d, cal) ?? ''}`;
  const pronto = memo.dias.get(chave(date));
  if (pronto) return pronto;
  if (memo.dias.size > 200) memo.dias.clear();
  const n = Math.max(0, daysBetween(LAUNCH_DATE, date));
  const usadas = new Set<string>();
  let doDia: FotoFlash[] = [];
  for (let d = addDays(date, -(n % BLOCO)); d <= date; d = addDays(d, 1)) {
    const fora = reservadas(d, cal);
    const todas = fotosParaFlash(d);
    const livres = todas.filter((f) => !usadas.has(f.id) && !fora.has(f.id));
    const porId = new Map(todas.map((f) => [f.id, f]));
    const salt = saltFor(d, cal);
    const sortear = (chave: string, fotos: FotoFlash[], n: number) =>
      pickDaily(`${chave}|${d}${salt ? `|${salt}` : ''}`, fotos.map((f) => ({ id: f.id, categoryId: f.mapa })), n).map((x) => porId.get(x.id)!);
    if (d < BONUS_INICIO) doDia = sortear('flash', livres, CARTAS_FLASH);
    else {
      // Primeiro as cartas do bônus (fotos com região), depois as outras, de mapas que ainda não saíram.
      const doBonus = sortear('flash-bonus', livres.filter((f) => f.regiao), CARTAS_COM_BONUS.length);
      const mapasDoBonus = new Set(doBonus.map((f) => f.mapa));
      const outras = sortear('flash', livres.filter((f) => !mapasDoBonus.has(f.mapa)), CARTAS_FLASH - doBonus.length);
      doDia = [...outras, ...doBonus];
    }
    for (const f of doDia) usadas.add(f.id);
    memo.dias.set(chave(d), doDia);
  }
  return doDia;
}

/** O pedaço da foto que a carta `i` do dia mostra. */
export const recorteDaCarta = (f: FotoFlash, i: number, date: string) =>
  recorteFlash(f.foto, NIVEIS_FLASH[i].zoom, `${date}|${i}`, detalhe[codigoFoto(f.foto) ?? '']);

export type FlashChecked = { ok: true; view: FlashView; jogadas: JogadasFlash } | { ok: false; error: string };

/**
 * Estado da partida a partir das jogadas e das respostas do bônus. Foto só da carta em jogo e das
 * terminadas; mapa só das terminadas; nome do lugar e região certa só depois do bônus respondido.
 */
export function flashState(fotos: FotoFlash[], date: string, raw: unknown, rawRegioes?: unknown): FlashChecked {
  const mapas = fotos.map((f) => f.mapa);
  const jogadas = lerJogadasFlash(raw, mapas, idsMapas);
  if (typeof jogadas === 'string') return { ok: false, error: jogadas };
  const regioes = lerRegioesFlash(rawRegioes);
  if (typeof regioes === 'string') return { ok: false, error: regioes };
  const fins = fotos.map((f, i) => fimDaCarta(jogadas[i] ?? [], f.mapa));
  const atual = fins.findIndex((x) => !x.done);
  // Bônus: só nas cartas dele, com o mapa acertado e foto de região conhecida.
  const temBonus = fotos.map((f, i) => CARTAS_COM_BONUS.includes(i) && fins[i].won && !!f.regiao);
  for (let i = 0; i < regioes.length; i++) {
    if (!regioes[i]) continue;
    if (!temBonus[i]) return { ok: false, error: 'esta carta não tem bônus para responder' };
    if (!regioesDoMapa(fotos[i].mapa).includes(regioes[i])) return { ok: false, error: 'este mapa não tem essa parte' };
  }
  const resposta = (i: number) => regioes[i] || undefined;
  const cartas = fotos.map((f, i): CartaFlashView => {
    const fim = fins[i];
    const visivel = fim.done || i === atual;
    return {
      nivel: NIVEIS_FLASH[i].nome,
      zoom: NIVEIS_FLASH[i].zoom,
      jogadas: jogadas[i] ?? [],
      done: fim.done,
      won: fim.won,
      ...(visivel ? { foto: f.foto, recorte: recorteDaCarta(f, i, date) } : {}),
      // O nome do lugar entrega a região: com bônus na carta, só sai depois da resposta.
      ...(fim.done ? { mapa: f.mapa, ...(f.nome && (!temBonus[i] || resposta(i)) ? { nome: f.nome } : {}), ...(f.autor ? { autor: f.autor } : {}) } : {}),
      ...(temBonus[i]
        ? { bonus: { opcoes: regioesDoMapa(f.mapa), ...(resposta(i) ? { resposta: resposta(i), certa: f.regiao, ok: resposta(i) === f.regiao } : {}) } }
        : {}),
    };
  });
  const total = totalFlash(fins.filter((x) => x.done));
  const estrelas = cartas.filter((c) => c.bonus?.ok).length;
  const pendente = cartas.findIndex((c) => c.bonus && !c.bonus.resposta);
  return { ok: true, jogadas, view: { olhadas: [...OLHADAS_FLASH], cartas, atual, done: atual === -1, ...total, estrelas, pendente } };
}

// ---------------------------------------------------------------- estatísticas (flash_tally)

/** A linha "o dia inteiro" de flash_tally. */
const CARTA_DIA = CARTAS_FLASH;
/** A linha do bônus da carta `i` (chaves 'r1' = acertou a região, 'r0' = errou). */
const cartaBonus = (i: number) => 10 + i;
/** Chave do dia: olhadas gastas e estrelas ("e7s1"). As linhas de antes do bônus são só "e7" (0 estrelas). */
const CHAVE_DIA = /^e(\d+)(?:s(\d+))?$/;

/**
 * Conta a carta `i` (terminada) de quem jogou, os bônus já respondidos e, com o dia fechado (todas as
 * cartas e nenhum bônus esperando), o dia. Cada pessoa (`who`) entra uma vez em cada um.
 */
export async function contarFlash(db: D1Database, date: string, view: FlashView, i: number, who: string): Promise<boolean> {
  const up = 'INSERT INTO flash_tally (date, carta, chave, n) VALUES (?, ?, ?, 1) ON CONFLICT (date, carta, chave) DO UPDATE SET n = n + 1';
  const visto = 'INSERT OR IGNORE INTO flash_seen (date, carta, who) VALUES (?, ?, ?)';
  const contar = async (carta: number, chaves: string[]) => {
    if (await db.prepare('SELECT 1 AS x FROM flash_seen WHERE date = ? AND carta = ? AND who = ?').bind(date, carta, who).first()) return false;
    await db.batch([db.prepare(visto).bind(date, carta, who), ...chaves.map((k) => db.prepare(up).bind(date, carta, k))]);
    return true;
  };
  let contou = false;
  const c = view.cartas[i];
  if (c?.done && c.mapa) {
    const errados = c.jogadas.filter((j) => j !== PULAR && j !== c.mapa).map((j) => `m:${j}`);
    contou = await contar(i, [c.won ? String(c.jogadas.length) : 'x', ...errados]);
  }
  for (const [k, carta] of view.cartas.entries()) {
    if (carta.bonus?.resposta) contou = (await contar(cartaBonus(k), [carta.bonus.ok ? 'r1' : 'r0'])) || contou;
  }
  if (view.done && view.pendente === -1) contou = (await contar(CARTA_DIA, [`e${view.erros}s${view.estrelas}`])) || contou;
  return contou;
}

/** Junta as estatísticas do dia nas cartas terminadas e, com o dia terminado, no total. */
export async function comStatsFlash(db: D1Database, date: string, view: FlashView): Promise<FlashView> {
  if (!view.cartas.some((c) => c.done)) return view;
  const rows = await db.prepare('SELECT carta, chave, n FROM flash_tally WHERE date = ?').bind(date).all<{ carta: number; chave: string; n: number }>();
  const porCarta = new Map<number, Map<string, number>>();
  for (const r of rows.results ?? []) {
    const m = porCarta.get(r.carta) ?? new Map<string, number>();
    m.set(r.chave, Number(r.n));
    porCarta.set(r.carta, m);
  }
  const statsDe = (i: number, comRegiao: boolean): StatsCartaFlash => {
    const m = porCarta.get(i) ?? new Map<string, number>();
    const olhadas = Array.from({ length: MAX_OLHADAS }, (_, k) => m.get(String(k + 1)) ?? 0);
    const x = m.get('x') ?? 0;
    const enganos = [...m]
      .filter(([k]) => k.startsWith('m:'))
      .map(([k, n]): [string, number] => [k.slice(2), n])
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 3);
    const b = porCarta.get(cartaBonus(i));
    const ok = b?.get('r1') ?? 0;
    return { n: olhadas.reduce((a, q) => a + q, x), olhadas, x, enganos, ...(comRegiao ? { regiao: { n: ok + (b?.get('r0') ?? 0), ok } } : {}) };
  };
  // A estatística da região só aparece para quem já respondeu o bônus.
  const out: FlashView = { ...view, cartas: view.cartas.map((c, i) => (c.done ? { ...c, stats: statsDe(i, !!c.bonus?.resposta) } : c)) };
  if (view.done && view.pendente === -1) {
    let n = 0;
    let piores = 0;
    for (const [chave, q] of porCarta.get(CARTA_DIA) ?? []) {
      const m = CHAVE_DIA.exec(chave);
      if (!m) continue;
      const [erros, estrelas] = [Number(m[1]), Number(m[2] ?? 0)];
      n += q;
      if (erros > view.erros || (erros === view.erros && estrelas < view.estrelas)) piores += q;
    }
    out.dia = { n, piores };
  }
  return out;
}
