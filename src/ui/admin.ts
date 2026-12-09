import { mountCamerasPage } from './cameras';
import { mountDetalhesPage } from './detalhes';

/**
 * #/admin — as ferramentas do dono do site num lugar só, em abas:
 * #/admin (detalhes das fotos) e #/admin/cameras (câmeras). Os endereços antigos
 * (#/detalhes e #/cameras) abrem a mesma página, na aba certa.
 */
export type AbaAdmin = 'detalhes' | 'cameras';
export const isAbaAdmin = (s: unknown): s is AbaAdmin => s === 'detalhes' || s === 'cameras';

export function mountAdminPage(main: HTMLElement, aba: AbaAdmin): () => void {
  const link = (href: string, rotulo: string, atual: boolean) => `<a class="rk-tab" href="${href}"${atual ? ' aria-current="page"' : ''}>${rotulo}</a>`;
  main.innerHTML = `<nav class="adm-abas" aria-label="Ferramentas do dono">
      ${link('#/admin', '🎯 Detalhes', aba === 'detalhes')}${link('#/admin/cameras', '📷 Câmeras', aba === 'cameras')}${link('#/numeros', '📊 Números', false)}
    </nav>
    <div data-adm></div>`;
  const el = main.querySelector<HTMLElement>('[data-adm]')!;
  return aba === 'cameras' ? mountCamerasPage(el) : mountDetalhesPage(el);
}
