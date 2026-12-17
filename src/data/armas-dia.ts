/**
 * Fichas das armas do modo "Arma do dia". A lista é pública: o site mostra as fichas dos palpites; a arma secreta é
 * sorteada só no servidor.
 *
 * Fonte: dados do cliente de VALORANT (valorant-api.com, /v1/weapons?language=pt-BR), conferidos em dez/2026.
 * - Preço: o da loja, em créditos (a Classic é de graça).
 * - Dano na cabeça: o de perto (primeira faixa de distância). Nas escopetas e na Shorty é por projétil.
 * - Cadência: tiros por segundo, sem mira.
 * - Pente: balas por pente.
 * - Disparo: automático ou semiautomático (um tiro por clique).
 * A faca fica de fora.
 */

export type TipoArma = 'pistola' | 'submetralhadora' | 'escopeta' | 'fuzil' | 'precisao' | 'pesada';
export type Disparo = 'auto' | 'semi';

export interface ArmaFicha {
  id: string;
  nome: string;
  aliases?: string[];
  tipo: TipoArma;
  preco: number;
  danoCabeca: number;
  cadencia: number;
  pente: number;
  disparo: Disparo;
}

export const ARMAS_DIA: ArmaFicha[] = [
  { id: 'classic', nome: 'Classic', tipo: 'pistola', preco: 0, danoCabeca: 78, cadencia: 6.75, pente: 12, disparo: 'semi' },
  { id: 'shorty', nome: 'Shorty', tipo: 'pistola', preco: 300, danoCabeca: 22, cadencia: 3, pente: 2, disparo: 'semi' },
  { id: 'frenzy', nome: 'Frenzy', tipo: 'pistola', preco: 450, danoCabeca: 78, cadencia: 10, pente: 15, disparo: 'auto' },
  { id: 'ghost', nome: 'Ghost', tipo: 'pistola', preco: 500, danoCabeca: 105, cadencia: 6.75, pente: 13, disparo: 'semi' },
  { id: 'bandit', nome: 'Bandit', tipo: 'pistola', preco: 600, danoCabeca: 152, cadencia: 5.1, pente: 8, disparo: 'semi' },
  { id: 'sheriff', nome: 'Sheriff', tipo: 'pistola', preco: 800, danoCabeca: 159.5, cadencia: 4, pente: 6, disparo: 'semi' },
  { id: 'stinger', nome: 'Stinger', tipo: 'submetralhadora', preco: 1100, danoCabeca: 67.5, cadencia: 16, pente: 20, disparo: 'auto' },
  { id: 'spectre', nome: 'Spectre', tipo: 'submetralhadora', preco: 1600, danoCabeca: 78, cadencia: 13.333, pente: 30, disparo: 'auto' },
  { id: 'bucky', nome: 'Bucky', tipo: 'escopeta', preco: 850, danoCabeca: 34, cadencia: 1.1, pente: 5, disparo: 'semi' },
  { id: 'judge', nome: 'Judge', tipo: 'escopeta', preco: 1850, danoCabeca: 34, cadencia: 3.5, pente: 5, disparo: 'auto' },
  { id: 'bulldog', nome: 'Bulldog', tipo: 'fuzil', preco: 2050, danoCabeca: 115.5, cadencia: 10, pente: 24, disparo: 'auto' },
  { id: 'guardian', nome: 'Guardian', tipo: 'fuzil', preco: 2250, danoCabeca: 195, cadencia: 5.25, pente: 12, disparo: 'semi' },
  { id: 'vandal', nome: 'Vandal', tipo: 'fuzil', preco: 2900, danoCabeca: 160, cadencia: 9.75, pente: 25, disparo: 'auto' },
  { id: 'warden', nome: 'Warden', tipo: 'fuzil', preco: 2900, danoCabeca: 200, cadencia: 7, pente: 18, disparo: 'auto' },
  { id: 'phantom', nome: 'Phantom', tipo: 'fuzil', preco: 2900, danoCabeca: 156, cadencia: 11, pente: 30, disparo: 'auto' },
  { id: 'marshal', nome: 'Marshal', tipo: 'precisao', preco: 950, danoCabeca: 202, cadencia: 1.5, pente: 5, disparo: 'semi' },
  { id: 'outlaw', nome: 'Outlaw', tipo: 'precisao', preco: 2400, danoCabeca: 238, cadencia: 2.75, pente: 2, disparo: 'semi' },
  { id: 'operator', nome: 'Operator', tipo: 'precisao', preco: 4700, danoCabeca: 255, cadencia: 0.6, pente: 5, disparo: 'semi' },
  { id: 'ares', nome: 'Ares', tipo: 'pesada', preco: 1600, danoCabeca: 75, cadencia: 13, pente: 50, disparo: 'auto' },
  { id: 'odin', nome: 'Odin', tipo: 'pesada', preco: 3200, danoCabeca: 95, cadencia: 12, pente: 100, disparo: 'auto' },
];

export const armaById = new Map(ARMAS_DIA.map((a) => [a.id, a]));

/** `nome` para textos; `celula` (computador) e `curto` (celular) cabem na célula da tabela. */
export const TIPOS_ARMA: Record<TipoArma, { nome: string; celula: string; curto: string }> = {
  pistola: { nome: 'Pistola', celula: 'Pistola', curto: 'Pistola' },
  submetralhadora: { nome: 'Submetralhadora', celula: 'SMG', curto: 'SMG' },
  escopeta: { nome: 'Escopeta', celula: 'Escopeta', curto: 'Escop.' },
  fuzil: { nome: 'Fuzil', celula: 'Fuzil', curto: 'Fuzil' },
  precisao: { nome: 'Fuzil de precisão', celula: 'Sniper', curto: 'Sniper' },
  pesada: { nome: 'Metralhadora', celula: 'Metralhadora', curto: 'Pesada' },
};

export const DISPAROS: Record<Disparo, { nome: string; curto: string }> = {
  auto: { nome: 'Automático', curto: 'Auto' },
  semi: { nome: 'Semiautomático', curto: 'Semi' },
};
