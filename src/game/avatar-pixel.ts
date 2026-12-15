/**
 * Avatar em pixel art ("av:x:<fundo>.<cabelo>.<cabeca>.<roupa>.<calca>.<tenis>.<costas>.<pele>"): um boneco montado
 * com camadas geradas no PixelLab (public/pixel/avatar/), todas do mesmo tamanho (96x96) e alinhadas pixel a
 * pixel, empilhadas na ordem de PECAS_PIXEL. Aqui ficam só os nomes das peças (o servidor valida sem
 * carregar o desenho); o desenho vem de `src/ui/avatar-pixel.ts`.
 * A ordem das peças e das listas faz parte do código guardado: só acrescente no fim.
 */

import { FUNDOS_AVATAR } from './avatar';
import { SKINS } from './skins';

export interface ItemPixel {
  /** Nome do arquivo em public/pixel/avatar/ (sem .png); '' = nenhum. */
  arq: string;
  nome: string;
  /** Peça de cabeça que cobre o cabelo inteiro (o cabelo não é desenhado). */
  escondeCabelo?: boolean;
}

const SEM: ItemPixel = { arq: '', nome: 'Nenhum' };

/** As peças, na ordem do código. O fundo usa as cores de FUNDOS_AVATAR. */
export const PECAS_PIXEL = {
  cabelo: [
    { arq: 'cabelo-castanho', nome: 'Castanho curto' },
    { arq: 'cabelo-rosa', nome: 'Rosa com rabo de cavalo' },
    { arq: 'cabelo-azul', nome: 'Azul espetado' },
    { ...SEM, nome: 'Careca' },
    { arq: 'cabelo-preto-longo', nome: 'Preto longo' },
    { arq: 'cabelo-black-power', nome: 'Black power' },
    { arq: 'cabelo-loiro-chanel', nome: 'Loiro chanel' },
    { arq: 'cabelo-ruivo', nome: 'Ruivo bagunçado' },
    { arq: 'cabelo-verde-coques', nome: 'Verde com coques' },
    { arq: 'cabelo-moicano', nome: 'Moicano vermelho' },
  ],
  cabeca: [
    SEM,
    { arq: 'cabeca-bone', nome: 'Boné' },
    { arq: 'cabeca-capuz-sapo', nome: 'Capuz de sapo', escondeCabelo: true },
    { arq: 'cabeca-cartola', nome: 'Cartola' },
    { arq: 'cabeca-gorro', nome: 'Gorro' },
    { arq: 'cabeca-headset', nome: 'Headset gamer' },
    { arq: 'cabeca-bandana', nome: 'Bandana' },
    { arq: 'cabeca-cowboy', nome: 'Chapéu de cowboy' },
    { arq: 'cabeca-mago', nome: 'Chapéu de mago' },
    { arq: 'cabeca-coroa', nome: 'Coroa' },
    { arq: 'cabeca-raposa', nome: 'Capuz de raposa' },
    { arq: 'cabeca-boina', nome: 'Boina lilás' },
    { arq: 'cabeca-capacete-obra', nome: 'Capacete de obra' },
    { arq: 'cabeca-visor', nome: 'Visor de LED' },
    { arq: 'cabeca-astronauta', nome: 'Capacete de astronauta' },
    { arq: 'cabeca-faixa', nome: 'Faixa de academia' },
    { arq: 'cabeca-oculos-rock', nome: 'Óculos de roqueiro' },
    { arq: 'cabeca-headset-caster', nome: 'Headset de caster' },
    { arq: 'cabeca-oculos-duelista', nome: 'Óculos táticos' },
    { arq: 'cabeca-mascara-gas', nome: 'Máscara de gás' },
    { arq: 'cabeca-capacete-sentinela', nome: 'Capacete tático' },
    { arq: 'cabeca-oculos-rastreio', nome: 'Óculos de rastreio' },
  ],
  roupa: [
    { arq: 'roupa-camiseta', nome: 'Camiseta branca' },
    { arq: 'roupa-jaqueta', nome: 'Jaqueta universitária' },
    { arq: 'roupa-moletom', nome: 'Moletom amarelo' },
    { arq: 'roupa-jaqueta-couro', nome: 'Jaqueta de couro' },
    { arq: 'roupa-jaqueta-militar', nome: 'Jaqueta militar' },
    { arq: 'roupa-listrada', nome: 'Camisa listrada' },
    { arq: 'roupa-agasalho-roxo', nome: 'Agasalho roxo' },
    { arq: 'roupa-regata-basquete', nome: 'Regata de basquete' },
    { arq: 'roupa-raposa', nome: 'Jaqueta neon' },
    { arq: 'roupa-cardigan', nome: 'Cardigã com poções' },
    { arq: 'roupa-colete-obra', nome: 'Colete de obra' },
    { arq: 'roupa-circuito', nome: 'Moletom de circuitos' },
    { arq: 'roupa-astronauta', nome: 'Traje espacial' },
    { arq: 'roupa-regata-academia', nome: 'Regata de academia' },
    { arq: 'roupa-camiseta-banda', nome: 'Camiseta de banda' },
    { arq: 'roupa-blazer', nome: 'Blazer com gravata' },
    { arq: 'roupa-jaqueta-duelista', nome: 'Jaqueta de duelista' },
    { arq: 'roupa-sobretudo', nome: 'Sobretudo de controlador' },
    { arq: 'roupa-colete-tatico', nome: 'Colete de sentinela' },
    { arq: 'roupa-casaco-cacador', nome: 'Casaco de iniciador' },
  ],
  calca: [
    { arq: 'calca-jeans', nome: 'Calça jeans' },
    { arq: 'calca-bermuda', nome: 'Bermuda preta' },
    { arq: 'calca-caqui', nome: 'Calça cáqui' },
    { arq: 'calca-moletom-vermelha', nome: 'Calça de moletom vermelha' },
    { arq: 'calca-saia-xadrez', nome: 'Saia xadrez' },
    { arq: 'calca-short-academia', nome: 'Short de academia' },
    { arq: 'calca-preta-rasgada', nome: 'Calça preta rasgada' },
    { arq: 'calca-social', nome: 'Calça social' },
  ],
  tenis: [
    { arq: 'tenis-branco', nome: 'Tênis branco' },
    { arq: 'tenis-vermelho', nome: 'Tênis vermelho' },
    { arq: 'tenis-coturno', nome: 'Coturno' },
    { arq: 'tenis-galocha', nome: 'Galocha amarela' },
    { arq: 'tenis-sapato-social', nome: 'Sapato social' },
  ],
  costas: [
    SEM,
    { arq: 'costas-mochila', nome: 'Mochila' },
    { arq: 'costas-asas', nome: 'Asas de anjo' },
    { arq: 'costas-capa', nome: 'Capa vermelha' },
    { arq: 'costas-cauda-raposa', nome: 'Cauda de raposa' },
    { arq: 'costas-cesta', nome: 'Cesta de ervas' },
    { arq: 'costas-ferramentas', nome: 'Caixa de ferramentas' },
    { arq: 'costas-antena', nome: 'Mochila com antenas' },
    { arq: 'costas-jetpack', nome: 'Jetpack' },
    { arq: 'costas-barra', nome: 'Barra com anilhas' },
    { arq: 'costas-guitarra', nome: 'Guitarra' },
    { arq: 'costas-facas', nome: 'Facas táticas' },
    { arq: 'costas-fumaca', nome: 'Granadas de fumaça' },
    { arq: 'costas-torreta', nome: 'Torreta dobrável' },
    { arq: 'costas-sinalizadores', nome: 'Sinalizadores' },
  ],
  /** O corpo (a primeira camada) em cada tom de pele: os outros tons são o corpo do PixelLab recolorido. */
  pele: [
    { arq: 'corpo', nome: 'Pele 1' },
    { arq: 'corpo-pele-2', nome: 'Pele 2' },
    { arq: 'corpo-pele-3', nome: 'Pele 3' },
    { arq: 'corpo-pele-4', nome: 'Pele 4' },
    { arq: 'corpo-pele-5', nome: 'Pele 5' },
    { arq: 'corpo-pele-6', nome: 'Pele 6' },
  ],
} as const satisfies Record<string, readonly ItemPixel[]>;

