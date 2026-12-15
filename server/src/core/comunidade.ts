import type { D1Database } from '@cloudflare/workers-types';
import type { FotoCandidata, Ponto } from '../../../src/game/mapas';
import { ENVIO_ALTURA, ENVIO_LARGURA } from '../../../src/game/envios';
import { estadoSnapshot, gravarSnapshot, lerSnapshot } from './snapshot';

/**
 * Fotos de mapas enviadas pelos jogadores (tabela map_submissions; a imagem fica no R2).
 *
 * O jogador manda um screenshot, diz o mapa e marca no minimapa onde a câmera estava. O dono do
 * site aprova (corrigindo a câmera, se precisar) ou recusa. A foto aprovada vira uma "foto nova"
 * como as da wiki (`FotoCandidata`, id "com-<id>"): ganha a câmera na hora da aprovação, entra
 * no jogo no dia seguinte e, nos modos de zoom e no competitivo, quando tiver detalhe publicado.
 * Tirar do jogo depois é o descarte de sempre (#/admin), que mantém as partidas antigas abrindo.
 *
 * O jogo precisa da lista das aprovadas na memória (como as câmeras): ela fica num retrato de uma
 * linha (map_snapshot, 'comunidade'), relido só quando a versão muda.
 */

export type StatusEnvio = 'pendente' | 'aprovada' | 'recusada';
export const isStatusEnvio = (s: unknown): s is StatusEnvio => s === 'pendente' || s === 'aprovada' || s === 'recusada';

export interface Envio {
  id: string;
  playerId: string;
  nickname: string;
  mapa: string;
  x: number;
  y: number;
  foto: string;
  status: StatusEnvio;
  motivo: string | null;
  createdAt: number;
  reviewedAt: number | null;
}

/** O id de jogo de uma foto enviada. */
export const idDaFotoEnviada = (envioId: string) => `com-${envioId}`;
export const RE_ID_ENVIO = /^[0-9a-f]{16}$/;

// ---------------------------------------------------------------- a imagem

/**
 * Largura e altura de um WebP ou JPEG, lidas do cabeçalho (sem decodificar a imagem); null se não
 * der para ler. O site já manda a foto em 1280×720: aqui só se confere.
 */
export function dimensoesImagem(b: Uint8Array): { w: number; h: number } | null {
  const u16le = (i: number) => b[i] | (b[i + 1] << 8);
  const u24le = (i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
  const txt = (i: number, s: string) => [...s].every((ch, k) => b[i + k] === ch.charCodeAt(0));
  if (b.length >= 30 && txt(0, 'RIFF') && txt(8, 'WEBP')) {
    // VP8 (com perda): depois do cabeçalho do quadro (3 bytes) e da marca 9d 01 2a, largura e altura em 14 bits.
    if (txt(12, 'VP8 ')) return b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a ? { w: u16le(26) & 0x3fff, h: u16le(28) & 0x3fff } : null;
    // VP8L (sem perda): assinatura 0x2f e 14 + 14 bits de (largura − 1) e (altura − 1).
    if (txt(12, 'VP8L')) {
      if (b[20] !== 0x2f) return null;
      const n = (b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24)) >>> 0;
      return { w: (n & 0x3fff) + 1, h: ((n >>> 14) & 0x3fff) + 1 };
    }
    // VP8X (estendido): a tela em 24 + 24 bits, (largura − 1) e (altura − 1).
    if (txt(12, 'VP8X')) return { w: u24le(24) + 1, h: u24le(27) + 1 };
    return null;
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    // JPEG: anda pelos segmentos até um SOF (C0..CF, menos C4, C8 e CC), que traz altura e largura.
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1];
      if (m === 0xff) {
        i++;
        continue;
      }
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: (b[i + 7] << 8) | b[i + 8], h: (b[i + 5] << 8) | b[i + 6] };
      if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) {
        i += 2;
        continue;
      }
      i += 2 + ((b[i + 2] << 8) | b[i + 3]);
    }
  }
  return null;
}

/** A imagem tem o tamanho que o jogo usa? */
export const tamanhoCerto = (d: { w: number; h: number } | null) => !!d && d.w === ENVIO_LARGURA && d.h === ENVIO_ALTURA;

// ---------------------------------------------------------------- banco

const COLS = `s.id, s.player_id AS playerId, p.nickname, s.mapa, s.x, s.y, s.foto, s.status, s.motivo, s.created_at AS createdAt, s.reviewed_at AS reviewedAt`;
const FROM = 'FROM map_submissions s JOIN players p ON p.id = s.player_id';

export async function criarEnvio(db: D1Database, e: { id: string; playerId: string; mapa: string; p: Ponto; foto: string; now: number }) {
  await db
    .prepare(`INSERT INTO map_submissions (id, player_id, mapa, x, y, foto, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'pendente', ?)`)
    .bind(e.id, e.playerId, e.mapa, e.p.x, e.p.y, e.foto, e.now)
    .run();
}

export const envioPorId = (db: D1Database, id: string) => db.prepare(`SELECT ${COLS} ${FROM} WHERE s.id = ?`).bind(id).first<Envio>();

/** Os últimos envios de um jogador, do mais novo para o mais antigo. */
export async function enviosDoJogador(db: D1Database, playerId: string, limite = 30): Promise<Envio[]> {
  return (await db.prepare(`SELECT ${COLS} ${FROM} WHERE s.player_id = ? ORDER BY s.created_at DESC LIMIT ?`).bind(playerId, limite).all<Envio>()).results;
}

