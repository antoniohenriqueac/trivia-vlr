/**
 * Passe do Trivia VLR (código puro, usado no site e no servidor).
 *
 * As peças do avatar pixel se dividem em duas prateleiras: as BÁSICAS (livres para todo mundo) e as
 * do PASSE (a TRILHA abaixo: um prêmio por nível). Missões diárias e semanais dão pontos; a cada
 * PONTOS_POR_NIVEL o passe sobe um nível e libera o prêmio daquele nível, para sempre. O passe não
 * tem prazo: a trilha cresce quando entram peças novas (só acrescente no fim).
 *
 * As missões são iguais para todo mundo no mesmo dia/semana (sorteadas pela data) e o progresso sai
 * das vitórias que o servidor já guarda (jogos diários acertados e partidas ao vivo vencidas): nada é
 * contado no aparelho.
 */
import { ESPECIAIS_PIXEL, PECAS_PIXEL, POSES_PIXEL, VESTE_ESPECIAL, type BonecoPixel, type ItemPixel, type PecaPixel } from './avatar-pixel';

export const PONTOS_POR_NIVEL = 100;
export const PONTOS_MISSAO_DIA = 25;
export const PONTOS_MISSAO_SEMANA = 75;

export type Premio = { tipo: 'peca'; peca: Exclude<PecaPixel, 'pele'>; arq: string } | { tipo: 'pose'; id: string } | { tipo: 'especial'; id: string };

const peca = (arq: string): Premio => ({ tipo: 'peca', peca: arq.slice(0, arq.indexOf('-')) as Exclude<PecaPixel, 'pele'>, arq });
const pose = (id: string): Premio => ({ tipo: 'pose', id });

/** O prêmio de cada nível (o nível 1 é o primeiro). As poses ficam nos níveis redondos e o corpo inteiro fecha a trilha; o prêmio final é PREMIO_FINAL. */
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

/**
 * O prêmio final do passe: fica num nível redondo, bem depois do fim da trilha. Os níveis entre o fim da
 * trilha e ele ainda não têm prêmio (as peças novas entram ali, no fim da TRILHA).
 */
export const NIVEL_FINAL = 100;
export const PREMIO_FINAL: Premio = { tipo: 'especial', id: 'soca-fofo' };
/** Todos os prêmios com o nível de cada um, em ordem. */
export const PREMIOS: readonly { nivel: number; premio: Premio }[] = [...TRILHA.map((premio, i) => ({ nivel: i + 1, premio })), { nivel: NIVEL_FINAL, premio: PREMIO_FINAL }];
/** Os prêmios que um nível já liberou. */
export const premiosAteNivel = (nivel: number): Premio[] => PREMIOS.filter((x) => x.nivel <= nivel).map((x) => x.premio);
/** O próximo prêmio depois de um nível (undefined no fim do passe). */
export const proximoPremio = (nivel: number) => PREMIOS.find((x) => x.nivel > nivel);

/** O nível em que cada prêmio sai (pelo id). O que não está aqui é básico: livre para todo mundo. */
export const NIVEL_DO_PREMIO: ReadonlyMap<string, number> = new Map(PREMIOS.map((x) => [idPremio(x.premio), x.nivel]));
export const TODOS_PREMIOS: readonly string[] = PREMIOS.map((x) => idPremio(x.premio));
/** O marcador de que as peças que a conta já vestia antes do passe foram guardadas (uma vez por conta). */
export const MARCA_LEGADO = 'px:legado';

export function nomePremio(p: Premio): string {
  if (p.tipo === 'pose') return `Pose: ${POSES_PIXEL.find((x) => x.id === p.id)?.nome ?? p.id}`;
  if (p.tipo === 'especial') return `Personagem: ${ESPECIAIS_PIXEL.find((x) => x.id === p.id)?.nome ?? p.id}`;
  return (PECAS_PIXEL[p.peca] as readonly ItemPixel[]).find((x) => x.arq === p.arq)?.nome ?? p.arq;
}