export type PecaPixel = keyof typeof PECAS_PIXEL;
export const ORDEM_PIXEL = Object.keys(PECAS_PIXEL) as PecaPixel[];
/** Ordem de desenho (de baixo para cima), depois do corpo. */
export const CAMADAS_PIXEL: readonly PecaPixel[] = ['calca', 'tenis', 'roupa', 'costas', 'cabelo', 'cabeca'];

/**
 * O que o boneco inteiro faz no hub e no perfil: 0 = gira pelos 8 ângulos; as outras são animações de frente
 * (public/pixel/avatar/pose-<id>/, uma tira de `quadros` quadros por camada). Só acrescente no fim.
 */
export interface PosePixel {
  id: string;
  nome: string;
  quadros: number;
  /** Pose só de um corpo especial (o id em ESPECIAIS_PIXEL): nos outros bonecos, ele gira. */
  soEspecial?: string;
}
export const POSES_PIXEL: readonly PosePixel[] = [
  { id: 'giro', nome: 'Girando', quadros: 8 },
  { id: 'double-biceps', nome: 'Double bíceps', quadros: 7 },
  { id: 'comemorar', nome: 'Comemorar', quadros: 9 },
  { id: 'acenar', nome: 'Mãos pra cima', quadros: 7 },
  { id: 'danca', nome: 'Dancinha', quadros: 9 },
  { id: 'edaanca', nome: 'E daança', quadros: 8, soEspecial: 'soca-fofo' },
];

