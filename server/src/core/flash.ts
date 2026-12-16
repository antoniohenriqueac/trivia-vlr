import type { D1Database } from '@cloudflare/workers-types';
import detalheJson from '../../data/flash-detalhe.json';
import { LAUNCH_DATE, addDays, daysBetween, pickDaily } from '../../../src/game/daily';
import {
  CARTAS_FLASH,
  ERROS_MAX_FLASH,
  MAX_OLHADAS,
  NIVEIS_FLASH,
  OLHADAS_FLASH,
  PULAR,
  fimDaCarta,
  lerJogadasFlash,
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
import { fotosParaFlash, idsMapas, mapasDaSemana, mapasDoDiaServer, type FotoFlash } from './mapas';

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
    doDia = pickDaily(
      `flash|${d}${salt ? `|${salt}` : ''}`,
      livres.map((f) => ({ id: f.id, categoryId: f.mapa })),
      CARTAS_FLASH,
    ).map((x) => porId.get(x.id)!);
    for (const f of doDia) usadas.add(f.id);
    memo.dias.set(chave(d), doDia);
  }
  return doDia;
}

/** O pedaço da foto que a carta `i` do dia mostra. */
export const recorteDaCarta = (f: FotoFlash, i: number, date: string) =>
  recorteFlash(f.foto, NIVEIS_FLASH[i].zoom, `${date}|${i}`, detalhe[codigoFoto(f.foto) ?? '']);

export type FlashChecked = { ok: true; view: FlashView; jogadas: JogadasFlash } | { ok: false; error: string };

/** Estado da partida a partir das jogadas. Foto só da carta em jogo e das terminadas; mapa só das terminadas. */
export function flashState(fotos: FotoFlash[], date: string, raw: unknown): FlashChecked {
  const mapas = fotos.map((f) => f.mapa);
  const jogadas = lerJogadasFlash(raw, mapas, idsMapas);
  if (typeof jogadas === 'string') return { ok: false, error: jogadas };
  const fins = fotos.map((f, i) => fimDaCarta(jogadas[i] ?? [], f.mapa));
  const atual = fins.findIndex((x) => !x.done);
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
      ...(fim.done ? { mapa: f.mapa, ...(f.nome ? { nome: f.nome } : {}), ...(f.autor ? { autor: f.autor } : {}) } : {}),
    };
  });
  const total = totalFlash(fins.filter((x) => x.done));
  return { ok: true, jogadas, view: { olhadas: [...OLHADAS_FLASH], cartas, atual, done: atual === -1, ...total } };
}

// ---------------------------------------------------------------- estatísticas (flash_tally)

/** A linha "o dia inteiro" de flash_tally. */
const CARTA_DIA = CARTAS_FLASH;

/**
 * Conta a carta `i` (terminada) de quem jogou; com o dia terminado, conta também o dia.
 * Cada pessoa (`who`) entra uma vez por carta e por dia. Devolve se algo foi contado.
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
  if (view.done) contou = (await contar(CARTA_DIA, [`e${view.erros}`])) || contou;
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
  const statsDe = (i: number): StatsCartaFlash => {
    const m = porCarta.get(i) ?? new Map<string, number>();
    const olhadas = Array.from({ length: MAX_OLHADAS }, (_, k) => m.get(String(k + 1)) ?? 0);
    const x = m.get('x') ?? 0;
    const enganos = [...m]
      .filter(([k]) => k.startsWith('m:'))
      .map(([k, n]): [string, number] => [k.slice(2), n])
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 3);
    return { n: olhadas.reduce((a, b) => a + b, x), olhadas, x, enganos };
  };
  const out: FlashView = { ...view, cartas: view.cartas.map((c, i) => (c.done ? { ...c, stats: statsDe(i) } : c)) };
  if (view.done) {
    const m = porCarta.get(CARTA_DIA) ?? new Map<string, number>();
    let n = 0;
    let piores = 0;
    for (let e = 0; e <= ERROS_MAX_FLASH; e++) {
      const q = m.get(`e${e}`) ?? 0;
      n += q;
      if (e > view.erros) piores += q;
    }
    out.dia = { n, piores };
  }
  return out;
}
