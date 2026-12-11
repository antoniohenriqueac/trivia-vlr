/**
 * Skins do avatar: peças especiais por cima do boneco (fundo animado, acessório na cabeça, moldura e mascote).
 * Aqui ficam só os nomes e a raridade (o servidor confere sem carregar o desenho); o desenho vem de
 * `src/ui/avatar-skins.ts`. A ordem das listas faz parte do código guardado: só acrescente no fim.
 * O índice 0 de cada lista é "sem".
 */
export type Raridade = 'raro' | 'epico' | 'lendario';
export const NOME_RARIDADE: Record<Raridade, string> = { raro: 'Raro', epico: 'Épico', lendario: 'Lendário' };

/** O que a meta de uma skin conta. */
export type TipoMeta = 'dias' | 'seguidos' | 'v1x1' | 'jrank' | 'vrank' | 'liga' | 'amigos' | 'indicados';
export interface MetaSkin {
  tipo: TipoMeta;
  n: number;
}
/** Os números do jogador que as metas olham (o servidor calcula). */
export type ProgressoSkins = Record<TipoMeta, number>;

export interface ItemSkin {
  id: string;
  nome: string;
  raridade?: Raridade;
  /** Como se ganha (as peças "sem" não têm). */
  meta?: MetaSkin;
}

