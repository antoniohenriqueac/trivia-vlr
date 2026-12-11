/**
 * Skins do avatar: peças especiais por cima do boneco (fundo animado, acessório na cabeça, moldura e mascote).
 * Aqui ficam só os nomes e a raridade (o servidor confere sem carregar o desenho); o desenho vem de
 * `src/ui/avatar-skins.ts`. A ordem das listas faz parte do código guardado: só acrescente no fim.
 * O índice 0 de cada lista é "sem".
 */
export type Raridade = 'raro' | 'epico' | 'lendario';
export const NOME_RARIDADE: Record<Raridade, string> = { raro: 'Raro', epico: 'Épico', lendario: 'Lendário' };

/** O que a meta de uma skin conta. */
export type TipoMeta = 'dias' | 'seguidos' | 'v1x1' | 'jrank' | 'vrank' | 'liga' | 'degrau' | 'amigos' | 'indicados';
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
    // Uma por divisão do competitivo (o degrau é liga × 3 + divisão − 1; Radiante não tem divisão).
    { id: 'ferro1', nome: 'Ferro 1', raridade: 'raro', meta: { tipo: 'degrau', n: 0 } },
    { id: 'ferro2', nome: 'Ferro 2', raridade: 'raro', meta: { tipo: 'degrau', n: 1 } },
    { id: 'ferro3', nome: 'Ferro 3', raridade: 'raro', meta: { tipo: 'degrau', n: 2 } },
    { id: 'bronze1', nome: 'Bronze 1', raridade: 'raro', meta: { tipo: 'degrau', n: 3 } },
    { id: 'bronze2', nome: 'Bronze 2', raridade: 'raro', meta: { tipo: 'degrau', n: 4 } },
    { id: 'bronze3', nome: 'Bronze 3', raridade: 'raro', meta: { tipo: 'degrau', n: 5 } },
    { id: 'prata1', nome: 'Prata 1', raridade: 'raro', meta: { tipo: 'degrau', n: 6 } },
    { id: 'prata2', nome: 'Prata 2', raridade: 'raro', meta: { tipo: 'degrau', n: 7 } },
    { id: 'prata3', nome: 'Prata 3', raridade: 'raro', meta: { tipo: 'degrau', n: 8 } },
    { id: 'ouro1', nome: 'Ouro 1', raridade: 'raro', meta: { tipo: 'degrau', n: 9 } },
    { id: 'ouro2', nome: 'Ouro 2', raridade: 'raro', meta: { tipo: 'degrau', n: 10 } },
    { id: 'ouro3', nome: 'Ouro 3', raridade: 'raro', meta: { tipo: 'degrau', n: 11 } },
    { id: 'platina1', nome: 'Platina 1', raridade: 'epico', meta: { tipo: 'degrau', n: 12 } },
    { id: 'platina2', nome: 'Platina 2', raridade: 'epico', meta: { tipo: 'degrau', n: 13 } },
    { id: 'platina3', nome: 'Platina 3', raridade: 'epico', meta: { tipo: 'degrau', n: 14 } },
    { id: 'diamante1', nome: 'Diamante 1', raridade: 'epico', meta: { tipo: 'degrau', n: 15 } },
    { id: 'diamante2', nome: 'Diamante 2', raridade: 'epico', meta: { tipo: 'degrau', n: 16 } },
    { id: 'diamante3', nome: 'Diamante 3', raridade: 'epico', meta: { tipo: 'degrau', n: 17 } },
    { id: 'ascendente1', nome: 'Ascendente 1', raridade: 'epico', meta: { tipo: 'degrau', n: 18 } },
    { id: 'ascendente2', nome: 'Ascendente 2', raridade: 'epico', meta: { tipo: 'degrau', n: 19 } },
    { id: 'ascendente3', nome: 'Ascendente 3', raridade: 'epico', meta: { tipo: 'degrau', n: 20 } },
    { id: 'imortal1', nome: 'Imortal 1', raridade: 'lendario', meta: { tipo: 'degrau', n: 21 } },
    { id: 'imortal2', nome: 'Imortal 2', raridade: 'lendario', meta: { tipo: 'degrau', n: 22 } },
    { id: 'imortal3', nome: 'Imortal 3', raridade: 'lendario', meta: { tipo: 'degrau', n: 23 } },
    { id: 'radiante', nome: 'Radiante', raridade: 'lendario', meta: { tipo: 'degrau', n: 24 } },
    // A sequência de dias (o foguinho). Entram no fim da lista: a posição de cada borda fica no código do avatar.
    { id: 'faisca', nome: 'Faísca', raridade: 'raro', meta: { tipo: 'seguidos', n: 3 } },
    { id: 'chama', nome: 'Chama', raridade: 'raro', meta: { tipo: 'seguidos', n: 7 } },
    { id: 'fogueira', nome: 'Fogueira', raridade: 'epico', meta: { tipo: 'seguidos', n: 30 } },
    { id: 'incendio', nome: 'Incêndio', raridade: 'lendario', meta: { tipo: 'seguidos', n: 100 } },
    { id: 'fenix', nome: 'Fênix', raridade: 'lendario', meta: { tipo: 'seguidos', n: 365 } },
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

/** O nome de um degrau do competitivo ("Bronze 2"; Radiante não tem divisão). */
const nomeDegrau = (d: number) => (d >= 24 ? 'Radiante' : `${NOMES_LIGA[Math.floor(d / 3)]} ${(d % 3) + 1}`);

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
    case 'degrau':
      return `Chegue a ${nomeDegrau(m.n)} no competitivo`;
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
  if (m.tipo === 'degrau') return p.degrau < 0 ? 'você ainda não tem liga' : `você está em ${nomeDegrau(p.degrau)}`;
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

/** O degrau do competitivo (liga × 3 + divisão − 1; Radiante = 24); -1 sem liga. Igual ao do servidor. */
export const degrauDe = (liga: number | null | undefined, divisao: number | null | undefined): number =>
  liga == null || liga < 0 ? -1 : liga >= 8 ? 24 : liga * 3 + Math.min(3, Math.max(1, divisao ?? 1)) - 1;

/** As bordas de liga, do degrau mais baixo ao mais alto (`i` = a posição em `SKINS.borda`). */
export const BORDAS_DE_LIGA: { i: number; nome: string; degrau: number }[] = (SKINS.borda as readonly ItemSkin[])
  .map((item, i) => ({ i, nome: item.nome, degrau: item.meta?.tipo === 'degrau' ? item.meta.n : -1 }))
  .filter((x) => x.degrau >= 0)
  .sort((a, b) => a.degrau - b.degrau);

/** As bordas da sequência de dias (o foguinho), da mais fácil à mais difícil. */
export const BORDAS_DE_FOGO: { i: number; nome: string; dias: number }[] = (SKINS.borda as readonly ItemSkin[])
  .map((item, i) => ({ i, nome: item.nome, dias: item.meta?.tipo === 'seguidos' ? item.meta.n : 0 }))
  .filter((x) => x.dias > 0)
  .sort((a, b) => a.dias - b.dias);