/** A posição de uma pose em POSES_PIXEL pelo id (0 = giro, se não achar). */
export const indicePose = (id: string) => Math.max(0, POSES_PIXEL.findIndex((p) => p.id === id));
/** A pose vale para este boneco? (as de um corpo especial só com ele) */
export const poseServe = (p: PosePixel, b: BonecoPixel) => !p.soEspecial || ESPECIAIS_PIXEL[b.especial ?? 0]?.id === p.soEspecial;

/**
 * Corpos inteiros, desenhados de uma vez (não aceitam as peças): no lugar das camadas vai o arquivo
 * "especial-<id>" (ou "especial-<id>-pele-<n>" nos outros tons). Só acrescente no fim.
 */
export interface EspecialPixel {
  id: string;
  nome: string;
  /** Só para quem o dono do site liberar (no painel de usuários): a skin de uma pessoa real, com autorização dela. */
  exclusivo?: boolean;
  /** Um tom de pele só (o da pessoa): a aba Pele não muda o desenho. */
  semTons?: boolean;
}
export const ESPECIAIS_PIXEL: readonly EspecialPixel[] = [
  { id: '', nome: 'Nenhum' },
  { id: 'marombeiro', nome: 'Marombeiro' },
  { id: 'soca-fofo', nome: 'Soca Fofo', exclusivo: true, semTons: true },
];

/** O id da skin exclusiva (guardado em player_skins, como as outras skins ganhas). */
export const idExclusivo = (id: string) => `exclusivo:${id}`;
/** As skins exclusivas, para o painel do dono. */
export const EXCLUSIVOS_PIXEL = ESPECIAIS_PIXEL.filter((e) => e.exclusivo).map((e) => ({ id: idExclusivo(e.id), nome: e.nome }));
/** A skin exclusiva que um código de avatar usa; null se não usa nenhuma. */
export function exclusivoDoAvatar(s: unknown): string | null {
  const e = lerPixel(s)?.especial;
  const esp = e ? ESPECIAIS_PIXEL[e] : null;
  return esp?.exclusivo ? idExclusivo(esp.id) : null;
}

/**
 * `borda`: a borda em volta do avatar (posição em SKINS.borda; sem ela ou 0 = sem borda). `pose`: em POSES_PIXEL.
 * `especial`: em ESPECIAIS_PIXEL (as peças ficam guardadas, mas não aparecem).
 */
export type BonecoPixel = { fundo: number; borda?: number; pose?: number; especial?: number } & Record<PecaPixel, number>;

export const PIXEL_PADRAO: BonecoPixel = { fundo: 6, cabelo: 0, cabeca: 0, roupa: 0, calca: 0, tenis: 0, costas: 0, pele: 0 };

/** O código do boneco; com borda, pose ou corpo especial, ganha um final "~<borda>[.<pose>[.<especial>]]". */
export function codigoPixel(b: BonecoPixel): string {
  const fim = [b.borda ?? 0, b.pose ?? 0, b.especial ?? 0];
  while (fim.length && !fim[fim.length - 1]) fim.pop();
  return `av:x:${[b.fundo, ...ORDEM_PIXEL.map((k) => b[k])].join('.')}${fim.length ? `~${fim.join('.')}` : ''}`;
}

