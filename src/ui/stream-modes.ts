/**
 * Seletor dos jeitos de jogar com o chat (topo do modo streamer): o campeonato (#/torneio, que não usa o
 * chat: a galera joga e o streamer transmite as partidas) vem primeiro e é a página padrão do modo streamer;
 * depois o battle royale de Mapas (#/royale: a galera entra pelo link e os piores caem a cada rodada), coop (StreamRoom), x1 contra o chat (VsRoom), subathon (SubathonRoom) e Mapas no chat. Puro.
 */
export type StreamModeId = 'coop' | 'vs' | 'subathon' | 'mapas' | 'campeonato' | 'royale';

const MODES: { id: StreamModeId; href: string; emoji: string; name: string; desc: string }[] = [
  { id: 'campeonato', href: '#/torneio', emoji: '🏆', name: 'Campeonato', desc: 'Mata-mata da galera, ao vivo' },
  { id: 'royale', href: '#/royale', emoji: '👑', name: 'Battle royale', desc: 'Sala cheia, os piores caem' },
  { id: 'coop', href: '#/stream', emoji: '🤝', name: 'Coop com o chat', desc: 'Você joga e o chat ajuda votando' },
  { id: 'vs', href: '#/streamer-vs-chat', emoji: '⚔️', name: 'x1 contra o chat', desc: 'Você x o chat, placar por partida' },
  { id: 'subathon', href: '#/subathon', emoji: '⏱️', name: 'Subathon', desc: 'Perguntas em loop, só o chat' },
  { id: 'mapas', href: '#/mapas/chat', emoji: '🗺️', name: 'Mapas no chat', desc: 'O chat acha o lugar da foto' },
];

export const streamModesHtml = (current: StreamModeId) =>
  `<nav class="stream-modes" aria-label="Jeitos de jogar com o chat">${MODES.map(
    (m) =>
      `<a class="stream-mode${m.id === current ? ' on' : ''}" href="${m.href}"${m.id === current ? ' aria-current="page"' : ''}>
        <span class="stream-mode-emoji" aria-hidden="true">${m.emoji}</span><b>${m.name}</b><small>${m.desc}</small></a>`,
  ).join('')}</nav>`;