/** O nível do passe com estes pontos (0 = nenhum prêmio ainda; para no nível do prêmio final). */
export const nivelDoPasse = (pontos: number) => Math.min(NIVEL_FINAL, Math.max(0, Math.floor(pontos / PONTOS_POR_NIVEL)));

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
 * O que a missão conta, no dia ou na semana dela. Toda missão é de VENCER (jogar só não basta):
 *   acertos   jogos diários acertados (os de acerto ou erro: JOGOS_DE_ACERTO); a missão diária vale só para
 *             os 2 jogos do dia (`jogos`), que mudam a cada dia
 *   vitorias  partidas ao vivo vencidas (1x1, duo, competitivo, campeonato)
 *   vrank     partidas do competitivo vencidas (1x1 ou duo)
 *   dias      dias diferentes com pelo menos uma vitória ou acerto (só nas semanais)
 */
export type TipoMissao = 'acertos' | 'vitorias' | 'vrank' | 'dias';
export interface Missao {
  id: string;
  tipo: TipoMissao;
  n: number;
  texto: string;
  /** Só nas de acerto do dia: os jogos que contam (sem isso, conta qualquer jogo diário). */
  jogos?: readonly JogoDeAcerto[];
}

/** Jogos diários que têm acerto ou erro, com o nome já com o artigo (para o texto da missão). */
export const JOGOS_DE_ACERTO = {
  jogador: 'o Jogador do dia',
  top5: 'o Top 5',
  linha: 'a Linha do tempo',
  conexoes: 'o Conexões',
  trajetoria: 'a Trajetória',
  agente: 'o Agente do dia',
  habilidade: 'a Habilidade do dia',
  arma: 'a Arma do dia',
  frase: 'a Frase do dia',
  rankingdia: 'o Ranking do dia',
} as const;
export type JogoDeAcerto = keyof typeof JOGOS_DE_ACERTO;

/** Agente do dia e Habilidade do dia entram no rodízio a partir deste dia (antes, o rodízio era só dos 5 primeiros). */
export const NOVOS_NO_RODIZIO = '2026-12-18';
/** A Arma do dia entra no rodízio a partir deste dia. */
export const ARMA_NO_RODIZIO = '2026-12-19';
/** A Frase do dia entra no rodízio a partir deste dia. */
export const FRASE_NO_RODIZIO = '2026-12-20';
/** O Ranking do dia entra no rodízio a partir deste dia. */
export const RANKING_NO_RODIZIO = '2026-12-21';

/** Todos os pares dos jogos, numa ordem fixa em que dois pares seguidos nunca são iguais. */
function paresDe(js: readonly JogoDeAcerto[]): readonly (readonly [JogoDeAcerto, JogoDeAcerto])[] {
  const todos = js.flatMap((a, i) => js.slice(i + 1).map((b) => [a, b] as const));
  // Embaralha uma vez, com semente fixa, para os jogos não saírem sempre na mesma sequência.
  return todos
    .map((par, i) => ({ par, k: semente(`par#${i}`) }))
    .sort((x, y) => x.k - y.k)
    .map((x) => x.par);
}

/**
 * As fases do rodízio, da mais nova para a mais antiga: cada jogo novo entra a partir de um dia, e as missões dos dias
 * anteriores continuam as mesmas.
 */
const FASES: readonly { desde: string; pares: ReturnType<typeof paresDe> }[] = [
  { desde: RANKING_NO_RODIZIO, pares: paresDe(Object.keys(JOGOS_DE_ACERTO) as JogoDeAcerto[]) },
  { desde: FRASE_NO_RODIZIO, pares: paresDe(['jogador', 'top5', 'linha', 'conexoes', 'trajetoria', 'agente', 'habilidade', 'arma', 'frase']) },
  { desde: ARMA_NO_RODIZIO, pares: paresDe(['jogador', 'top5', 'linha', 'conexoes', 'trajetoria', 'agente', 'habilidade', 'arma']) },
  { desde: NOVOS_NO_RODIZIO, pares: paresDe(['jogador', 'top5', 'linha', 'conexoes', 'trajetoria', 'agente', 'habilidade']) },
  { desde: '', pares: paresDe(['jogador', 'top5', 'linha', 'conexoes', 'trajetoria']) },
];

/** Os 2 jogos da missão de acerto de um dia: percorre os pares em rodízio, então muda todo dia. */
export function jogosDoDia(dia: string): readonly [JogoDeAcerto, JogoDeAcerto] {
  const n = Math.round(Date.parse(`${dia}T12:00:00Z`) / 86_400_000);
  const { pares } = FASES.find((f) => dia >= f.desde)!;
  return pares[((n % pares.length) + pares.length) % pares.length];
}

