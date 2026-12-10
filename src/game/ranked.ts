/**
 * Competitivo (código puro): como o grupo da semana estava ANTES da última partida do jogador,
 * para a tela de fim de partida mostrar a posição mudando.
 */

export interface LinhaGrupo {
  nickname: string;
  points: number;
  wins: number;
  me: boolean;
}

export interface LinhaSubida {
  nickname: string;
  me: boolean;
  /** Posição (1 = primeiro) e pontos antes e depois da partida. */
  posAntes: number;
  posDepois: number;
  ptsAntes: number;
  ptsDepois: number;
}

/** Quantas linhas do grupo a tela de fim de partida mostra. */
export const JANELA_SUBIDA = 6;

/**
 * Antes e depois de cada jogador do grupo. `rows` é o grupo AGORA, já em ordem; `delta` são os
 * pontos que a última partida valeu para o jogador e `venceu` se ela contou uma vitória.
 * O "antes" tira esses pontos da linha dele e reordena (pontos, depois vitórias, depois a ordem atual).
 */
export function subidaNoGrupo(rows: LinhaGrupo[], delta: number, venceu: boolean): LinhaSubida[] {
  const antes = rows
    .map((r, i) => ({ i, pts: r.me ? Math.max(0, r.points - delta) : r.points, wins: r.me && venceu ? r.wins - 1 : r.wins }))
    .sort((a, b) => b.pts - a.pts || b.wins - a.wins || a.i - b.i);
  const posAntes = new Map(antes.map((a, pos) => [a.i, pos + 1]));
  const ptsAntes = new Map(antes.map((a) => [a.i, a.pts]));
  return rows.map((r, i) => ({ nickname: r.nickname, me: r.me, posAntes: posAntes.get(i)!, posDepois: i + 1, ptsAntes: ptsAntes.get(i)!, ptsDepois: r.points }));
}

/**
 * As linhas que aparecem na tela: uma janela de até JANELA_SUBIDA posições que mostra onde o jogador
 * estava e onde ficou (com um vizinho acima, se der). Num salto maior que a janela, vale onde ele ficou.
 */
export function janelaDaSubida(linhas: LinhaSubida[], tamanho = JANELA_SUBIDA): LinhaSubida[] {
  const eu = linhas.find((l) => l.me);
  if (!eu || linhas.length <= tamanho) return linhas;
  const topo = Math.min(eu.posAntes, eu.posDepois);
  const base = Math.max(eu.posAntes, eu.posDepois);
  let de = base - topo + 1 > tamanho ? eu.posDepois - 1 : topo - 1;
  de = Math.max(1, Math.min(de, linhas.length - tamanho + 1));
  const ate = de + tamanho - 1;
  // Quem está na faixa antes OU depois precisa aparecer para a troca de lugares fazer sentido.
  return linhas.filter((l) => (l.posDepois >= de && l.posDepois <= ate) || (l.posAntes >= de && l.posAntes <= ate));
}