export const SKINS = {
  fundo: [
    { id: 'sem', nome: 'Normal' },
    { id: 'neon', nome: 'Grade neon', raridade: 'raro', meta: { tipo: 'dias', n: 3 } },
    { id: 'confete', nome: 'Confete', raridade: 'raro', meta: { tipo: 'amigos', n: 1 } },
    { id: 'galaxia', nome: 'Galáxia', raridade: 'epico', meta: { tipo: 'dias', n: 30 } },
    { id: 'chamas', nome: 'Chamas', raridade: 'epico', meta: { tipo: 'v1x1', n: 10 } },
    { id: 'tempestade', nome: 'Tempestade', raridade: 'epico', meta: { tipo: 'vrank', n: 25 } },
    { id: 'radiante', nome: 'Radiante', raridade: 'lendario', meta: { tipo: 'liga', n: 8 } },
    { id: 'holo', nome: 'Holográfico', raridade: 'lendario', meta: { tipo: 'dias', n: 200 } },
    { id: 'brasas', nome: 'Brasas', raridade: 'epico', meta: { tipo: 'seguidos', n: 14 } },
    { id: 'aurora', nome: 'Aurora', raridade: 'lendario', meta: { tipo: 'seguidos', n: 100 } },
  ],
  acessorio: [
    { id: 'sem', nome: 'Sem' },
    { id: 'gato', nome: 'Orelhas de gato', raridade: 'raro', meta: { tipo: 'dias', n: 7 } },
    { id: 'festa', nome: 'Chapéu de festa', raridade: 'raro', meta: { tipo: 'v1x1', n: 1 } },
    { id: 'headset', nome: 'Headset gamer', raridade: 'raro', meta: { tipo: 'jrank', n: 5 } },
    { id: 'chifres', nome: 'Chifres', raridade: 'epico', meta: { tipo: 'v1x1', n: 30 } },
    { id: 'aureola', nome: 'Auréola', raridade: 'epico', meta: { tipo: 'dias', n: 60 } },
    { id: 'antenas', nome: 'Antenas alien', raridade: 'epico', meta: { tipo: 'amigos', n: 10 } },
    { id: 'coroa', nome: 'Coroa', raridade: 'lendario', meta: { tipo: 'liga', n: 7 } },
    { id: 'chama', nome: 'Cabeça em chamas', raridade: 'lendario', meta: { tipo: 'vrank', n: 150 } },
    { id: 'chamaazul', nome: 'Chama azul', raridade: 'lendario', meta: { tipo: 'seguidos', n: 60 } },
  ],
  moldura: [
    { id: 'sem', nome: 'Sem' },
    { id: 'ouro', nome: 'Ouro', raridade: 'raro', meta: { tipo: 'liga', n: 3 } },
    { id: 'gelo', nome: 'Gelo', raridade: 'raro', meta: { tipo: 'dias', n: 14 } },
    { id: 'neon', nome: 'Neon pulsante', raridade: 'epico', meta: { tipo: 'liga', n: 4 } },
    { id: 'louros', nome: 'Louros', raridade: 'epico', meta: { tipo: 'vrank', n: 50 } },
    { id: 'arcoiris', nome: 'Arco-íris girando', raridade: 'lendario', meta: { tipo: 'dias', n: 100 } },
    { id: 'fogo', nome: 'Anel de fogo', raridade: 'lendario', meta: { tipo: 'liga', n: 6 } },
    { id: 'cometa', nome: 'Cometa em órbita', raridade: 'epico', meta: { tipo: 'seguidos', n: 30 } },
  ],
  mascote: [
    { id: 'sem', nome: 'Sem' },
    { id: 'pintinho', nome: 'Pintinho', raridade: 'raro', meta: { tipo: 'dias', n: 5 } },
    { id: 'gato', nome: 'Gatinho', raridade: 'raro', meta: { tipo: 'amigos', n: 3 } },
    { id: 'raposa', nome: 'Raposa', raridade: 'epico', meta: { tipo: 'dias', n: 45 } },
    { id: 'fantasma', nome: 'Fantasma', raridade: 'epico', meta: { tipo: 'v1x1', n: 50 } },
    { id: 'robo', nome: 'Robô', raridade: 'epico', meta: { tipo: 'liga', n: 5 } },
    { id: 'dragao', nome: 'Dragão', raridade: 'lendario', meta: { tipo: 'dias', n: 365 } },
    { id: 'foguinho', nome: 'Foguinho', raridade: 'raro', meta: { tipo: 'seguidos', n: 7 } },
  ],
  // Bordas: saem para fora do círculo do avatar e evoluem por nível (cada nível é uma peça).
  borda: [
    { id: 'sem', nome: 'Sem' },
    { id: 'anfitriao1', nome: 'Anfitrião I', raridade: 'raro', meta: { tipo: 'indicados', n: 1 } },
    { id: 'anfitriao2', nome: 'Anfitrião II', raridade: 'epico', meta: { tipo: 'indicados', n: 5 } },
    { id: 'anfitriao3', nome: 'Anfitrião III', raridade: 'lendario', meta: { tipo: 'indicados', n: 20 } },
    // Uma por liga do competitivo.
    { id: 'ferro', nome: 'Ferro', raridade: 'raro', meta: { tipo: 'liga', n: 0 } },
    { id: 'bronze', nome: 'Bronze', raridade: 'raro', meta: { tipo: 'liga', n: 1 } },
    { id: 'prata', nome: 'Prata', raridade: 'raro', meta: { tipo: 'liga', n: 2 } },
    { id: 'ouro', nome: 'Ouro', raridade: 'raro', meta: { tipo: 'liga', n: 3 } },
    { id: 'platina', nome: 'Platina', raridade: 'epico', meta: { tipo: 'liga', n: 4 } },
    { id: 'diamante', nome: 'Diamante', raridade: 'epico', meta: { tipo: 'liga', n: 5 } },
    { id: 'ascendente', nome: 'Ascendente', raridade: 'epico', meta: { tipo: 'liga', n: 6 } },
    { id: 'imortal', nome: 'Imortal', raridade: 'lendario', meta: { tipo: 'liga', n: 7 } },
    { id: 'radiante', nome: 'Radiante', raridade: 'lendario', meta: { tipo: 'liga', n: 8 } },
  ],
} as const satisfies Record<string, readonly ItemSkin[]>;

export type PecaSkin = keyof typeof SKINS;
export const ORDEM_SKIN = Object.keys(SKINS) as PecaSkin[];
/** As skins de um avatar: o índice de cada peça (0 = sem). */
export type Skin = Record<PecaSkin, number>;
export const SEM_SKIN: Skin = { fundo: 0, acessorio: 0, moldura: 0, mascote: 0, borda: 0 };

