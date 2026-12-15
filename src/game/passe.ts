/**
 * Passe do Trivia VLR (código puro, usado no site e no servidor).
 *
 * As peças do avatar pixel se dividem em duas prateleiras: as BÁSICAS (livres para todo mundo) e as
 * do PASSE (a TRILHA abaixo: um prêmio por nível). Missões diárias e semanais dão pontos; a cada
 * PONTOS_POR_NIVEL o passe sobe um nível e libera o prêmio daquele nível, para sempre. O passe não
 * tem prazo: a trilha cresce quando entram peças novas (só acrescente no fim).
 *
 * As missões são iguais para todo mundo no mesmo dia/semana (sorteadas pela data) e o progresso sai
 * das partidas que o servidor já guarda (jogos diários e partidas ao vivo): nada é contado no aparelho.
 */
import { ESPECIAIS_PIXEL, PECAS_PIXEL, POSES_PIXEL, VESTE_ESPECIAL, type BonecoPixel, type ItemPixel, type PecaPixel } from './avatar-pixel';

export const PONTOS_POR_NIVEL = 100;
export const PONTOS_MISSAO_DIA = 25;
export const PONTOS_MISSAO_SEMANA = 75;

export type Premio = { tipo: 'peca'; peca: Exclude<PecaPixel, 'pele'>; arq: string } | { tipo: 'pose'; id: string } | { tipo: 'especial'; id: string };

const peca = (arq: string): Premio => ({ tipo: 'peca', peca: arq.slice(0, arq.indexOf('-')) as Exclude<PecaPixel, 'pele'>, arq });
const pose = (id: string): Premio => ({ tipo: 'pose', id });

/** O prêmio de cada nível (o nível 1 é o primeiro). As poses ficam nos níveis redondos e o corpo inteiro fecha a trilha. */
export const TRILHA: readonly Premio[] = [
  peca('tenis-coturno'),
  peca('cabeca-headset'),
  peca('roupa-jaqueta-couro'),
  peca('costas-capa'),
  peca('calca-moletom-vermelha'),
  peca('cabeca-cartola'),
  peca('roupa-agasalho-roxo'),
  peca('tenis-galocha'),
  peca('cabeca-cowboy'),
  pose('acenar'),
  // Raposa Neon
  peca('cabeca-raposa'),
  peca('roupa-raposa'),
  peca('costas-cauda-raposa'),
  peca('roupa-jaqueta-militar'),
  peca('cabeca-capuz-sapo'),
  // Herbalista
  peca('cabeca-boina'),
  peca('roupa-cardigan'),
  peca('costas-cesta'),
  peca('cabelo-verde-coques'),
  pose('comemorar'),
  // Operário e Hacker
  peca('cabeca-capacete-obra'),
  peca('roupa-colete-obra'),
  peca('costas-ferramentas'),
  peca('cabeca-visor'),
  peca('roupa-circuito'),
  peca('costas-antena'),
  peca('cabeca-mago'),
  peca('costas-asas'),
  peca('calca-preta-rasgada'),
  pose('danca'),
  // Roqueiro e Caster
  peca('cabelo-moicano'),
  peca('cabeca-oculos-rock'),
  peca('roupa-camiseta-banda'),
  peca('costas-guitarra'),
  peca('cabeca-headset-caster'),
  peca('roupa-blazer'),
  peca('calca-social'),
  peca('tenis-sapato-social'),
  // Duelista, Controlador, Sentinela e Iniciador
  peca('cabeca-oculos-duelista'),
  peca('roupa-jaqueta-duelista'),
  peca('costas-facas'),
  peca('cabeca-mascara-gas'),
  peca('roupa-sobretudo'),
  peca('costas-fumaca'),
  peca('cabeca-capacete-sentinela'),
  peca('roupa-colete-tatico'),
  peca('costas-torreta'),
  peca('cabeca-oculos-rastreio'),
  peca('roupa-casaco-cacador'),
  pose('double-biceps'),
  peca('costas-sinalizadores'),
  // Astronauta
  peca('cabeca-astronauta'),
  peca('roupa-astronauta'),
  peca('costas-jetpack'),
  peca('cabeca-coroa'),
  // Marombeiro
  peca('cabeca-faixa'),
  peca('roupa-regata-academia'),
  peca('calca-short-academia'),
  peca('costas-barra'),
  { tipo: 'especial', id: 'marombeiro' },
];

