import { formatPoints } from '../game/scoring';
import type { EstadoLive, LadoVs } from '../game/mapas-chat';
import { onlineEnabled } from '../online/api';
import { isRoomCode, normalizeCode, type ConnStatus } from '../online/live';
import { assistirMapas, lerParamsOverlay } from '../online/mapaslive';
import { esc } from './html';
import { mapaDe, pistaHtml, urlAsset } from './mapas';

/**
 * Sobreposição do OBS do Mapas no chat (`#/mapas/chat/overlay/<CÓDIGO>?k=<chave>&tema=`).
 * Só recebe o estado que a página do streamer publica na sala. Durante a rodada mostra a
 * foto, o relógio e "N responderam" — nunca o palpite do streamer nem os callouts do chat.
 * Na revelação: minimapa com o lugar certo (e o marcador do streamer, no contra o chat).
 */

const VENCEU: Record<LadoVs, string> = { streamer: '🎙️ Ponto do streamer', chat: '💬 Ponto do chat', empate: 'Empate na rodada' };

const pts = (x: number, y: number, cls: string, r = 0.02) =>
  Number.isFinite(x) && Number.isFinite(y) ? `<circle class="${cls}" cx="${x}" cy="${y}" r="${r}" />` : '';

export function overlayMapasHtml(e: EstadoLive | null, agora = Date.now()): string {
  if (!e) return `<div class="mpo-card mpo-espera"><b>🗺️ Mapas no chat</b><span>esperando o streamer…</span></div>`;
  const placar = e.vs && e.placarVs
    ? `<div class="mpo-vs"><span>🎙️ <b>${e.placarVs.streamer.rodadas}</b></span><span class="mpo-x">×</span><span><b>${e.placarVs.chat.rodadas}</b> 💬</span></div>`
    : '';
  const lideres = e.lideres.length
    ? `<ol class="mpo-lideres">${e.lideres.map((l, i) => `<li><span>${i + 1}. ${esc(String(l.nome))}</span><b>${formatPoints(Number(l.pontos) || 0)}</b></li>`).join('')}</ol>`
    : '';
  if (e.fase === 'espera') {
    return `<div class="mpo-card mpo-espera"><b>🗺️ Mapas no chat${e.vs ? ' · Streamer × Chat' : ''}</b><span>começa já já — responda com o callout no chat</span></div>`;
  }
  if (e.fase === 'fim') {
    const v = e.placarVs ? (e.placarVs.streamer.rodadas > e.placarVs.chat.rodadas ? 'streamer' : e.placarVs.chat.rodadas > e.placarVs.streamer.rodadas ? 'chat' : null) : null;
    return `<div class="mpo-card mpo-fim"><b>Fim de partida!</b>${e.vs ? `<p class="mpo-titulo">${v === 'streamer' ? '🎙️ O streamer venceu' : v === 'chat' ? '💬 O chat venceu' : 'Empate'}</p>` : ''}${placar}${lideres}</div>`;
  }
  const topo = `<div class="mpo-topo"><span>Rodada <b>${e.rodada + 1}</b>/${e.total}${e.atual?.mapa ? ` · <b>${esc(mapaDe(e.atual.mapa).nome)}</b>` : ''}</span>${placar}</div>`;
  if (e.fase === 'rodada' && e.atual) {
    const resta = e.fimEm === null ? null : Math.max(0, e.fimEm - agora);
    // Relógio de outra máquina muito diferente: melhor não mostrar.
    const relogio = resta !== null && resta < 10 * 60_000 ? `<span class="mpo-tempo" data-mpo-tempo>${Math.ceil(resta / 1000)} s</span>` : '';
    return `<div class="mpo-card mpo-rodada">${topo}
      <div class="mpo-foto">${pistaHtml({ mapa: e.atual.mapa, foto: e.atual.foto })}</div>
      <div class="mpo-rodape"><span><b>${e.respostas}</b> ${e.respostas === 1 ? 'respondeu' : 'responderam'}</span>${
        e.vs ? `<span class="${e.streamerMarcou ? 'mpo-ok' : 'muted'}">${e.streamerMarcou ? 'Streamer já marcou ✓' : 'Streamer pensando…'}</span>` : ''
      }${relogio}</div></div>`;
  }
  const r = e.revelacao;
  if (!r) return `<div class="mpo-card">${topo}</div>`;
  const mapa = mapaDe(r.mapa);
  const outros = r.top.filter((t) => t.x !== null && t.y !== null).map((t) => pts(t.x!, t.y!, 'mpo-pt-chat', 0.014)).join('');
  return `<div class="mpo-card mpo-revela">${topo}
    <div class="mpo-revela-grade">
      <div class="mpo-mm"><img src="${esc(urlAsset(mapa.minimapa))}" alt="" width="1024" height="1024" />
        <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">${outros}${
          r.streamer ? `<line class="mpo-linha" x1="${r.streamer.x}" y1="${r.streamer.y}" x2="${r.x}" y2="${r.y}" />${pts(r.streamer.x, r.streamer.y, 'mpo-pt-streamer', 0.02)}` : ''
        }${pts(r.x, r.y, 'mpo-pt-certo', 0.024)}</svg></div>
      <div class="mpo-info">
        <p class="mpo-nome">${esc(String(r.rotulo))}</p>
        <p class="muted">${r.cravaram} de ${e.respostas} cravaram</p>
        ${
          e.vs
            ? `<div class="mpo-duelo">${r.vencedor ? `<p class="mpo-titulo">${VENCEU[r.vencedor]}</p>` : ''}
                <p><span>🎙️ Streamer</span><b>${r.streamer ? `+${formatPoints(r.streamer.pontos)}` : 'não marcou'}</b></p>
                <p><span>💬 ${r.chat ? `${esc(String(r.chat.rotulo))} (${r.chat.votos})` : 'Chat'}</span><b>${r.chat ? `+${formatPoints(r.chat.pontos)}` : 'ninguém'}</b></p></div>`
            : r.top.length
              ? `<ol class="mpo-top">${r.top.map((t) => `<li><span>${esc(String(t.rotulo))} <span class="muted">(${t.votos})</span></span><b>+${formatPoints(Number(t.pontos) || 0)}</b></li>`).join('')}</ol>`
              : ''
        }
        ${lideres}
      </div>
    </div></div>`;
}

