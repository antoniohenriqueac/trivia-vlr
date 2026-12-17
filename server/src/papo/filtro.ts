/**
 * Filtro do chat: troca palavrões e ofensas por asteriscos. Compara sem acento, sem caixa e
 * desfazendo as trocas mais comuns de letra por número ("m3rd4"). É uma lista curta e direta:
 * não pega tudo, e por isso o chat também tem denúncia e banimento.
 */
const LISTA = [
  'porra', 'poha', 'caralho', 'caraio', 'carai', 'karalho', 'krl', 'krlh', 'crl', 'crlh', 'cacete', 'pqp', 'puta que pariu', 'bosta', 'bostinha',
  'puta', 'puto', 'putinha', 'putaria', 'fdp', 'filho da puta', 'filha da puta', 'vadia', 'piranha', 'corno', 'corna',
  'cu', 'cuzao', 'cuzona', 'cuzinho', 'pau no cu', 'pnc', 'vagabunda', 'vagabundo', 'viado', 'viadinho', 'viadao', 'bicha', 'boiola', 'baitola', 'traveco', 'sapatao',
  'buceta', 'boceta', 'bct', 'ppk', 'xoxota', 'xota', 'xereca', 'piroca', 'pinto', 'rola', 'meu pau', 'boquete', 'siririca', 'sexo',
  'foda-se', 'foda se', 'fds', 'vsf', 'vsfd', 'vtnc', 'vtmnc', 'tnc', 'tmnc', 'vai tomar no cu', 'tomar no cu',
  'otario', 'otaria', 'babaca', 'idiota', 'imbecil', 'retardado', 'retardada', 'mongol', 'mongoloide',
  'macaco', 'macaca', 'crioulo', 'preto imundo', 'nazista', 'hitler', 'se mata', 'te mato',
  'nigger', 'nigga', 'faggot', 'retard', 'fuck', 'fucking', 'fucker', 'motherfucker', 'shit', 'bitch', 'cunt', 'whore', 'kys',
];
/** Começos de palavra: pegam a família inteira ("arromba", "arrombado", "arrombei"; "foda", "foder", "fodido"). */
const RAIZES = ['arromb', 'fod', 'fude', 'fudi', 'merd', 'punhet', 'estupr', 'pedofil', 'porn', 'desgrac'];

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', $: 's' };

/** Uma letra por caractere do texto original (mesmo tamanho), para os índices baterem. */
function achatar(texto: string): string {
  let s = '';
  for (const ch of texto) {
    const base = ch.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const c = base.length === 1 ? base : ch.length === 1 ? ch.toLowerCase() : ' ';
    s += (LEET[c] ?? c).padEnd(ch.length, ' ');
  }
  return s;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Cada letra pode vir repetida ("pooorra") e as palavras de uma expressão podem vir separadas por espaço ou pontuação.
const padrao = (termo: string) =>
  achatar(termo)
    .split(/[\s-]+/)
    .map((p) => [...p].map((c) => `${esc(c)}+`).join(''))
    .join('[\\s._-]*');
// As palavras da lista aceitam plural ("putas"); as raízes, qualquer final.
const PADROES = [...LISTA.map((t) => `${padrao(t)}s*`), ...RAIZES.map((r) => `${padrao(r)}[a-z]*`)];
const RE = new RegExp(`(?<![a-z0-9])(?:${PADROES.sort((a, b) => b.length - a.length).join('|')})(?![a-z0-9])`, 'g');

/** O texto com os palavrões trocados por asteriscos (o resto fica igual). */
export function filtrar(texto: string): string {
  const plano = achatar(texto);
  let out = '';
  let fim = 0;
  for (const m of plano.matchAll(RE)) {
    out += texto.slice(fim, m.index) + '*'.repeat(Math.min(m[0].length, 8));
    fim = m.index + m[0].length;
  }
  return out + texto.slice(fim);
}
