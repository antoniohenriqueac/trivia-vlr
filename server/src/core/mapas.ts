import type { D1Database } from '@cloudflare/workers-types';
import dadosJson from '../../data/mapas.json';
import { addDays, hashString } from '../../../src/game/daily';
import {
  VISTAS_MAX,
  codigoFoto,
  locaisDaVariante,
  prng,
  rodadasAleatorias,
  rodadasDoDia,
  RODADAS_MAPAS,
  type DadosMapas,
  type FotoCandidata,
  type Local,
  type LocalCallout,
  type LocalFoto,
  type Variante,
  aplicarCameras,
  fotosDoDiario,
} from '../../../src/game/mapas';
import { saltFor, type Calendar } from './calendar';
import { camerasAte, historicoCameras, inicioDoDiaBRT, sincronizarCameras } from './cameras';
import { todayBRT } from './dates';

/**
 * Gabarito do modo Mapas: posições de cada foto/callout e o nome neutro de cada foto.
 * Vive SÓ no Worker (server/data/mapas.json, gerado por scripts/mapas/gerar-runtime.mjs);
 * o site recebe uma rodada por vez e a posição só depois do palpite.
 */
const brutos = dadosJson as unknown as DadosMapas;
/** Posições originais (marcador do callout na wiki), para voltar quando uma câmera é apagada. */
const originais = new Map(brutos.fotos.map((f) => [f.id, { x: f.x, y: f.y }]));
/**
 * Os dados do modo. As fotos são ajustadas NO LUGAR para as câmeras que valem hoje
 * (`prepararCameras`), então `fotoById`, os modos livres e o 1x1 já usam a câmera.
 */
export const dadosMapas: DadosMapas = brutos;

/** As fotos com as câmeras que valiam no começo do dia `date` (cópias; o diário usa estas). */
export function fotosNoDia(date: string): LocalFoto[] {
  return aplicarCameras(
    brutos.fotos.map((f) => ({ ...f, ...originais.get(f.id)!, camera: undefined })),
    camerasAte(historicoCameras(), inicioDoDiaBRT(date)),
  ).map(({ camera, ...f }) => (camera ? { ...f, camera } : f));
}

let aplicado: { hist: unknown; dia: string } | null = null;
/** Relê as câmeras do D1 (com cache) e ajusta as fotos para as de hoje. Chame antes de usar posições. */
export async function prepararCameras(db: D1Database | null | undefined, agora: Date) {
  await sincronizarCameras(db, agora.getTime());
  const dia = todayBRT(agora);
  const hist = historicoCameras();
  if (aplicado && aplicado.hist === hist && aplicado.dia === dia) return;
  const hoje = new Map(fotosNoDia(dia).map((f) => [f.id, f]));
  for (const f of brutos.fotos) {
    const h = hoje.get(f.id)!;
    f.x = h.x;
    f.y = h.y;
    if (h.camera) f.camera = true;
    else delete f.camera;
  }
  aplicado = { hist, dia };
}
const porId = new Map<string, Local>([...dadosMapas.fotos, ...dadosMapas.callouts].map((l) => [l.id, l]));
/** Ids dos mapas (o que vale como "mapa escolhido" na Extrema). */
export const idsMapas: readonly string[] = dadosMapas.mapas.map((m) => m.id);
export const localById = (id: string) => porId.get(id);
/**
 * Fotos e callouts dividem ids (o mesmo lugar pode ter foto E callout), e `localById` devolve o
 * callout nesses casos. Quem mistura os dois tipos (o duelo) procura por tipo.
 */
const fotoPorId = new Map<string, LocalFoto>(dadosMapas.fotos.map((l) => [l.id, l]));
const calloutPorId = new Map<string, LocalCallout>(dadosMapas.callouts.map((l) => [l.id, l]));
export const fotoById = (id: string) => fotoPorId.get(id);

/**
 * Fotos novas (da wiki, sem marcador no mapa) que AINDA NÃO estão no jogo: só a ferramenta de
 * marcação (#/detalhes, do dono) as vê. Nenhum sorteio lê esta lista.
 */
