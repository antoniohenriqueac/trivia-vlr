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