const RE_PIXEL = /^av:x:(\d{1,2}(?:\.\d{1,2})*)(?:~(\d{1,2})(?:\.(\d{1,2})(?:\.(\d{1,2}))?)?)?$/;

/** Lê um código de avatar em pixel art; null se não for um (ou alguma peça estiver fora da lista). */
export function lerPixel(s: unknown): BonecoPixel | null {
  const m = typeof s === 'string' && s.length <= 40 ? RE_PIXEL.exec(s) : null;
  if (!m) return null;
  const n = m[1].split('.').map(Number);
  if (n.length !== ORDEM_PIXEL.length + 1 || n[0] >= FUNDOS_AVATAR.length) return null;
  const b = { fundo: n[0] } as BonecoPixel;
  for (let i = 0; i < ORDEM_PIXEL.length; i++) {
    const k = ORDEM_PIXEL[i];
    if (n[i + 1] >= PECAS_PIXEL[k].length) return null;
    b[k] = n[i + 1];
  }
  if (m[2]) {
    const borda = Number(m[2]);
    if (borda >= SKINS.borda.length) return null;
    if (borda > 0) b.borda = borda;
  }
  if (m[3]) {
    const pose = Number(m[3]);
    if (pose >= POSES_PIXEL.length) return null;
    if (pose > 0) b.pose = pose;
  }
  if (m[4]) {
    const especial = Number(m[4]);
    if (especial >= ESPECIAIS_PIXEL.length) return null;
    if (especial > 0) b.especial = especial;
  }
  return b;
}

/** Os arquivos das camadas, de baixo para cima (o corpo primeiro). */
export function camadasPixel(b: BonecoPixel): string[] {
  const esp = b.especial ? ESPECIAIS_PIXEL[b.especial] : null;
  if (esp) return [`especial-${esp.id}${b.pele && !esp.semTons ? `-pele-${b.pele + 1}` : ''}`];
  const cabeca: ItemPixel = PECAS_PIXEL.cabeca[b.cabeca];
  return [
    PECAS_PIXEL.pele[b.pele].arq,
    ...CAMADAS_PIXEL.filter((k) => !(k === 'cabelo' && cabeca.escondeCabelo))
      .map((k) => (PECAS_PIXEL[k][b[k]] as ItemPixel).arq)
      .filter(Boolean),
  ];
}

/** Um boneco sorteado (botão "Aleatório"). */
export function pixelAleatorio(rand: () => number = Math.random): BonecoPixel {
  const b = { fundo: Math.floor(rand() * FUNDOS_AVATAR.length) } as BonecoPixel;
  for (const k of ORDEM_PIXEL) b[k] = Math.floor(rand() * PECAS_PIXEL[k].length);
  // Chapéu e algo nas costas ficam para metade dos sorteios (senão quase todo boneco sairia de chapéu).
  if (rand() < 0.5) b.cabeca = 0;
  if (rand() < 0.6) b.costas = 0;
  return b;
}