/** O id do prêmio como fica guardado em player_skins ("px:roupa:roupa-blazer", "px:pose:danca", "px:especial:marombeiro"). */
export const idPremio = (p: Premio) => (p.tipo === 'peca' ? `px:${p.peca}:${p.arq}` : `px:${p.tipo}:${p.id}`);

/** O nível em que cada prêmio sai (pelo id). O que não está aqui é básico: livre para todo mundo. */
export const NIVEL_DO_PREMIO: ReadonlyMap<string, number> = new Map(TRILHA.map((p, i) => [idPremio(p), i + 1]));
export const TODOS_PREMIOS: readonly string[] = TRILHA.map(idPremio);
/** O marcador de que as peças que a conta já vestia antes do passe foram guardadas (uma vez por conta). */
export const MARCA_LEGADO = 'px:legado';

export function nomePremio(p: Premio): string {
  if (p.tipo === 'pose') return `Pose: ${POSES_PIXEL.find((x) => x.id === p.id)?.nome ?? p.id}`;
  if (p.tipo === 'especial') return `Personagem: ${ESPECIAIS_PIXEL.find((x) => x.id === p.id)?.nome ?? p.id}`;
  return (PECAS_PIXEL[p.peca] as readonly ItemPixel[]).find((x) => x.arq === p.arq)?.nome ?? p.arq;
}

/** O nível do passe com estes pontos (0 = nenhum prêmio ainda; para na última casa da trilha). */
export const nivelDoPasse = (pontos: number) => Math.min(TRILHA.length, Math.max(0, Math.floor(pontos / PONTOS_POR_NIVEL)));

/**
 * Os prêmios do passe que um boneco USA (o que aparece nele): as peças vestidas, a pose e o corpo
 * inteiro. Com um corpo inteiro, só contam as peças que ele veste (as outras ficam guardadas no
 * código, mas não aparecem).
 */
export function premiosDoBoneco(b: BonecoPixel): string[] {
  const ids: string[] = [];
  const esp = b.especial ? ESPECIAIS_PIXEL[b.especial] : null;
  if (esp) ids.push(`px:especial:${esp.id}`);
  for (const k of Object.keys(PECAS_PIXEL) as PecaPixel[]) {
    if (k === 'pele') continue;
    if (esp && !((b.veste ?? 0) & (VESTE_ESPECIAL[k] ?? 0))) continue;
    const arq = (PECAS_PIXEL[k][b[k]] as ItemPixel | undefined)?.arq;
    if (arq) ids.push(`px:${k}:${arq}`);
  }
  const p = b.pose ? POSES_PIXEL[b.pose] : null;
  if (p && !p.soEspecial) ids.push(`px:pose:${p.id}`);
  return ids.filter((id) => NIVEL_DO_PREMIO.has(id));
}

/** Os prêmios que o boneco usa e a conta ainda não tem. */
export const premiosFaltando = (b: BonecoPixel, tenho: ReadonlySet<string> | readonly string[]): string[] => {
  const t = tenho instanceof Set ? tenho : new Set(tenho as readonly string[]);
  return premiosDoBoneco(b).filter((id) => !t.has(id));
};

/** Troca por peças livres o que o boneco usa e a conta não tem (botão "Aleatório", personagem pela metade). */
export function soComOQueTenho(b: BonecoPixel, tenho: readonly string[], rand: () => number = Math.random): BonecoPixel {
  const t = new Set(tenho);
  const r = { ...b };
  if (r.especial && !t.has(`px:especial:${ESPECIAIS_PIXEL[r.especial]?.id}`) && NIVEL_DO_PREMIO.has(`px:especial:${ESPECIAIS_PIXEL[r.especial]?.id}`)) {
    delete r.especial;
    delete r.veste;
  }
  for (const k of Object.keys(PECAS_PIXEL) as PecaPixel[]) {
    if (k === 'pele') continue;
    const lista = PECAS_PIXEL[k] as readonly ItemPixel[];
    const livre = (i: number) => !NIVEL_DO_PREMIO.has(`px:${k}:${lista[i].arq}`) || t.has(`px:${k}:${lista[i].arq}`);
    if (livre(r[k])) continue;
    const livres = lista.map((_, i) => i).filter(livre);
    r[k] = livres[Math.floor(rand() * livres.length)] ?? 0;
  }
  const p = r.pose ? POSES_PIXEL[r.pose] : null;
  if (p && NIVEL_DO_PREMIO.has(`px:pose:${p.id}`) && !t.has(`px:pose:${p.id}`)) delete r.pose;
  return r;
}

// ---------------------------------------------------------------------------------------------
// Missões
// ---------------------------------------------------------------------------------------------

