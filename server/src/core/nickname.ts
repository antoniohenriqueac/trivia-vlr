import { normalize } from '../../../src/game/match';
import { hasBannedWords, lettersOnly } from '../../../src/game/banned';

/** Filtro de palavrão: compartilhado com o site (o overlay do modo subathon filtra a parcial no navegador). */
export { hasBannedWords };

/**
 * Apelido do ranking: 3–20 caracteres (letras com acento, números, espaço, _ . -),
 * sem palavrão básico. A unicidade é por `nicknameKey` (sem caixa, acento ou
 * pontuação): "Fulano" e "fulano!" colidem; o servidor resolve com sufixo numérico.
 */
export const NICK_MIN = 3;
export const NICK_MAX = 20;

const ALLOWED = /^[\p{L}\p{N} _.\-]+$/u;

const RESERVED = ['admin', 'administrador', 'moderador', 'mod', 'triviavlr', 'suporte', 'oficial', 'riot', 'riotgames'];

export const nicknameKey = (nick: string) => normalize(nick);

export function cleanNickname(raw: string): string {
  return raw.normalize('NFC').replace(/\s+/g, ' ').trim();
}

export type NickCheck = { ok: true; nickname: string; key: string } | { ok: false; error: string };

export function validateNickname(raw: unknown): NickCheck {
  if (typeof raw !== 'string') return { ok: false, error: 'apelido obrigatório' };
  const nickname = cleanNickname(raw);
  if (nickname.length < NICK_MIN || nickname.length > NICK_MAX) {
    return { ok: false, error: `o apelido precisa ter de ${NICK_MIN} a ${NICK_MAX} caracteres` };
  }
  if (!ALLOWED.test(nickname)) return { ok: false, error: 'use só letras, números, espaço, _ . ou -' };
  const key = nicknameKey(nickname);
  if (key.length < 2) return { ok: false, error: 'o apelido precisa ter letras ou números' };
  const bad = hasBannedWords(nickname) || RESERVED.includes(lettersOnly(nickname));
  if (bad) return { ok: false, error: 'esse apelido não é permitido' };
  return { ok: true, nickname, key };
}

/** Variação com sufixo numérico para quando o apelido já existe ("Fulano" → "Fulano 4821"). */
export function withSuffix(nickname: string, n: number): string {
  const suffix = ` ${n}`;
  return nickname.slice(0, NICK_MAX - suffix.length).trimEnd() + suffix;
}

/** A chave do apelido do dono do site. Ele vê os números e os painéis, e fica FORA dos rankings (diários, 1x1 e Mapas semanal). */
export const DONO_KEY = 'opalatv';
/** Trecho de SQL: `<coluna do id do jogador> ${FORA_DOS_RANKINGS}` tira o dono e as contas banidas da conta. */
export const FORA_DOS_RANKINGS = `NOT IN (SELECT id FROM players WHERE nickname_key = '${DONO_KEY}' OR banned_until IS NOT NULL)`;
