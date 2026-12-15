import type { D1Database } from '@cloudflare/workers-types';
import { aplicarResultado, type Torneio } from '../../../src/game/torneio';

/**
 * Campeonatos no D1: uma linha por campeonato, com o estado inteiro em JSON (ver src/game/torneio.ts).
 * Toda leitura e gravação é pela chave primária. Quem muda o estado grava com a `versao` que leu;
 * se outro pedido gravou antes, lê de novo e repete.
 */

export interface TorneioLido {
  t: Torneio;
  versao: number;
}

export async function lerTorneio(db: D1Database, code: string): Promise<TorneioLido | null> {
  const r = await db.prepare('SELECT estado, versao FROM torneios WHERE code = ?').bind(code).first<{ estado: string; versao: number }>();
  if (!r) return null;
  try {
    return { t: JSON.parse(r.estado) as Torneio, versao: Number(r.versao) };
  } catch {
    return null;
  }
}

/** Cria o campeonato; false se o código já existe. */
export async function criarTorneio(db: D1Database, t: Torneio, now: number): Promise<boolean> {
  const r = await db
    .prepare('INSERT OR IGNORE INTO torneios (code, owner_id, nome, status, estado, versao, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?) RETURNING code')
    .bind(t.code, t.dono.id, t.nome, t.status, JSON.stringify(t), now, now)
    .first<{ code: string }>();
  return !!r;
}

/** Grava se ninguém gravou desde a leitura. */
export async function gravarTorneio(db: D1Database, t: Torneio, versao: number, now: number): Promise<boolean> {
  const r = await db
    .prepare('UPDATE torneios SET estado = ?, status = ?, versao = versao + 1, updated_at = ? WHERE code = ? AND versao = ? RETURNING code')
    .bind(JSON.stringify(t), t.status, now, t.code, versao)
    .first<{ code: string }>();
  return !!r;
}

export type Mudanca<T> = { ok: true; valor: T; gravar?: boolean } | { ok: false; erro: string; status?: number };
export type Mudado<T> = { ok: true; valor: T; t: Torneio } | { ok: false; erro: string; status: number };

/** Lê, aplica `fn` e grava; repete se outro pedido gravou no meio. `gravar: false` = nada mudou. */
export async function mudarTorneio<T>(db: D1Database, code: string, now: number, fn: (t: Torneio) => Mudanca<T> | Promise<Mudanca<T>>): Promise<Mudado<T>> {
  for (let i = 0; i < 6; i++) {
    const lido = await lerTorneio(db, code);
    if (!lido) return { ok: false, erro: 'campeonato não encontrado', status: 404 };
    const r = await fn(lido.t);
    if (!r.ok) return { ok: false, erro: r.erro, status: r.status ?? 409 };
    if (r.gravar === false || (await gravarTorneio(db, lido.t, lido.versao, now))) return { ok: true, valor: r.valor, t: lido.t };
  }
  return { ok: false, erro: 'o campeonato está ocupado, tente de novo', status: 503 };
}

/** Campeonatos de um organizador, do mais novo para o mais antigo. */
export async function torneiosDe(db: D1Database, ownerId: string, limite = 10): Promise<{ code: string; nome: string; status: string; criadoEm: number; inscritos: number }[]> {
  const r = await db
    .prepare("SELECT code, nome, status, created_at AS criadoEm, json_array_length(estado, '$.jogadores') AS inscritos FROM torneios WHERE owner_id = ? ORDER BY created_at DESC LIMIT ?")
    .bind(ownerId, limite)
    .all<{ code: string; nome: string; status: string; criadoEm: number; inscritos: number }>();
  return r.results.map((x) => ({ ...x, criadoEm: Number(x.criadoEm), inscritos: Number(x.inscritos ?? 0) }));
}

/**
 * A sala de um confronto acabou (chamado pela própria sala, ao gravar o resultado). Resultado de sala
 * que não é a sala aberta de nenhum confronto (repetido, ou sala criada e não registrada) não muda nada.
 */
export async function registrarResultadoTorneio(db: D1Database, code: string, sala: string, vencedor: number | null, motivo: string, now: number): Promise<void> {
  const ambosFora = motivo === 'abandono_duplo' || motivo === 'desistencia_dupla';
  const r = await mudarTorneio(db, code, now, (t) => {
    const mudou = aplicarResultado(t, sala, vencedor, ambosFora, motivo === 'abandono', now);
    return { ok: true, valor: mudou, gravar: mudou };
  });
  // Campeonato apagado: não há o que atualizar. Ocupado: quem chamou tenta de novo.
  if (!r.ok && r.status !== 404) throw new Error(r.erro);
}
