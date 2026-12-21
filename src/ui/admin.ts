import { mountDenunciasPage } from './admin-denuncias';
import { mountDetalhesPage } from './detalhes';
import { mountAdminChatPage } from './admin-chat';
import { mountAdminUsuariosPage } from './admin-usuarios';
import { mountNumbersPage } from './numeros';
import { mountAdminEnviosPage } from './admin-envios';
import { mountAdminTriviaPage } from './admin-trivia';
import { mountDesafioLive } from './desafio-live';
import { mountAdminRallyPage } from './admin-rally';

/**
 * #/admin — as ferramentas do dono do site num lugar só, em abas: #/admin (os números do site; também #/admin/numeros),
 * #/admin/usuarios (as contas; #/admin/usuarios/<apelido> abre a ficha de uma), #/admin/detalhes (detalhes das fotos,
 * com a opção de marcar a câmera), #/admin/trivia (votar nas respostas que a galera mais falaria), #/admin/envios (fotos enviadas pelos jogadores), #/admin/denuncias (revisão do competitivo), #/admin/chat, #/admin/live (prévia do Desafio do dia na live) e #/admin/rally (o 1x1 do Valorun Rally).
 * Os endereços antigos (#/detalhes, #/numeros e os das câmeras, que agora se marcam nos detalhes) abrem a aba certa.
 */
export const ABAS_ADMIN = ['numeros', 'usuarios', 'detalhes', 'trivia', 'envios', 'denuncias', 'chat', 'live', 'rally'] as const;
export type AbaAdmin = (typeof ABAS_ADMIN)[number];
export const isAbaAdmin = (s: unknown): s is AbaAdmin => (ABAS_ADMIN as readonly unknown[]).includes(s);

export function mountAdminPage(main: HTMLElement, aba: AbaAdmin, nick?: string): () => void {
  const link = (href: string, rotulo: string, atual: boolean) => `<a class="rk-tab" href="${href}"${atual ? ' aria-current="page"' : ''}>${rotulo}</a>`;
  main.innerHTML = `<nav class="adm-abas" aria-label="Ferramentas do dono">
      ${link('#/admin', '📊 Números', aba === 'numeros')}${link('#/admin/usuarios', '👥 Usuários', aba === 'usuarios')}${link('#/admin/detalhes', '🎯 Detalhes', aba === 'detalhes')}${link('#/admin/trivia', '🧠 Trivia', aba === 'trivia')}${link('#/admin/envios', '📥 Envios', aba === 'envios')}${link('#/admin/denuncias', '🚩 Denúncias', aba === 'denuncias')}${link('#/admin/chat', '💬 Chat', aba === 'chat')}${link('#/admin/live', '🎬 Desafio da live', aba === 'live')}${link('#/admin/rally', '🏁 Rally', aba === 'rally')}
    </nav>
    <div data-adm></div>`;
  const el = main.querySelector<HTMLElement>('[data-adm]')!;
  return aba === 'numeros' ? mountNumbersPage(el) : aba === 'usuarios' ? mountAdminUsuariosPage(el, nick) : aba === 'envios' ? mountAdminEnviosPage(el) : aba === 'trivia' ? mountAdminTriviaPage(el) : aba === 'denuncias' ? mountDenunciasPage(el) : aba === 'chat' ? mountAdminChatPage(el) : aba === 'live' ? mountDesafioLive(el) : aba === 'rally' ? mountAdminRallyPage(el) : mountDetalhesPage(el);
}
