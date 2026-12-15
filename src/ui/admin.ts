import { mountCamerasPage } from './cameras';
import { mountDenunciasPage } from './admin-denuncias';
import { mountDetalhesPage } from './detalhes';
import { mountAdminChatPage } from './admin-chat';
import { mountAdminUsuariosPage } from './admin-usuarios';
import { mountNumbersPage } from './numeros';
import { mountAdminEnviosPage } from './admin-envios';

/**
 * #/admin — as ferramentas do dono do site num lugar só, em abas:
 * #/admin (detalhes das fotos), #/admin/cameras (câmeras), #/admin/envios (fotos enviadas pelos jogadores), #/admin/denuncias (revisão do competitivo), #/admin/chat e
 * #/admin/usuarios (as contas; #/admin/usuarios/<apelido> abre a ficha de uma) e #/admin/numeros (os números do site).
 * Os endereços antigos (#/detalhes, #/cameras e #/numeros) abrem a mesma página, na aba certa.
 */
export const ABAS_ADMIN = ['detalhes', 'cameras', 'envios', 'denuncias', 'chat', 'usuarios', 'numeros'] as const;
export type AbaAdmin = (typeof ABAS_ADMIN)[number];
export const isAbaAdmin = (s: unknown): s is AbaAdmin => (ABAS_ADMIN as readonly unknown[]).includes(s);

export function mountAdminPage(main: HTMLElement, aba: AbaAdmin, nick?: string): () => void {
  const link = (href: string, rotulo: string, atual: boolean) => `<a class="rk-tab" href="${href}"${atual ? ' aria-current="page"' : ''}>${rotulo}</a>`;
  main.innerHTML = `<nav class="adm-abas" aria-label="Ferramentas do dono">
      ${link('#/admin', '🎯 Detalhes', aba === 'detalhes')}${link('#/admin/cameras', '📷 Câmeras', aba === 'cameras')}${link('#/admin/envios', '📥 Envios', aba === 'envios')}${link('#/admin/denuncias', '🚩 Denúncias', aba === 'denuncias')}${link('#/admin/chat', '💬 Chat', aba === 'chat')}${link('#/admin/usuarios', '👥 Usuários', aba === 'usuarios')}${link('#/admin/numeros', '📊 Números', aba === 'numeros')}
    </nav>
    <div data-adm></div>`;
  const el = main.querySelector<HTMLElement>('[data-adm]')!;
  return aba === 'numeros' ? mountNumbersPage(el) : aba === 'usuarios' ? mountAdminUsuariosPage(el, nick) : aba === 'cameras' ? mountCamerasPage(el) : aba === 'envios' ? mountAdminEnviosPage(el) : aba === 'denuncias' ? mountDenunciasPage(el) : aba === 'chat' ? mountAdminChatPage(el) : mountDetalhesPage(el);
}
