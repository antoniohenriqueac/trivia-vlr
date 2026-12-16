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
import { comDetalhe, definirMarcadores, soComDetalhe, descartadasAte, historicoDescartes, sincronizarDescartes, sincronizarDetalhes } from './detalhes';
import { todayBRT } from './dates';
import { fotosDaComunidade, sincronizarComunidade } from './comunidade';
import { MIN_FOTOS_CAMERA_DIARIO } from '../../../src/game/mapas';
import { REGIOES_FLASH, regiaoDoNome } from '../../../src/game/flash';

/**
 * Gabarito do modo Mapas: posições de cada foto/callout e o nome neutro de cada foto.
 * Vive SÓ no Worker (server/data/mapas.json, gerado por scripts/mapas/gerar-runtime.mjs);
 * o site recebe uma rodada por vez e a posição só depois do palpite.
 */
const brutos = dadosJson as unknown as DadosMapas;
/** Posições originais (marcador do callout na wiki), para voltar quando uma câmera é apagada. */
const originais = new Map(brutos.fotos.map((f) => [f.id, { x: f.x, y: f.y }]));
definirMarcadores(originais);
/** As fotos de sempre (as 294 da wiki com marcador). `brutos.fotos` também ganha as fotos novas que valem hoje. */
const base: LocalFoto[] = [...brutos.fotos];
const baseIds = new Set(base.map((f) => f.id));
/** true = é uma das fotos de sempre (não uma foto nova). */
export const fotoBaseById = (id: string) => baseIds.has(id);
/** As fotos novas: as da wiki (fixas, do JSON) e, depois delas, as enviadas por jogadores e aprovadas (ver `aplicarComunidade`). */
const candidatasLista: FotoCandidata[] = [...(brutos.candidatas ?? [])];
const candidatasFixas = candidatasLista.length;

/** Callout mais perto de um ponto, no mesmo mapa: dá o nome de lugar a uma foto nova (o título da wiki não serve). */
function calloutMaisPerto(mapa: string, p: { x: number; y: number }): LocalCallout | undefined {
  let melhor: LocalCallout | undefined;
  let d2 = Infinity;
  for (const c of brutos.callouts) {
    if (c.mapa !== mapa) continue;
    const d = (c.x - p.x) ** 2 + (c.y - p.y) ** 2;
    if (d < d2) [melhor, d2] = [c, d];
  }
  return melhor;
}

/** Foto nova como foto do jogo: vale a câmera marcada; o nome é o do callout mais perto dela. */
function candidataComoFoto(c: FotoCandidata, camera: { x: number; y: number }): LocalFoto {
  const perto = calloutMaisPerto(c.mapa, camera);
  return { id: c.id, mapa: c.mapa, nome: perto?.nome ?? c.nome, ...(perto?.nomePt ? { nomePt: perto.nomePt } : {}), site: 0, foto: c.foto, x: camera.x, y: camera.y, camera: true, ...(c.autor ? { autor: c.autor } : {}) };
}

/**
 * Fotos novas que valem no dia `date`: as que tinham câmera marcada antes de o dia começar e não
 * estavam descartadas. Marcar (ou descartar) hoje só muda o jogo a partir de amanhã.
 */
export function candidatasNoDia(date: string): LocalFoto[] {
  const corte = inicioDoDiaBRT(date);
  const cameras = camerasAte(historicoCameras(), corte);
  const fora = descartadasAte(historicoDescartes(), corte);
  return candidatasLista.filter((c) => cameras.has(c.id) && !fora.has(c.id)).map((c) => candidataComoFoto(c, cameras.get(c.id)!));
}
/**
 * Os dados do modo. As fotos são ajustadas NO LUGAR para as câmeras que valem hoje
 * (`prepararCameras`), então `fotoById`, os modos livres e o 1x1 já usam a câmera.
 */
export const dadosMapas: DadosMapas = brutos;

