import { mountCamerasPage } from './cameras';
import { mountDenunciasPage } from './admin-denuncias';
import { mountDetalhesPage } from './detalhes';
import { mountAdminChatPage } from './admin-chat';
import { mountAdminUsuariosPage } from './admin-usuarios';

/**
 * #/admin — as ferramentas do dono do site num lugar só, em abas:
 * #/admin (detalhes das fotos), #/admin/cameras (câmeras), #/admin/denuncias (revisão do competitivo), #/admin/chat e
 * #/admin/usuarios (as contas; #/admin/usuarios/<apelido> abre a ficha de uma). Os endereços antigos
 * (#/detalhes e #/cameras) abrem a mesma página, na aba certa.
 */
export type AbaAdmin = 'detalhes' | 'cameras' | 'denuncias' | 'chat' | 'usuarios';
export const isAbaAdmin = (s: unknown): s is AbaAdmin => s === 'detalhes' || s === 'cameras' || s === 'denuncias' || s === 'chat' || s === 'usuarios';

export function mountAdminPage(main: HTMLElement, aba: AbaAdmin, nick?: string): () => void {
  const link = (href: string, rotulo: string, atual: boolean) => `<a class="rk-tab" href="${href}"${atual ? ' aria-current="page"' : ''}>${rotulo}</a>`;
  main.innerHTML = `<nav class="adm-abas" aria-label="Ferramentas do dono">
      ${link('#/admin', '🎯 Detalhes', aba === 'detalhes')}${link('#/admin/cameras', '📷 Câmeras', aba === 'cameras')}${link('#/admin/denuncias', '🚩 Denúncias', aba === 'denuncias')}${link('#/admin/chat', '💬 Chat', aba === 'chat')}${link('#/admin/usuarios', '👥 Usuários', aba === 'usuarios')}${link('#/numeros', '📊 Números', false)}
    </nav>
    <div data-adm></div>`;
  const el = main.querySelector<HTMLElement>('[data-adm]')!;
  return aba === 'usuarios' ? mountAdminUsuariosPage(el, nick) : aba === 'cameras' ? mountCamerasPage(el) : aba === 'denuncias' ? mountDenunciasPage(el) : aba === 'chat' ? mountAdminChatPage(el) : mountDetalhesPage(el);
}
