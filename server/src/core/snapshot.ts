import type { D1Database } from '@cloudflare/workers-types';

/**
 * Retrato (snapshot) dos históricos do modo Mapas, numa linha só por assunto (map_snapshot).
 *
 * Os históricos (map_cameras_log, map_details_log, map_details_publish) continuam sendo a verdade,
 * mas o jogo precisa deles inteiros na memória (vale o estado de antes do dia/da publicação). Ler
 * o log inteiro a cada instância nova do Worker (e a cada sala, que é uma instância) custava
 * instâncias × tamanho do log em linhas lidas do D1. O retrato guarda o mesmo histórico em JSON
 * numa linha: quem lê gasta 1 linha, qualquer que seja o tamanho do log ou o número de instâncias.
 *
 * - `versao` sobe a cada gravação: a instância só baixa o JSON de novo quando ela muda.
 * - `ate` é o `at` mais novo que o retrato cobre. Se o log tem linha mais nova (alguém gravou por
 *   fora, ou a atualização do retrato falhou), o leitor relê o log e regrava o retrato.
 */
export type ChaveSnapshot = 'cameras' | 'detalhes' | 'comunidade';

/** Teto do JSON (o D1 aceita até 2 MB por valor). Acima disso o retrato é apagado e vale o log. */
export const LIMITE_SNAPSHOT = 1_500_000;

const MAX_AT: Record<ChaveSnapshot, string> = {
  cameras: 'COALESCE((SELECT MAX(at) FROM map_cameras_log), 0)',
  detalhes: 'MAX(COALESCE((SELECT MAX(at) FROM map_details_log), 0), COALESCE((SELECT MAX(at) FROM map_details_publish), 0))',
  // Fotos da comunidade: o retrato guarda as aprovadas; muda a cada decisão do dono.
  comunidade: 'COALESCE((SELECT MAX(reviewed_at) FROM map_submissions), 0)',
};

/** A versão do retrato e se ele está em dia com o log (3 leituras por índice: não varre nada). */
export async function estadoSnapshot(db: D1Database, k: ChaveSnapshot): Promise<{ versao: number | null; emDia: boolean }> {
  const r = await db
    .prepare(`SELECT (SELECT versao FROM map_snapshot WHERE k = ?1) AS versao, (SELECT ate FROM map_snapshot WHERE k = ?1) AS ate, ${MAX_AT[k]} AS max`)
    .bind(k)
    .first<{ versao: number | null; ate: number | null; max: number }>();
  const versao = r?.versao ?? null;
  return { versao, emDia: versao !== null && (r?.ate ?? 0) >= (r?.max ?? 0) };
}

export async function lerSnapshot<T>(db: D1Database, k: ChaveSnapshot): Promise<{ versao: number; dados: T } | null> {
  const r = await db.prepare('SELECT versao, dados FROM map_snapshot WHERE k = ?').bind(k).first<{ versao: number; dados: string }>();
  if (!r) return null;
  try {
    return { versao: r.versao, dados: JSON.parse(r.dados) as T };
  } catch {
    return null;
  }
}

/**
 * Regrava o retrato a partir do log lido agora. Não passa por cima de um retrato mais novo (`ate`
 * maior): quem releu o log antes de uma marcação entrar não apaga essa marcação do retrato.
 * Devolve a versão gravada (null = não gravou).
 */
export async function gravarSnapshot(db: D1Database, k: ChaveSnapshot, dados: unknown, ate: number): Promise<number | null> {
  const json = JSON.stringify(dados);
  if (json.length > LIMITE_SNAPSHOT) {
    await db.prepare('DELETE FROM map_snapshot WHERE k = ?').bind(k).run();
    return null;
  }
  const r = await db
    .prepare(
      `INSERT INTO map_snapshot (k, versao, ate, dados) VALUES (?, 1, ?, ?)
       ON CONFLICT(k) DO UPDATE SET versao = map_snapshot.versao + 1, ate = excluded.ate, dados = excluded.dados
       WHERE excluded.ate >= map_snapshot.ate
       RETURNING versao`,
    )
    .bind(k, ate, json)
    .first<{ versao: number }>();
  return r?.versao ?? null;
}

/**
 * Junta uma marcação nova ao retrato sem reler o log: lê o retrato, aplica `mudar` e grava só se
 * ninguém gravou no meio (confere a versão). Sem retrato ainda, não faz nada: o próximo leitor o
 * monta a partir do log. Se não conseguir, apaga o retrato (o log é a verdade) e o leitor remonta.
 */
export async function anexarAoSnapshot<T>(db: D1Database, k: ChaveSnapshot, ate: number, mudar: (dados: T) => void): Promise<void> {
  try {
    for (let i = 0; i < 3; i++) {
      const atual = await lerSnapshot<T>(db, k);
      if (!atual) return;
      mudar(atual.dados);
      const json = JSON.stringify(atual.dados);
      if (json.length > LIMITE_SNAPSHOT) break;
      const r = await db
        .prepare('UPDATE map_snapshot SET versao = versao + 1, ate = MAX(ate, ?), dados = ? WHERE k = ? AND versao = ? RETURNING versao')
        .bind(ate, json, k, atual.versao)
        .first<{ versao: number }>();
      if (r) return;
    }
    await db.prepare('DELETE FROM map_snapshot WHERE k = ?').bind(k).run();
  } catch {
    // Sem a tabela (migração pendente) ou D1 falhando: tenta apagar o retrato, para a marcação não
    // ficar de fora dele se outra, mais nova, entrar depois. Sem retrato, o leitor relê o log.
    await db.prepare('DELETE FROM map_snapshot WHERE k = ?').bind(k).run().catch(() => {});
  }
}
