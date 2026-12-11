/**
 * Mapas no chat da live (código puro, testado em tests/mapas-chat.test.ts).
 *
 * O streamer mostra a foto e o chat responde `!r <callout>` (ex.: `!r a main`, `!r mid top`).
 * O texto é casado com os NOMES OFICIAIS dos callouts daquele mapa; cada pessoa tem uma
 * resposta por rodada (a última vale). No fim da rodada o servidor diz quantos pontos vale
 * cada callout citado (pela distância até o lugar certo) e cada pessoa ganha os pontos do seu.
 */

export const PREFIXO_PADRAO = '!r';
export const TEMPOS_CHAT = [20, 30, 45, 60];

/** Sem acento, minúsculo, só letras/números separados por um espaço. */
export const normalizar = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** "!r a main" → "a main"; mensagem sem o comando → null. */
export function lerComando(texto: string, prefixo = PREFIXO_PADRAO): string | null {
  const t = texto.trim();
  const p = prefixo.trim().toLowerCase();
  if (!p || t.length <= p.length || t.slice(0, p.length).toLowerCase() !== p || !/\s/.test(t[p.length])) return null;
  const resto = t.slice(p.length).trim();
  return resto ? resto.slice(0, 60) : null;
}

export type ComandoMod = 'pular' | 'pausar' | 'continuar' | 'fim' | 'proxima';
const COMANDOS_MOD: Record<string, ComandoMod> = {
  pular: 'pular',
  pausar: 'pausar',
  pause: 'pausar',
  continuar: 'continuar',
  voltar: 'continuar',
  fim: 'fim',
  proxima: 'proxima',
};

/**
 * Comando de moderador: "!pular", "!pausar", "!continuar"/"!voltar", "!fim", "!proxima"/"!próxima".
 * Só a palavra (sem texto depois); maiúsculas e acentos não importam. Quem pode usar é a página que decide.
 */
export function lerComandoMod(texto: string): ComandoMod | null {
  const m = /^!(\S+)$/.exec(texto.trim());
  return m ? (COMANDOS_MOD[normalizar(m[1])] ?? null) : null;
}

/** Apelidos comuns do chat → como aparecem nos nomes oficiais. */
const SINONIMOS: [RegExp, string][] = [
  [/\bdef\b|\bdefensor\b|\bdefesa\b|\bct\b/g, 'defender side'],
  [/\batk\b|\batacante\b|\bataque\b|\btr\b|\bt\b/g, 'attacker side'],
  [/\bbase\b|\bspawnzinho\b/g, 'spawn'],
  [/\bmeio\b|\bmeia\b/g, 'mid'],
  [/\bbomb\b|\bsitio\b|\bsite\b/g, 'site'],
];

function variantes(texto: string): string[] {
  const n = normalizar(texto);
  let s = n;
  for (const [re, by] of SINONIMOS) s = s.replace(re, by);
  return [...new Set([n, s.replace(/\s+/g, ' ').trim()])].filter(Boolean);
}

/**
 * Qual callout oficial o texto cita? Ordem: igual ao nome; igual sem espaços; o nome
 * começa com o texto (só se for um único); todas as palavras do texto aparecem no nome
 * (só se for um único). Nada claro = null (não conta).
 */
export function casarCallout(texto: string, nomes: string[], pt: Record<string, string> = {}): string | null {
  // Cada callout pode ser citado pelo nome em inglês ou pelo nome oficial em pt-BR; devolve sempre o inglês.
  const opts = nomes.flatMap((nome) => [{ nome, n: normalizar(nome) }, ...(pt[nome] ? [{ nome, n: normalizar(pt[nome]) }] : [])]);
  const unico = (xs: { nome: string }[]) => {
    const u = [...new Set(xs.map((o) => o.nome))];
    return u.length === 1 ? u[0] : null;
  };
  for (const v of variantes(texto)) {
    const exato = opts.find((o) => o.n === v);
    if (exato) return exato.nome;
    const junto = opts.find((o) => o.n.replace(/ /g, '') === v.replace(/ /g, ''));
    if (junto) return junto.nome;
  }
  for (const v of variantes(texto)) {
    if (v.length < 2) continue;
    const comeca = unico(opts.filter((o) => o.n.startsWith(v)));
    if (comeca) return comeca;
    const palavras = v.split(' ');
    const todas = unico(
      opts.filter((o) => {
        const ws = o.n.split(' ');
        return palavras.every((p) => ws.includes(p));
      }),
    );
    if (todas) return todas;
  }
  return null;
}