/** A raridade mais alta entre as peças do avatar (null = nenhuma skin). */
export function raridadeDaSkin(s: Skin): Raridade | null {
  const ordem: Raridade[] = ['raro', 'epico', 'lendario'];
  let melhor = -1;
  for (const k of ORDEM_SKIN) {
    const r = (SKINS[k][s[k]] as ItemSkin | undefined)?.raridade;
    if (r) melhor = Math.max(melhor, ordem.indexOf(r));
  }
  return melhor < 0 ? null : ordem[melhor];
}

/** O nome de uma skin para guardar quem tem ("fundo:neon"). */
export const idSkin = (peca: PecaSkin, i: number) => `${peca}:${SKINS[peca][i].id}`;

/** Todas as skins que se ganham, com a peça e a posição na lista. */
export const TODAS_SKINS: { peca: PecaSkin; i: number; item: ItemSkin }[] = ORDEM_SKIN.flatMap((peca) =>
  (SKINS[peca] as readonly ItemSkin[]).map((item, i) => ({ peca, i, item })).filter((x) => x.i > 0),
);

const NOMES_LIGA = ['Ferro', 'Bronze', 'Prata', 'Ouro', 'Platina', 'Diamante', 'Ascendente', 'Imortal', 'Radiante'];

/** A meta em palavras ("Jogue 30 dias de jogos diários"). */
export function textoMeta(m: MetaSkin): string {
  const s = m.n === 1 ? '' : 's';
  switch (m.tipo) {
    case 'dias':
      return `Jogue ${m.n} dias de jogos diários`;
    case 'seguidos':
      return `Jogue ${m.n} dias seguidos de jogos diários (o foguinho do topo)`;
    case 'v1x1':
      return `Vença ${m.n} partida${s} de 1x1 ao vivo`;
    case 'jrank':
      return `Jogue ${m.n} partida${s} no competitivo`;
    case 'vrank':
      return `Vença ${m.n} partida${s} no competitivo`;
    case 'liga':
      return `Chegue à liga ${NOMES_LIGA[m.n] ?? m.n} no competitivo`;
    case 'indicados':
      return m.n === 1 ? 'Indique 1 amigo que jogue 3 dias' : `Indique ${m.n} amigos que joguem 3 dias cada`;
    case 'amigos':
      return m.n === 1 ? 'Adicione 1 amigo' : `Tenha ${m.n} amigos`;
  }
}

/** Quanto falta, em palavras (vazio para a liga, que não é uma contagem). */
export function textoProgresso(m: MetaSkin, p: ProgressoSkins): string {
  if (m.tipo === 'liga') return p.liga < 0 ? 'você ainda não tem liga' : `você está na liga ${NOMES_LIGA[p.liga] ?? p.liga}`;
  if (m.tipo === 'seguidos') return `seu recorde é ${Math.min(p.seguidos, m.n)} de ${m.n}`;
  return `você tem ${Math.min(p[m.tipo], m.n)} de ${m.n}`;
}

export const metaBatida = (m: MetaSkin, p: ProgressoSkins) => p[m.tipo] >= m.n;

/** As skins (ids) cuja meta o progresso já bate. */
export const skinsBatidas = (p: ProgressoSkins): string[] => TODAS_SKINS.filter((x) => x.item.meta && metaBatida(x.item.meta, p)).map((x) => idSkin(x.peca, x.i));

/** As peças de uma skin que a pessoa NÃO tem (ids); vazio = pode usar. */
export const skinsFaltando = (s: Skin, tenho: ReadonlySet<string>): string[] => ORDEM_SKIN.filter((k) => s[k] > 0 && !tenho.has(idSkin(k, s[k]))).map((k) => idSkin(k, s[k]));

/** Indique um amigo: quantos dias de diário o indicado precisa jogar para a indicação valer. */
export const DIAS_INDICADO = 3;
/** As skins do "indique um amigo", da mais fácil para a mais difícil. */
export const SKINS_INDICACAO = TODAS_SKINS.filter((x) => x.item.meta?.tipo === 'indicados').sort((a, b) => a.item.meta!.n - b.item.meta!.n);
