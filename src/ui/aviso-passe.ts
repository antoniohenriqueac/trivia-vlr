import { ACCOUNT_EVENT, getAccount, onlineEnabled } from '../online/api';

/**
 * Aviso da novidade "Passe de Batalha": um cartãozinho no canto esquerdo (embaixo da marca; no celular, no direito), que desce de trás do topo do site, uma vez só
 * por aparelho, para quem tem conta (aparece ao abrir o site já logado ou logo depois de entrar).
 * Some sozinha depois de alguns segundos, ao fechar ou ao clicar em "Ver o passe".
 */
export const AVISO_PASSE_KEY = 'trivia-vlr:aviso-passe-visto';
const FICA_MS = 12_000;
const SAIDA_MS = 450;

const jaViu = () => {
  try {
    return localStorage.getItem(AVISO_PASSE_KEY) === '1';
  } catch {
    return true;
  }
};
const marcarVisto = () => {
  try {
    localStorage.setItem(AVISO_PASSE_KEY, '1');
  } catch {
    /* sem armazenamento: aparece de novo, sem problema */
  }
};

/** Mostra o aviso agora? Só com conta, fora da página do passe e se nunca apareceu neste aparelho. */
export const deveAvisarPasse = (logado: boolean, hash: string, visto: boolean) => logado && !visto && !hash.startsWith('#/passe');

export const avisoPasseHtml = () => `<div class="aviso-passe-faixa">
  <div class="aviso-passe-cab"><span class="aviso-passe-ico" aria-hidden="true">🎟️</span><b>Novidade: Passe de Batalha!</b>
    <button type="button" class="aviso-passe-x" aria-label="Fechar aviso">✕</button></div>
  <p>É de graça: complete missões e libere skins para o seu personagem.</p>
  <a class="btn aviso-passe-ir" href="#/passe">Ver o passe</a>
</div>`;

let aberto = false;

function mostrar() {
  if (aberto || !deveAvisarPasse(!!getAccount(), location.hash, jaViu())) return;
  // Espera a abertura do site (a marca grande) terminar.
  if (document.documentElement.classList.contains('intro-on')) {
    setTimeout(mostrar, 300);
    return;
  }
  const topo = document.querySelector<HTMLElement>('.topbar');
  if (!topo) return;
  aberto = true;
  marcarVisto();
  const el = document.createElement('div');
  el.className = 'aviso-passe';
  el.setAttribute('role', 'status');
  el.style.top = `${topo.getBoundingClientRect().bottom}px`;
  el.innerHTML = avisoPasseHtml();
  topo.after(el);
  let saiu = false;
  const sair = () => {
    if (saiu) return;
    saiu = true;
    el.classList.add('aviso-passe-saindo');
    setTimeout(() => el.remove(), SAIDA_MS);
  };
  el.querySelector('.aviso-passe-x')?.addEventListener('click', sair);
  el.querySelector('.aviso-passe-ir')?.addEventListener('click', sair);
  setTimeout(sair, FICA_MS);
}

export function iniciarAvisoPasse() {
  if (!onlineEnabled() || typeof document === 'undefined') return;
  window.addEventListener(ACCOUNT_EVENT, () => setTimeout(mostrar, 600));
  setTimeout(mostrar, 900);
}
