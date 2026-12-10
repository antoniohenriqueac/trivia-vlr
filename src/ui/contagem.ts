import { tocar } from './som';

/**
 * Contagem grande por cima da tela do jogo: cada texto ("3", "2", "1", "GO!") chega de longe,
 * cresce e some, com som. `root` é a área do jogo (a contagem fica no meio dela).
 * Com "reduzir movimento" ligado nada aparece (o som continua).
 */
export function criarContagem(root: () => HTMLElement) {
  let el: HTMLElement | null = null;
  let mostrado = '';
  const semAnimacao = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  return {
    /** Mostra o texto uma vez (repetir o mesmo não refaz a animação); '' só esquece o último. */
    mostrar(txt: string) {
      if (txt === mostrado) return;
      mostrado = txt;
      if (!txt) return;
      const numero = /^\d$/.test(txt);
      tocar(numero ? 'conta' : 'go');
      if (semAnimacao()) return;
      if (!el) {
        el = document.createElement('div');
        el.className = 'du-cd';
        el.setAttribute('aria-hidden', 'true');
        document.body.append(el);
      }
      // No meio da tela do jogo (a barra de amigos ao lado não conta).
      const q = root().getBoundingClientRect();
      el.style.left = `${q.left}px`;
      el.style.width = `${q.width}px`;
      el.textContent = txt;
      el.classList.toggle('du-cd-vai', !numero);
      el.classList.remove('du-cd-on');
      void el.offsetWidth; // recomeça a animação
      el.classList.add('du-cd-on');
    },
    destroy() {
      el?.remove();
      el = null;
    },
  };
}