/** Quantos envios do jogador estão em cada status (pelo índice do jogador). */
export async function contagemDoJogador(db: D1Database, playerId: string): Promise<Record<StatusEnvio, number>> {
  const out: Record<StatusEnvio, number> = { pendente: 0, aprovada: 0, recusada: 0 };
  const rows = await db.prepare('SELECT status, COUNT(*) AS n FROM map_submissions WHERE player_id = ? GROUP BY status').bind(playerId).all<{ status: string; n: number }>();
  for (const r of rows.results) if (isStatusEnvio(r.status)) out[r.status] = Number(r.n);
  return out;
}

/** A fila do dono: os envios de um status (pendentes: os mais antigos primeiro; os outros: os mais novos). */
export async function listarEnvios(db: D1Database, status: StatusEnvio, limite = 100): Promise<Envio[]> {
  const ordem = status === 'pendente' ? 's.created_at ASC' : 's.created_at DESC';
  return (await db.prepare(`SELECT ${COLS} ${FROM} WHERE s.status = ? ORDER BY ${ordem} LIMIT ?`).bind(status, limite).all<Envio>()).results;
}

export async function contarPendentes(db: D1Database): Promise<number> {
  return Number((await db.prepare(`SELECT COUNT(*) AS n FROM map_submissions WHERE status = 'pendente'`).first<{ n: number }>())?.n ?? 0);
}

/**
 * Grava a decisão do dono num envio ainda pendente. Devolve false se ele já tinha sido decidido.
 * `p`: a câmera confirmada (só na aprovação).
 */
export async function decidirEnvio(db: D1Database, id: string, d: { status: 'aprovada' | 'recusada'; p?: Ponto; motivo?: string | null; now: number }): Promise<boolean> {
  const r = await db
    .prepare(`UPDATE map_submissions SET status = ?, x = COALESCE(?, x), y = COALESCE(?, y), motivo = ?, reviewed_at = ? WHERE id = ? AND status = 'pendente' RETURNING id`)
    .bind(d.status, d.p?.x ?? null, d.p?.y ?? null, d.motivo ?? null, d.now, id)
    .first<{ id: string }>();
  return !!r;
}

// ---------------------------------------------------------------- as aprovadas, na memória do jogo

/** Uma aprovada no retrato: [id do envio, mapa, foto, autor]. */
type LinhaSnap = [string, string, string, string];
const doSnap = (l: LinhaSnap): FotoCandidata => ({ id: idDaFotoEnviada(l[0]), mapa: l[1], nome: 'Foto da comunidade', foto: l[2], autor: l[3] });

let aprovadas: FotoCandidata[] = [];
let carregadoEm = -Infinity;
let versaoCarregada: number | null = null;
/** A lista muda pouco (só quando o dono decide): confere no máximo a cada 2 min. */
export const COMUNIDADE_TTL_MS = 2 * 60_000;

/** As fotos aprovadas já carregadas (a mesma lista até mudar: dá para comparar por identidade). */
export const fotosDaComunidade = (): readonly FotoCandidata[] => aprovadas;

async function lerAprovadas(db: D1Database): Promise<{ linhas: LinhaSnap[]; ate: number }> {
  const rows = await db
    .prepare(`SELECT s.id, s.mapa, s.foto, p.nickname FROM map_submissions s JOIN players p ON p.id = s.player_id WHERE s.status = 'aprovada' ORDER BY s.reviewed_at, s.id`)
    .all<{ id: string; mapa: string; foto: string; nickname: string }>();
  const ate = Number((await db.prepare('SELECT COALESCE(MAX(reviewed_at), 0) AS ate FROM map_submissions').first<{ ate: number }>())?.ate ?? 0);
  return { linhas: rows.results.map((r) => [r.id, r.mapa, r.foto, r.nickname]), ate };
}

/**
 * Confere as aprovadas no D1 se o cache venceu: lê o retrato (1 linha, e só baixa de novo se a
 * versão mudou); sem retrato, ou com ele atrasado, relê a tabela e regrava o retrato.
 * Falha no D1 (ou migração pendente) = segue com o que tinha.
 */
export async function sincronizarComunidade(db: D1Database | null | undefined, agora: number, forcar = false): Promise<void> {
  if (!db || (!forcar && agora - carregadoEm < COMUNIDADE_TTL_MS)) return;
  try {
    const e = await estadoSnapshot(db, 'comunidade');
    if (e.emDia) {
      if (e.versao !== versaoCarregada) {
        const snap = await lerSnapshot<LinhaSnap[]>(db, 'comunidade');
        if (!snap) throw new Error('retrato sumiu');
        aprovadas = snap.dados.map(doSnap);
        versaoCarregada = snap.versao;
      }
      carregadoEm = agora;
      return;
    }
    const { linhas, ate } = await lerAprovadas(db);
    const versao = await gravarSnapshot(db, 'comunidade', linhas, ate);
    // Só troca a lista se ela mudou de verdade (quem compara por identidade não refaz nada à toa).
    if (versao !== versaoCarregada || JSON.stringify(linhas.map(doSnap)) !== JSON.stringify(aprovadas)) aprovadas = linhas.map(doSnap);
    versaoCarregada = versao;
    carregadoEm = agora;
  } catch {
    /* sem a tabela (migração pendente) ou D1 fora: fica com a última lista */
  }
}

/** Para testes: esquece o cache. */
export function zerarCacheComunidade() {
  aprovadas = [];
  carregadoEm = -Infinity;
  versaoCarregada = null;
}