/** Respostas da rodada: a última de cada pessoa. */
export class RespostasChat {
  private porPessoa = new Map<string, { nome: string; callout: string }>();

  /** Registra (ou troca) a resposta da pessoa. Devolve o callout casado, ou null se não casou. */
  responder(userId: string, nome: string, texto: string, callouts: string[], pt: Record<string, string> = {}): string | null {
    const c = casarCallout(texto, callouts, pt);
    if (!c) return null;
    this.porPessoa.set(userId, { nome, callout: c });
    return c;
  }

  remover(userId: string) {
    this.porPessoa.delete(userId);
  }

  get total() {
    return this.porPessoa.size;
  }

  /** Callouts citados, do mais votado ao menos. */
  contagem(): { callout: string; votos: number }[] {
    const m = new Map<string, number>();
    for (const r of this.porPessoa.values()) m.set(r.callout, (m.get(r.callout) ?? 0) + 1);
    return [...m].map(([callout, votos]) => ({ callout, votos })).sort((a, b) => b.votos - a.votos || a.callout.localeCompare(b.callout));
  }

  pessoas(): { userId: string; nome: string; callout: string }[] {
    return [...this.porPessoa].map(([userId, r]) => ({ userId, ...r }));
  }
}

export interface LinhaPlacar {
  userId: string;
  nome: string;
  pontos: number;
  /** Rodadas com 1.000 (acertou o callout em cheio). */
  cravadas: number;
  rodadas: number;
}

/** Soma os pontos da rodada no placar geral (pontos por callout vêm do servidor). */
export function somarRodada(
  placar: Map<string, LinhaPlacar>,
  pessoas: { userId: string; nome: string; callout: string }[],
  pontosPorCallout: Map<string, number>,
): void {
  for (const p of pessoas) {
    const pts = pontosPorCallout.get(p.callout) ?? 0;
    const l = placar.get(p.userId) ?? { userId: p.userId, nome: p.nome, pontos: 0, cravadas: 0, rodadas: 0 };
    l.nome = p.nome;
    l.pontos += pts;
    l.rodadas++;
    if (pts >= 1000) l.cravadas++;
    placar.set(p.userId, l);
  }
}

export function ordenarPlacar(placar: Map<string, LinhaPlacar>): LinhaPlacar[] {
  return [...placar.values()].sort((a, b) => b.pontos - a.pontos || b.cravadas - a.cravadas || a.nome.localeCompare(b.nome));
}

// ------------------------------------------------------------------ streamer contra o chat

/**
 * Pontos do chat na rodada (streamer contra o chat): vale o callout MAIS VOTADO. Empate de
 * votos: o de mais pontos. Ninguém respondeu → callout null e 0 pontos.
 */
export function pontosDoChat(
  contagem: { callout: string; votos: number }[],
  pontosPorCallout: Map<string, number>,
): { callout: string | null; votos: number; pontos: number } {
  let melhor: { callout: string | null; votos: number; pontos: number } = { callout: null, votos: 0, pontos: 0 };
  for (const c of contagem) {
    const pontos = pontosPorCallout.get(c.callout) ?? 0;
    if (c.votos > melhor.votos || (c.votos === melhor.votos && pontos > melhor.pontos)) melhor = { callout: c.callout, votos: c.votos, pontos };
  }
  return melhor;
}

export type LadoVs = 'streamer' | 'chat' | 'empate';

/** Quem levou a rodada (quem não marcou vale 0). */
export function vencedorRodada(streamer: number | null, chat: number | null): LadoVs {
  const s = streamer ?? 0;
  const c = chat ?? 0;
  return s > c ? 'streamer' : c > s ? 'chat' : 'empate';
}

export interface PlacarVs {
  streamer: { rodadas: number; pontos: number };
  chat: { rodadas: number; pontos: number };
  empates: number;
}