function missaoDeAcerto(ms: Missao, dia: string): Missao {
  const [a, b] = jogosDoDia(dia);
  const nome = (j: JogoDeAcerto) => JOGOS_DE_ACERTO[j];
  return { ...ms, jogos: [a, b], texto: `Acerte ${nome(a)} ${ms.n >= 2 ? 'e' : 'ou'} ${nome(b)} de hoje` };
}

const m = (id: string, tipo: TipoMissao, n: number, texto: string): Missao => ({ id, tipo, n, texto });

/** As diárias saem uma de cada grupo: sempre há uma que se faz sozinho, uma ao vivo e uma do competitivo. */
export const MISSOES_DIA: readonly (readonly Missao[])[] = [
  // O texto e os jogos saem do dia (missaoDeAcerto): 2 jogos diferentes a cada dia.
  [m('d-acerto-1', 'acertos', 1, 'Acerte um dos 2 jogos de hoje'), m('d-acerto-2', 'acertos', 2, 'Acerte os 2 jogos de hoje')],
  [m('d-vitoria-1', 'vitorias', 1, 'Vença 1 partida ao vivo'), m('d-vitoria-2', 'vitorias', 2, 'Vença 2 partidas ao vivo'), m('d-vitoria-3', 'vitorias', 3, 'Vença 3 partidas ao vivo')],
  [m('d-vrank-1', 'vrank', 1, 'Vença 1 partida no competitivo'), m('d-vrank-2', 'vrank', 2, 'Vença 2 partidas no competitivo')],
];
export const MISSOES_SEMANA: readonly (readonly Missao[])[] = [
  [m('s-vdias-3', 'dias', 3, 'Vença em 3 dias diferentes'), m('s-vdias-4', 'dias', 4, 'Vença em 4 dias diferentes'), m('s-vdias-5', 'dias', 5, 'Vença em 5 dias diferentes')],
  [m('s-vitoria-6', 'vitorias', 6, 'Vença 6 partidas ao vivo'), m('s-vitoria-10', 'vitorias', 10, 'Vença 10 partidas ao vivo'), m('s-acerto-8', 'acertos', 8, 'Acerte 8 jogos diários')],
  [m('s-vrank-3', 'vrank', 3, 'Vença 3 partidas no competitivo'), m('s-vrank-5', 'vrank', 5, 'Vença 5 partidas no competitivo')],
];

/** Número estável a partir de um texto (FNV-1a). */
function semente(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
const sortear = (grupos: readonly (readonly Missao[])[], chave: string): Missao[] => grupos.map((g, i) => g[semente(`${chave}#${i}`) % g.length]);

/** As 3 missões de um dia (AAAA-MM-DD, Brasília): as mesmas para todo mundo. */
export const missoesDoDia = (dia: string): Missao[] =>
  sortear(MISSOES_DIA, `d:${dia}`).map((ms) => (ms.tipo === 'acertos' ? missaoDeAcerto(ms, dia) : ms));
/** As 3 missões de uma semana (a segunda-feira dela, AAAA-MM-DD). */
export const missoesDaSemana = (segunda: string): Missao[] => sortear(MISSOES_SEMANA, `s:${segunda}`);

/** O que o jogador fez, uma linha por jogo diário enviado ou partida ao vivo acabada. */
export interface FeitoPasse {
  dia: string;
  tipo: 'diaria' | 'partida';
  /** Acertou o jogo diário ou venceu a partida. */
  venceu?: boolean;
  /** Qual jogo diário (só os de acerto). */
  jogo?: JogoDeAcerto;
  rank?: boolean;
}

/** Quanto da missão já foi feito entre `de` e `ate` (dias, inclusive), sem passar de `n`. */
export function progressoMissao(ms: Missao, feitos: readonly FeitoPasse[], de: string, ate: string): number {
  const f = feitos.filter((x) => x.venceu && x.dia >= de && x.dia <= ate);
  const conta =
    ms.tipo === 'acertos'
      ? f.filter((x) => x.tipo === 'diaria' && (!ms.jogos || (x.jogo !== undefined && ms.jogos.includes(x.jogo)))).length
      : ms.tipo === 'vitorias'
        ? f.filter((x) => x.tipo === 'partida').length
        : ms.tipo === 'vrank'
          ? f.filter((x) => x.tipo === 'partida' && x.rank).length
          : new Set(f.map((x) => x.dia)).size;
  return Math.min(ms.n, conta);
}