const STATUS: Record<ConnStatus, string> = { conectando: 'conectando…', online: '', reconectando: 'reconectando…', encerrada: 'desconectado' };

export function mountMapasOverlay(root: HTMLElement, rawCode: string, query: string): () => void {
  const code = normalizeCode(rawCode);
  const { key, tema } = lerParamsOverlay(query);
  document.body.classList.toggle('mpo-claro', tema === 'claro');
  if (!onlineEnabled() || !isRoomCode(code) || !key) {
    root.innerHTML = `<div class="mpo"><div class="mpo-card mpo-espera"><b>Sobreposição do Mapas no chat</b><span>Link incompleto: copie de novo na página do Mapas no chat.</span></div></div>`;
    return () => document.body.classList.remove('mpo-claro');
  }
  let estado: EstadoLive | null = null;
  let status: { s: ConnStatus; detail?: string } = { s: 'conectando' };
  let chave = '';
  const desenhar = () => {
    // Só redesenha a foto quando a rodada muda (evita piscar a cada resposta do chat).
    const nova = estado ? `${estado.fase}|${estado.rodada}|${estado.atual?.foto ?? ''}|${JSON.stringify(estado.revelacao)}|${JSON.stringify(estado.placarVs)}|${JSON.stringify(estado.lideres)}` : '';
    const conn = status.s === 'online' ? '' : `<p class="mpo-conn">${esc(status.detail || STATUS[status.s])}</p>`;
    if (nova !== chave || !root.querySelector('.mpo')) {
      chave = nova;
      root.innerHTML = `<div class="mpo">${overlayMapasHtml(estado)}<div data-mpo-conn>${conn}</div></div>`;
      root.querySelector('.mp-foto')?.classList.add('mp-nitido');
    } else {
      const div = document.createElement('div');
      div.innerHTML = overlayMapasHtml(estado);
      const novoRodape = div.querySelector('.mpo-rodape');
      const rodape = root.querySelector('.mpo-rodape');
      if (novoRodape && rodape) rodape.replaceWith(novoRodape);
      const c = root.querySelector('[data-mpo-conn]');
      if (c) c.innerHTML = conn;
    }
  };
  const parar = assistirMapas(
    code,
    key,
    (e) => {
      estado = e;
      desenhar();
    },
    (s, detail) => {
      status = { s, detail };
      desenhar();
    },
  );
  const tick = window.setInterval(() => {
    const el = root.querySelector<HTMLElement>('[data-mpo-tempo]');
    if (el && estado?.fimEm) el.textContent = `${Math.ceil(Math.max(0, estado.fimEm - Date.now()) / 1000)} s`;
  }, 250);
  desenhar();
  return () => {
    parar();
    window.clearInterval(tick);
    document.body.classList.remove('mpo-claro');
  };
}
