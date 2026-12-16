import { ACCOUNT_EVENT, RESULT_EVENT, getAccount, onlineEnabled } from '../online/api';
import { getPasse, type Passe } from '../online/passe';

/**
 * O pontinho no "Passe de Batalha" do menu de cima: aparece quando há missão completa que a pessoa
 * ainda não viu na página do passe. Conferir o passe grava as missões completadas no servidor (e só
 * essa resposta diz o que acabou de ser completado), então o que vier aqui fica guardado para a
 * página do passe comemorar depois.
 */
// Por conta: trocar de conta no mesmo aparelho não mistura o que cada uma já viu.
const VISTAS_KEY = () => `trivia-vlr:passe-vistas:${getAccount()?.playerId ?? ''}`;
const PENDENTE_KEY = () => `trivia-vlr:passe-pendente:${getAccount()?.playerId ?? ''}`;
const CLASSE = 'passe-ponto';
const INTERVALO_MS = 60_000;

type Novidades = Pick<Passe, 'earned' | 'unlocked'>;

const ler = <T>(k: string, padrao: T): T => {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : padrao;
  } catch {
    return padrao;
  }
};
const gravar = (k: string, v: unknown) => {
  try {
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* sem armazenamento: o ponto só não lembra */
  }
};

/** As missões completas do passe (de hoje e da semana), com uma chave que não se repete entre dias. */
export const chavesFeitas = (p: Pick<Passe, 'daily' | 'weekly'>): string[] => [
  ...p.daily.missions.filter((m) => m.done).map((m) => `d:${p.daily.date}:${m.id}`),
  ...p.weekly.missions.filter((m) => m.done).map((m) => `s:${p.weekly.from}:${m.id}`),
];

/** Tem missão completa que ainda não foi vista na página do passe? */
export const temPonto = (p: Pick<Passe, 'daily' | 'weekly'>, vistas: readonly string[]) => {
  const v = new Set(vistas);
  return chavesFeitas(p).some((k) => !v.has(k));
};

/** Junta novidades guardadas com as de agora (sem repetir prêmio). */
export const juntarNovidades = (a: Novidades, b: Novidades): Novidades => ({
  earned: [...a.earned, ...b.earned],
  unlocked: [...new Set([...a.unlocked, ...b.unlocked])],
});

const marcar = (on: boolean) => document.documentElement.classList.toggle(CLASSE, on);

/** A página do passe abriu com estes dados: devolve-os com as novidades guardadas e apaga o ponto. */
export function passeVisto(p: Passe): Passe {
  const pend = ler<Novidades | null>(PENDENTE_KEY(), null);
  gravar(PENDENTE_KEY(), null);
  gravar(VISTAS_KEY(), chavesFeitas(p));
  marcar(false);
  return pend ? { ...p, ...juntarNovidades(pend, p) } : p;
}

let ultima = 0;
async function conferir(forcar = false) {
  if (!getAccount()) return marcar(false);
  if (location.hash.startsWith('#/passe')) return; // a própria página cuida
  if (!forcar && Date.now() - ultima < INTERVALO_MS) return;
  ultima = Date.now();
  const r = await getPasse();
  if (!r.ok || location.hash.startsWith('#/passe')) return;
  if (r.data.earned.length || r.data.unlocked.length) gravar(PENDENTE_KEY(), juntarNovidades(ler<Novidades>(PENDENTE_KEY(), { earned: [], unlocked: [] }), r.data));
  marcar(temPonto(r.data, ler<string[]>(VISTAS_KEY(), [])));
}

export function iniciarPontoPasse() {
  if (!onlineEnabled() || typeof document === 'undefined') return;
  window.addEventListener(RESULT_EVENT, () => void conferir(true));
  window.addEventListener(ACCOUNT_EVENT, () => void conferir(true));
  // Vitórias ao vivo (1x1, duo, competitivo) não avisam o site: confere ao trocar de página, com intervalo.
  window.addEventListener('hashchange', () => void conferir());
  void conferir(true);
}