/**
 * As fotos com as câmeras que valiam no começo do dia `date` (cópias; o diário usa estas).
 * Foto do jogo descartada pelo dono (ex.: versão antiga do mapa) sai a partir do dia seguinte ao descarte.
 */
export function fotosNoDia(date: string): LocalFoto[] {
  const fora = descartadasAte(historicoDescartes(), inicioDoDiaBRT(date));
  return [
    ...aplicarCameras(
      base.filter((f) => !fora.has(f.id)).map((f) => ({ ...f, ...originais.get(f.id)!, camera: undefined })),
      camerasAte(historicoCameras(), inicioDoDiaBRT(date)),
    ).map(({ camera, ...f }) => (camera ? { ...f, camera } : f)),
    ...candidatasNoDia(date),
  ];
}

/** Foto como o Flash precisa: o mapa é o gabarito; a posição não entra. */
export interface FotoFlash {
  id: string;
  mapa: string;
  foto: string;
  /** Nome do lugar (pt-BR); as fotos novas ainda sem câmera não têm. */
  nome?: string;
  /** Parte do mapa (id de REGIOES_FLASH), tirada do nome oficial do lugar; sem nome, não tem. */
  regiao?: string;
  autor?: string;
}

/**
 * As fotos que o Flash pode sortear no dia `date`: as do jogo (como em `fotosNoDia`) e também as fotos
 * novas da wiki que ainda não têm câmera marcada, porque no Flash só importa de que mapa a foto é.
 * Foto descartada pelo dono fica de fora a partir do dia seguinte ao descarte.
 */
export function fotosParaFlash(date: string): FotoFlash[] {
  const doJogo = fotosNoDia(date);
  const ids = new Set(doJogo.map((f) => f.id));
  const fora = descartadasAte(historicoDescartes(), inicioDoDiaBRT(date));
  return [
    ...doJogo.map((f): FotoFlash => {
      const regiao = regiaoDoNome(f.nome);
      return { id: f.id, mapa: f.mapa, foto: f.foto, nome: f.nomePt?.trim() || f.nome, ...(regiao ? { regiao } : {}), ...(f.autor ? { autor: f.autor } : {}) };
    }),
    ...candidatasLista
      .slice(0, candidatasFixas)
      .filter((c) => !ids.has(c.id) && !fora.has(c.id))
      .map((c): FotoFlash => ({ id: c.id, mapa: c.mapa, foto: c.foto })),
  ];
}

/** As partes que um mapa tem (ids de REGIOES_FLASH, na ordem delas), pelos nomes oficiais dos callouts. */
export function regioesDoMapa(mapa: string): string[] {
  const tem = new Set(brutos.callouts.filter((c) => c.mapa === mapa).map((c) => regiaoDoNome(c.nome)));
  return REGIOES_FLASH.filter((r) => tem.has(r.id)).map((r) => r.id);
}

/**
 * Troca as fotos da comunidade (aprovadas pelo dono) na lista de fotos novas. Uma foto aprovada
 * não sai mais da lista (tirar do jogo é o descarte), então as partidas antigas continuam abrindo.
 */
let comunidadeAplicada: readonly FotoCandidata[] | null = null;
function aplicarComunidade(lista: readonly FotoCandidata[]) {
  for (const c of candidatasLista.slice(candidatasFixas)) candidataPorId.delete(c.id);
  candidatasLista.length = candidatasFixas;
  // Um id que bata com uma foto que já existe (não deve acontecer) fica de fora.
  for (const c of lista) {
    if (baseIds.has(c.id) || candidataPorId.has(c.id) || !idsMapas.includes(c.mapa)) continue;
    candidatasLista.push(c);
    candidataPorId.set(c.id, c);
    const codigo = codigoFoto(c.foto);
    if (codigo) porCodigo.set(codigo, c.id);
  }
  comunidadeAplicada = lista;
}

