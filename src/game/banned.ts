/**
 * Filtro de palavrão (apelidos, palpites do modo streamer e do modo subathon).
 * Puro e compartilhado: o servidor usa em server/src/core/nickname.ts e o overlay do
 * modo subathon usa no navegador para não mostrar palavrão na parcial da live.
 */

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '@': 'a', $: 's' };
const deLeet = (s: string) => s.replace(/[0134578@$]/g, (c) => LEET[c]);

/** Raízes longas e inequívocas: barradas mesmo dentro de outra palavra. */
const BANNED_ANYWHERE = [
  'caralho', 'buceta', 'boceta', 'arrombad', 'fodase', 'foderam', 'vagabund', 'retardad', 'pedofil', 'estupr',
  'xoxota', 'punheta', 'piroca', 'cuzao', 'filhodaputa', 'fdp', 'nigger', 'nigga', 'faggot', 'motherfuck', 'hitler',
];
/** Raízes curtas (dariam falso positivo dentro de outras palavras): barradas como palavra. */
const BANNED_WORDS = [
  'porra', 'puta', 'puto', 'merda', 'viado', 'foder', 'foda', 'fuder', 'corno', 'cu', 'bosta', 'pau', 'rola',
  'fuck', 'shit', 'bitch', 'cunt', 'whore', 'nazi', 'kkk', 'cacete',
];

export const lettersOnly = (s: string) => deLeet(s.toLowerCase()).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z]/g, '');

/** Palavrão (mesma lista do apelido), inclusive com "leet" (p0rr4) e acentos. */
export function hasBannedWords(text: string): boolean {
  const whole = lettersOnly(text);
  const words = deLeet(text.toLowerCase())
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z]+/)
    .filter(Boolean);
  return (
    BANNED_ANYWHERE.some((w) => whole.includes(w)) ||
    words.some((w) => BANNED_WORDS.includes(w) || BANNED_WORDS.some((b) => b.length >= 4 && w.startsWith(b) && w.length <= b.length + 2))
  );
}