export const placarVsVazio = (): PlacarVs => ({ streamer: { rodadas: 0, pontos: 0 }, chat: { rodadas: 0, pontos: 0 }, empates: 0 });

/** Soma uma rodada no placar (devolve um placar novo). */
export function somarVs(p: PlacarVs, streamer: number | null, chat: number | null): PlacarVs {
  const v = vencedorRodada(streamer, chat);
  return {
    streamer: { rodadas: p.streamer.rodadas + (v === 'streamer' ? 1 : 0), pontos: p.streamer.pontos + (streamer ?? 0) },
    chat: { rodadas: p.chat.rodadas + (v === 'chat' ? 1 : 0), pontos: p.chat.pontos + (chat ?? 0) },
    empates: p.empates + (v === 'empate' ? 1 : 0),
  };
}

/** Quem ganhou a partida: mais rodadas; empate em rodadas → mais pontos. */
export function vencedorPartida(p: PlacarVs): LadoVs {
  if (p.streamer.rodadas !== p.chat.rodadas) return p.streamer.rodadas > p.chat.rodadas ? 'streamer' : 'chat';
  return vencedorRodada(p.streamer.pontos, p.chat.pontos);
}

/**
 * O que a página do streamer publica para a sobreposição do OBS (via sala do servidor, que só
 * repassa). Nunca leva o palpite do streamer nem os callouts do chat enquanto a rodada está aberta.
 */
/** Dificuldades do Mapas no chat (a Extrema fica de fora: o chat precisa saber o mapa). */
export const DIFICULDADES_CHAT = ['facil', 'medio', 'dificil'] as const;
export type DificuldadeChat = (typeof DIFICULDADES_CHAT)[number];
export const isDificuldadeChat = (x: unknown): x is DificuldadeChat => (DIFICULDADES_CHAT as readonly unknown[]).includes(x);

export interface EstadoLive {
  v: 1;
  fase: 'espera' | 'rodada' | 'revelacao' | 'fim';
  vs: boolean;
  rodada: number;
  total: number;
  /** Foto da rodada (mapa + nome neutro do arquivo); `dif` + `sal` reproduzem o mesmo recorte da página. */
  atual: { mapa: string; foto?: string; dif?: DificuldadeChat; sal?: string; foco?: [number, number] } | null;
  /** Relógio parado por um moderador (ou pelo streamer). */
  pausado?: boolean;
  /** Fim do relógio (ms, relógio de quem publica); null = sem relógio. */
  fimEm: number | null;
  respostas: number;
  streamerMarcou: boolean;
  revelacao: {
    mapa: string;
    rotulo: string;
    x: number;
    y: number;
    /** Callouts mais votados, já com o nome em pt-BR quando houver. */
    top: { rotulo: string; votos: number; pontos: number; x: number | null; y: number | null }[];
    streamer: { x: number; y: number; pontos: number } | null;
    chat: { rotulo: string; votos: number; pontos: number } | null;
    vencedor: LadoVs | null;
    cravaram: number;
  } | null;
  placarVs: PlacarVs | null;
  /** Top 5 do placar do chat. */
  lideres: { nome: string; pontos: number }[];
}

/** Lê (com cuidado) um estado vindo da sala: algo estranho → null. */
export function lerEstadoLive(x: unknown): EstadoLive | null {
  if (!x || typeof x !== 'object') return null;
  const e = x as Partial<EstadoLive>;
  if (e.v !== 1 || !['espera', 'rodada', 'revelacao', 'fim'].includes(e.fase as string)) return null;
  if (typeof e.rodada !== 'number' || typeof e.total !== 'number') return null;
  return {
    ...(e as EstadoLive),
    respostas: Number(e.respostas) || 0,
    pausado: e.pausado === true,
    atual: e.atual && typeof e.atual === 'object' ? { ...e.atual, dif: isDificuldadeChat(e.atual.dif) ? e.atual.dif : undefined } : null,
    lideres: Array.isArray(e.lideres) ? e.lideres.slice(0, 5) : [],
    revelacao: e.revelacao && typeof e.revelacao === 'object' ? { ...e.revelacao, top: Array.isArray(e.revelacao.top) ? e.revelacao.top.slice(0, 5) : [] } : null,
  };
}