/** Personagens do Trivia VLR: conjuntos prontos (originais) que o editor veste com um clique, mantendo pele e fundo. */
export interface ConjuntoPixel {
  id: string;
  nome: string;
  pecas: Partial<Record<PecaPixel, string>>;
  /** A pose que o personagem já faz (posição em POSES_PIXEL). */
  pose?: number;
  /** Corpo inteiro (posição em ESPECIAIS_PIXEL); sem ele, o personagem tira o corpo especial. */
  especial?: number;
}
export const CONJUNTOS_PIXEL: readonly ConjuntoPixel[] = [
  { id: 'raposa', nome: 'Raposa Neon', pecas: { cabelo: 'cabelo-ruivo', cabeca: 'cabeca-raposa', roupa: 'roupa-raposa', calca: 'calca-bermuda', tenis: 'tenis-coturno', costas: 'costas-cauda-raposa' } },
  { id: 'herbalista', nome: 'Herbalista', pecas: { cabelo: 'cabelo-preto-longo', cabeca: 'cabeca-boina', roupa: 'roupa-cardigan', calca: 'calca-saia-xadrez', tenis: 'tenis-branco', costas: 'costas-cesta' } },
  { id: 'operario', nome: 'Operário', pecas: { cabelo: 'cabelo-castanho', cabeca: 'cabeca-capacete-obra', roupa: 'roupa-colete-obra', calca: 'calca-caqui', tenis: 'tenis-coturno', costas: 'costas-ferramentas' } },
  { id: 'hacker', nome: 'Hacker', pecas: { cabelo: 'cabelo-verde-coques', cabeca: 'cabeca-visor', roupa: 'roupa-circuito', calca: 'calca-jeans', tenis: 'tenis-branco', costas: 'costas-antena' } },
  { id: 'marombeiro', nome: 'Marombeiro', pecas: { cabelo: 'cabelo-castanho', cabeca: 'cabeca-faixa', roupa: 'roupa-regata-academia', calca: 'calca-short-academia', tenis: 'tenis-branco', costas: 'costas-barra' }, especial: 1 },
  { id: 'roqueiro', nome: 'Roqueiro', pecas: { cabelo: 'cabelo-moicano', cabeca: 'cabeca-oculos-rock', roupa: 'roupa-camiseta-banda', calca: 'calca-preta-rasgada', tenis: 'tenis-coturno', costas: 'costas-guitarra' } },
  { id: 'caster', nome: 'Caster', pecas: { cabelo: 'cabelo-castanho', cabeca: 'cabeca-headset-caster', roupa: 'roupa-blazer', calca: 'calca-social', tenis: 'tenis-sapato-social', costas: '' } },
  { id: 'soca-fofo', nome: 'Soca Fofo', pecas: {}, especial: 2 },
  { id: 'duelista', nome: 'Duelista', pecas: { cabelo: 'cabelo-azul', cabeca: 'cabeca-oculos-duelista', roupa: 'roupa-jaqueta-duelista', calca: 'calca-preta-rasgada', tenis: 'tenis-coturno', costas: 'costas-facas' } },
  { id: 'controlador', nome: 'Controlador', pecas: { cabelo: 'cabelo-preto-longo', cabeca: 'cabeca-mascara-gas', roupa: 'roupa-sobretudo', calca: 'calca-social', tenis: 'tenis-coturno', costas: 'costas-fumaca' } },
  { id: 'sentinela', nome: 'Sentinela', pecas: { cabelo: 'cabelo-loiro-chanel', cabeca: 'cabeca-capacete-sentinela', roupa: 'roupa-colete-tatico', calca: 'calca-caqui', tenis: 'tenis-coturno', costas: 'costas-torreta' } },
  { id: 'iniciador', nome: 'Iniciador', pecas: { cabelo: 'cabelo-ruivo', cabeca: 'cabeca-oculos-rastreio', roupa: 'roupa-casaco-cacador', calca: 'calca-caqui', tenis: 'tenis-coturno', costas: 'costas-sinalizadores' } },
  { id: 'astronauta', nome: 'Astronauta', pecas: { cabelo: 'cabelo-loiro-chanel', cabeca: 'cabeca-astronauta', roupa: 'roupa-astronauta', calca: 'calca-caqui', tenis: 'tenis-galocha', costas: 'costas-jetpack' } },
];

/** O personagem que precisa de uma skin exclusiva (null se é de todo mundo). */
export function exclusivoDoConjunto(c: ConjuntoPixel): string | null {
  const esp = c.especial ? ESPECIAIS_PIXEL[c.especial] : null;
  return esp?.exclusivo ? idExclusivo(esp.id) : null;
}

/** Veste um conjunto: cada peça dele pelo arquivo; o resto (pele, fundo) fica como está. */
export function vestirConjunto(b: BonecoPixel, c: ConjuntoPixel): BonecoPixel {
  const r = { ...b };
  if (c.pose !== undefined) r.pose = c.pose;
  if (c.especial) r.especial = c.especial;
  else delete r.especial;
  for (const [k, arq] of Object.entries(c.pecas) as [PecaPixel, string][]) {
    const i = (PECAS_PIXEL[k] as readonly ItemPixel[]).findIndex((x) => x.arq === arq);
    if (i >= 0) r[k] = i;
  }
  return r;
}