export const candidatasMapas: readonly FotoCandidata[] = brutos.candidatas ?? [];
const candidataPorId = new Map<string, FotoCandidata>(candidatasMapas.map((f) => [f.id, f]));
export const candidataById = (id: string) => candidataPorId.get(id);
export const calloutById = (id: string) => calloutPorId.get(id);

/** As 5 fotos da diária de mapas (com o sal secreto do calendário a partir de `cal.since`, como as outras diárias). */
export function mapasDoDiaServer(date: string, cal: Calendar | null | undefined): LocalFoto[] {
  const salt = saltFor(date, cal);
  return rodadasDoDia(salt ? `${date}|${salt}` : date, fotosDoDiario(fotosNoDia(date)));
}

/** Ids das fotos das diárias de ontem e hoje (os modos livres e o 1x1 não devem estragá-las). */
export function fotosDasDiarias(today: string, cal: Calendar | null | undefined, ate = 0): string[] {
  const out: string[] = [];
  for (let d = -1; d <= ate; d++) out.push(...mapasDoDiaServer(addDays(today, d), cal).map((f) => f.id));
  return out;
}

/** Código hex do nome neutro da foto → id do local (para a lista de fotos já vistas que o cliente manda). */
const porCodigo = new Map<string, string>(dadosMapas.fotos.map((f) => [codigoFoto(f.foto) ?? '', f.id]));

/** Lê a lista de fotos vistas do cliente (códigos hex); ignora lixo e corta no máximo. */
export function lerVistas(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const v of raw.slice(-VISTAS_MAX)) {
    const id = typeof v === 'string' ? porCodigo.get(v) : undefined;
    if (id) out.push(id);
  }
  return out;
}

/**
 * Partida do solo / do chat: sorteada pela semente assinada + sal (o cliente não escolhe nem prevê).
 * `vistas` (ids): fotos que o jogador já viu, evitadas como as diárias. O cliente manda a MESMA lista
 * em toda chamada da partida, então o sorteio é reprodutível.
 */
export function mapasLivre(
  seed: string,
  cal: Calendar,
  issued: string,
  variante: Variante,
  n = RODADAS_MAPAS,
  oculto = false,
  vistas: string[] = [],
  /** Só estes mapas (Mapas no chat); vazio = todos. Já validado com `lerMapasFiltro`. */
  mapas: string[] = [],
): Local[] {
  const evitar = variante === 'foto' ? [...fotosDasDiarias(issued, cal), ...vistas] : [];
  // `oculto` (Extrema) e o filtro de mapas entram no sorteio: a mesma semente com outro pedido sorteia outras fotos.
  const filtro = mapas.length && mapas.length < idsMapas.length ? `|mapas:${mapas.join(',')}` : '';
  const rand = prng(hashString(`mapas-livre|${cal.salt}|${seed}|${variante}${oculto ? '|oculto' : ''}${filtro}`));
  const todos = locaisDaVariante(dadosMapas, variante);
  const locais = filtro ? todos.filter((l) => mapas.includes(l.mapa)) : todos;
  return rodadasAleatorias(locais, n, evitar, rand);
}

/**
 * Filtro de mapas que o cliente manda: ids válidos, sem repetição, em ordem fixa.
 * Ausente/vazio = todos ([]). Algo inválido = null (o pedido é recusado).
 */
export function lerMapasFiltro(raw: unknown): string[] | null {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > idsMapas.length * 2 || !raw.every((x) => typeof x === 'string' && idsMapas.includes(x))) return null;
  return idsMapas.filter((id) => raw.includes(id));
}

/** Primeira semana do desafio semanal (segunda-feira). */
export const SEMANAL_INICIO = '2026-11-30';

/** As 5 fotos do desafio semanal (`semana` = segunda-feira). Chave diferente da do diário. */
export function mapasDaSemana(semana: string, cal: Calendar | null | undefined): LocalFoto[] {
  const salt = saltFor(semana, cal);
  // Posições do começo da semana: marcar uma câmera no meio da semana não muda o desafio em andamento.
  return rodadasDoDia(`semanal|${semana}${salt ? `|${salt}` : ''}`, fotosNoDia(semana));
}