let aplicado: { hist: unknown; desc: unknown; com: unknown; dia: string } | null = null;
/** Relê as câmeras do D1 (com cache) e ajusta as fotos para as de hoje. Chame antes de usar posições. */
export async function prepararCameras(db: D1Database | null | undefined, agora: Date) {
  await sincronizarCameras(db, agora.getTime());
  await sincronizarDescartes(db, agora.getTime());
  await sincronizarDetalhes(db, agora.getTime());
  await sincronizarComunidade(db, agora.getTime());
  const com = fotosDaComunidade();
  if (com !== comunidadeAplicada) aplicarComunidade(com);
  const dia = todayBRT(agora);
  const hist = historicoCameras();
  const desc = historicoDescartes();
  if (aplicado && aplicado.hist === hist && aplicado.desc === desc && aplicado.com === com && aplicado.dia === dia) return;
  const doDia = fotosNoDia(dia);
  const hoje = new Map(doDia.map((f) => [f.id, f]));
  for (const f of base) {
    const h = hoje.get(f.id);
    if (!h) continue; // descartada
    f.x = h.x;
    f.y = h.y;
    if (h.camera) f.camera = true;
    else delete f.camera;
  }
  // As fotos novas que valem hoje entram na lista do jogo (modos livres, 1x1, duelo).
  const novas = doDia.filter((f) => !baseIds.has(f.id));
  brutos.fotos.length = 0;
  brutos.fotos.push(...base.filter((f) => hoje.has(f.id)), ...novas);
  fotoPorId.clear();
  for (const f of brutos.fotos) fotoPorId.set(f.id, f);
  aplicado = { hist, desc, com, dia };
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
/**
 * Foto do jogo pelo id. Uma partida já sorteada (1x1 por link vale 7 dias) pode guardar uma foto
 * que saiu do jogo depois (descartada, câmera apagada): ela continua resolvendo (a nova, pela última câmera marcada).
 */
const basePorId = new Map<string, LocalFoto>(base.map((f) => [f.id, f]));
export const fotoById = (id: string): LocalFoto | undefined => {
  const f = fotoPorId.get(id) ?? basePorId.get(id);
  if (f) return f;
  const c = candidataPorId.get(id);
  if (!c) return undefined;
  return candidataComoFoto(c, camerasAte(historicoCameras(), Infinity).get(id) ?? { x: 0.5, y: 0.5 });
};

/**
 * Fotos novas (da wiki, sem marcador no mapa). Entram no jogo quando o dono marca a câmera delas
 * (a partir do dia seguinte, ver `candidatasNoDia`) e saem se forem descartadas.
 */
export const candidatasMapas: readonly FotoCandidata[] = candidatasLista;
const candidataPorId = new Map<string, FotoCandidata>(candidatasMapas.map((f) => [f.id, f]));
export const candidataById = (id: string) => candidataPorId.get(id);
/** O id da foto pelo arquivo (a revelação da rodada traz o arquivo, não o id): do jogo, de sempre ou nova. */
export function fotoIdPorArquivo(arq: string): string | undefined {
  for (const f of fotoPorId.values()) if (f.foto === arq) return f.id;
  for (const f of base) if (f.foto === arq) return f.id;
  return candidatasMapas.find((f) => f.foto === arq)?.id;
}
export const calloutById = (id: string) => calloutPorId.get(id);

/**
 * As 5 fotos da diária de mapas (com o sal secreto do calendário a partir de `cal.since`, como as outras diárias).
 * A diária é jogada com zoom 3,5×: só entram fotos com detalhe publicado antes de o dia começar.
 */
export function mapasDoDiaServer(date: string, cal: Calendar | null | undefined): LocalFoto[] {
  const salt = saltFor(date, cal);
  return rodadasDoDia(salt ? `${date}|${salt}` : date, soComDetalhe(fotosDoDiario(fotosNoDia(date)), date, MIN_FOTOS_CAMERA_DIARIO));
}

/**
 * A diária como ela é JOGADA (zoom 3,5×): foto com detalhe publicado vale pelo detalhe.
 * Vale na hora em que o dono publica, inclusive no dia em andamento (decisão dele).
 */
export const mapasDoDiaJogo = (date: string, cal: Calendar | null | undefined): LocalFoto[] =>
  mapasDoDiaServer(date, cal).map((l) => comDetalhe(l, `diario|${date}`, Infinity));

/** Ids das fotos das diárias de ontem e hoje (os modos livres e o 1x1 não devem estragá-las). */
export function fotosDasDiarias(today: string, cal: Calendar | null | undefined, ate = 0): string[] {
  const out: string[] = [];
  for (let d = -1; d <= ate; d++) out.push(...mapasDoDiaServer(addDays(today, d), cal).map((f) => f.id));
  return out;
}

/** Código hex do nome neutro da foto → id do local (para a lista de fotos já vistas que o cliente manda). */
const porCodigo = new Map<string, string>([...base, ...candidatasLista].map((f) => [codigoFoto(f.foto) ?? '', f.id]));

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
  /** Partida de zoom 3,5× (Difícil e Extrema): só fotos com detalhe publicado. */
  detalhe = false,
): Local[] {
  const evitar = variante === 'foto' ? [...fotosDasDiarias(issued, cal), ...vistas] : [];
  // `oculto` (Extrema) e o filtro de mapas entram no sorteio: a mesma semente com outro pedido sorteia outras fotos.
  const filtro = mapas.length && mapas.length < idsMapas.length ? `|mapas:${mapas.join(',')}` : '';
  const rand = prng(hashString(`mapas-livre|${cal.salt}|${seed}|${variante}${oculto ? '|oculto' : ''}${filtro}`));
  const todos = locaisDaVariante(dadosMapas, variante);
  const doFiltro = filtro ? todos.filter((l) => mapas.includes(l.mapa)) : todos;
  const locais = detalhe && variante === 'foto' ? soComDetalhe(doFiltro, issued, n * 3) : doFiltro;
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

/** A semana que já estava em andamento quando o sorteio passou a ser só de fotos com detalhe: fica como era. */
const SEMANA_SEM_FILTRO = '2026-12-07';

/** As 5 fotos do desafio semanal (`semana` = segunda-feira). Chave diferente da do diário. */
export function mapasDaSemana(semana: string, cal: Calendar | null | undefined): LocalFoto[] {
  const salt = saltFor(semana, cal);
  // Posições do começo da semana: marcar uma câmera no meio da semana não muda o desafio em andamento.
  // Só fotos com detalhe publicado antes de a semana começar (o semanal é de zoom 3,5×).
  return rodadasDoDia(`semanal|${semana}${salt ? `|${salt}` : ''}`, semana === SEMANA_SEM_FILTRO ? fotosNoDia(semana) : soComDetalhe(fotosNoDia(semana), semana, MIN_FOTOS_CAMERA_DIARIO));
}

/** Até a semana de 14/12 o detalhe seguia o que estava publicado na hora; fica congelado no que valia aqui. */
const DETALHE_SEMANAL_ANTIGO = Date.parse('2026-12-15T23:10:00Z');

/** Momento cujo detalhe publicado vale a semana inteira: o começo da semana (00:00 de Brasília). */
export function corteDetalheSemanal(semana: string): number {
  const inicio = Date.parse(`${semana}T03:00:00Z`);
  return inicio < DETALHE_SEMANAL_ANTIGO ? DETALHE_SEMANAL_ANTIGO : inicio;
}

/**
 * O desafio semanal como ele é JOGADO (zoom 3,5×): vale o detalhe publicado antes de a semana começar.
 * Publicar detalhes no meio da semana não muda o lugar certo de quem já jogou (todos jogam a mesma coisa).
 */
export const mapasDaSemanaJogo = (semana: string, cal: Calendar | null | undefined): LocalFoto[] =>
  mapasDaSemana(semana, cal).map((l) => comDetalhe(l, `semanal|${semana}`, corteDetalheSemanal(semana)));