/**
 * O que a missão conta, no dia ou na semana dela:
 *   diarias   jogos diários enviados (Trivia, Jogador do dia, Top 5, Mapas)
 *   partidas  partidas ao vivo acabadas (1x1, duo, competitivo, campeonato)
 *   vitorias  partidas ao vivo vencidas
 *   rank      partidas do competitivo (1x1 ou duo)
 *   dias      dias diferentes em que jogou alguma coisa (só nas semanais)
 */
export type TipoMissao = 'diarias' | 'partidas' | 'vitorias' | 'rank' | 'dias';
export interface Missao {
  id: string;
  tipo: TipoMissao;
  n: number;
  texto: string;
}

const m = (id: string, tipo: TipoMissao, n: number, texto: string): Missao => ({ id, tipo, n, texto });

/** As diárias saem uma de cada grupo: sempre há uma que se faz sozinho, uma ao vivo e uma de disputa. */
export const MISSOES_DIA: readonly (readonly Missao[])[] = [
  [m('d-diaria-1', 'diarias', 1, 'Jogue 1 jogo diário'), m('d-diaria-2', 'diarias', 2, 'Jogue 2 jogos diários'), m('d-diaria-3', 'diarias', 3, 'Jogue 3 jogos diários')],
  [m('d-partida-1', 'partidas', 1, 'Jogue 1 partida ao vivo'), m('d-partida-2', 'partidas', 2, 'Jogue 2 partidas ao vivo'), m('d-partida-3', 'partidas', 3, 'Jogue 3 partidas ao vivo')],
  [m('d-vitoria-1', 'vitorias', 1, 'Vença 1 partida ao vivo'), m('d-rank-1', 'rank', 1, 'Jogue 1 partida no competitivo'), m('d-rank-2', 'rank', 2, 'Jogue 2 partidas no competitivo')],
];
export const MISSOES_SEMANA: readonly (readonly Missao[])[] = [
  [m('s-dias-3', 'dias', 3, 'Jogue em 3 dias diferentes'), m('s-dias-4', 'dias', 4, 'Jogue em 4 dias diferentes'), m('s-dias-5', 'dias', 5, 'Jogue em 5 dias diferentes')],
  [m('s-partida-8', 'partidas', 8, 'Jogue 8 partidas ao vivo'), m('s-partida-12', 'partidas', 12, 'Jogue 12 partidas ao vivo'), m('s-diaria-10', 'diarias', 10, 'Jogue 10 jogos diários')],
  [m('s-vitoria-5', 'vitorias', 5, 'Vença 5 partidas ao vivo'), m('s-rank-5', 'rank', 5, 'Jogue 5 partidas no competitivo'), m('s-rank-8', 'rank', 8, 'Jogue 8 partidas no competitivo')],
];

/** Número estável a partir de um texto (FNV-1a). */
function semente(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
const sortear = (grupos: readonly (readonly Missao[])[], chave: string): Missao[] => grupos.map((g, i) => g[semente(`${chave}#${i}`) % g.length]);

/** As 3 missões de um dia (AAAA-MM-DD, Brasília): as mesmas para todo mundo. */
export const missoesDoDia = (dia: string): Missao[] => sortear(MISSOES_DIA, `d:${dia}`);
/** As 3 missões de uma semana (a segunda-feira dela, AAAA-MM-DD). */
export const missoesDaSemana = (segunda: string): Missao[] => sortear(MISSOES_SEMANA, `s:${segunda}`);

/** O que o jogador fez, uma linha por jogo diário enviado ou partida ao vivo acabada. */
export interface FeitoPasse {
  dia: string;
  tipo: 'diaria' | 'partida';
  venceu?: boolean;
  rank?: boolean;
}

/** Quanto da missão já foi feito entre `de` e `ate` (dias, inclusive), sem passar de `n`. */
export function progressoMissao(ms: Missao, feitos: readonly FeitoPasse[], de: string, ate: string): number {
  const f = feitos.filter((x) => x.dia >= de && x.dia <= ate);
  const conta =
    ms.tipo === 'diarias'
      ? f.filter((x) => x.tipo === 'diaria').length
      : ms.tipo === 'partidas'
        ? f.filter((x) => x.tipo === 'partida').length
        : ms.tipo === 'vitorias'
          ? f.filter((x) => x.tipo === 'partida' && x.venceu).length
          : ms.tipo === 'rank'
            ? f.filter((x) => x.tipo === 'partida' && x.rank).length
            : new Set(f.map((x) => x.dia)).size;
  return Math.min(ms.n, conta);
}
