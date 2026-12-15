import type { Ponto } from '../game/mapas';
import { MOTIVO_ENVIO_MAX } from '../game/envios';
import { onlineEnabled } from '../online/api';
import { aprovarEnvio, getEnviosAdmin, recusarEnvio, type EnvioAdmin, type EnviosAdmin, type StatusEnvio } from '../online/envios';
import { hrefPerfil } from '../online/ranked';
import { esc } from './html';
import { urlAsset } from './mapas';
import { minimapaHtml, montarMinimapa, type Minimapa } from './minimapa';

/**
 * #/admin/envios — só o dono do site: analisa as fotos de mapa enviadas pelos jogadores.
 * Mostra uma por vez: a foto, quem mandou, o mapa e o minimapa com a câmera que o jogador marcou
 * (clicar no minimapa corrige). Aprovar grava a câmera e põe a foto entre as fotos novas: ela
 * entra no jogo amanhã e, no competitivo e nos modos de zoom, quando tiver detalhe publicado
 * (aba Detalhes). Recusar apaga a imagem e mostra o motivo ao jogador.
 */

const FILTROS: [StatusEnvio, string][] = [
  ['pendente', 'Na fila'],
  ['aprovada', 'Aprovadas'],
  ['recusada', 'Recusadas'],
];
/** Motivos prontos para a recusa (um clique preenche o campo). */
export const MOTIVOS_PRONTOS = ['HUD, arma ou agente na frente', 'Lugar que já está no jogo', 'Imagem escura ou borrada', 'Não dá para reconhecer o lugar', 'Não é um screenshot do jogo'];
const quando = (ms: number) => new Date(ms).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });

/** Uma linha das listas de já analisadas. */
export function analisadaHtml(e: EnvioAdmin): string {
  return `<li class="env-item env-${e.status}">
      ${e.status === 'recusada' ? '<span class="env-mini env-mini-vazia" aria-hidden="true">✕</span>' : `<a href="${esc(e.photo)}" target="_blank" rel="noopener"><img class="env-mini" src="${esc(e.photo)}" alt="" width="160" height="90" loading="lazy" decoding="async" /></a>`}
      <div class="env-item-txt"><span class="env-linha"><b>${esc(e.mapName)}</b> · <a href="${hrefPerfil(e.nickname)}">${esc(e.nickname)}</a></span>
        <small>${e.reviewedAt ? `analisada em ${quando(e.reviewedAt)}` : `enviada em ${quando(e.at)}`}${e.status === 'aprovada' ? ` · id <code>${esc(e.photoId)}</code>` : e.reason ? ` · motivo: ${esc(e.reason)}` : ''}</small></div>
    </li>`;
}

export function mountAdminEnviosPage(main: HTMLElement): () => void {
  main.innerHTML = `<section class="card cam-page env-adm">
    <p class="eyebrow">Mapas · só para você</p>
    <h1>📥 Fotos enviadas</h1>
    <div data-env aria-live="polite"><p class="muted">Carregando…</p></div>
  </section>`;
  const box = main.querySelector<HTMLElement>('[data-env]')!;
  if (!onlineEnabled()) {
    box.innerHTML = '<p class="muted">Precisa do servidor do Trivia VLR.</p>';
    return () => {};
  }
  let alive = true;
  let mm: Minimapa | null = null;
  let filtro: StatusEnvio = 'pendente';
  let view: EnviosAdmin | null = null;
  /** A câmera da foto em análise: começa na que o jogador marcou; o clique no minimapa corrige. */
  let camera: Ponto | null = null;
  let ocupado = false;
  let msg = '';

  const filtrosHtml = () =>
    `<nav class="rk-seletor env-filtros" aria-label="Filtrar os envios">${FILTROS.map(
      ([id, rot]) => `<button type="button" data-env-filtro="${id}"${id === filtro ? ' aria-current="page"' : ''}>${rot}${id === 'pendente' && view ? ` (${view.pending})` : ''}</button>`,
    ).join('')}</nav>`;

  function draw() {
    if (!alive || !view) return;
    mm?.destroy();
    mm = null;
    const aviso = msg ? `<p class="fine" role="status">${esc(msg)}</p>` : '';
    if (filtro !== 'pendente') {
      box.innerHTML = `${filtrosHtml()}${aviso}${view.submissions.length ? `<ul class="env-lista">${view.submissions.map(analisadaHtml).join('')}</ul>` : '<p class="muted">Nada aqui ainda.</p>'}`;
      return wire();
    }
    const e = view.submissions[0];
    if (!e) {
      box.innerHTML = `${filtrosHtml()}${aviso}<p class="muted">Nenhuma foto esperando análise.</p>`;
      return wire();
    }
    const m = view.maps.find((x) => x.id === e.map) ?? { id: e.map, nome: e.mapName, minimapa: '' };
    camera ??= { x: e.x, y: e.y };
    box.innerHTML = `${filtrosHtml()}${aviso}
      <div class="cam-grid">
        <div>
          <a href="${esc(e.photo)}" target="_blank" rel="noopener" title="Abrir a foto em tamanho real"><img class="cam-foto" src="${esc(e.photo)}" alt="Foto enviada" /></a>
          <h2 class="cam-tit">${esc(m.nome)} · enviada por <a href="${hrefPerfil(e.nickname)}">${esc(e.nickname)}</a></h2>
          <p class="muted">${quando(e.at)} · ${view.pending} na fila</p>
          <p class="fine muted">O ponto no minimapa é onde o jogador disse que a câmera estava. Clique para corrigir antes de aprovar.
            Aprovada, a foto entra no jogo amanhã; para o competitivo e os modos de zoom, marque e publique um detalhe nela na aba 🎯 Detalhes.</p>
          <label class="env-motivo">Motivo da recusa (o jogador lê)
            <input type="text" maxlength="${MOTIVO_ENVIO_MAX}" data-env-motivo placeholder="Opcional" /></label>
          <p class="env-motivos">${MOTIVOS_PRONTOS.map((t) => `<button type="button" class="btn small ghost" data-env-pronto="${esc(t)}">${esc(t)}</button>`).join('')}</p>
        </div>
        <div>
          ${m.minimapa ? minimapaHtml(m, urlAsset(m.minimapa)) : '<p class="muted">Mapa desconhecido.</p>'}
          <div class="cam-acoes">
            <button class="btn primary" data-env-aprovar${ocupado ? ' disabled' : ''}>✓ Aprovar</button>
            <button class="btn" data-env-recusar${ocupado ? ' disabled' : ''}>✕ Recusar</button>
            <button class="btn ghost" data-env-voltar-ponto>↺ Ponto do jogador</button>
          </div>
        </div>
      </div>`;
    const el = box.querySelector<HTMLElement>('[data-minimapa]');
    if (el) {
      mm = montarMinimapa(el, { onPalpite: (p) => (camera = p) });
      mm.setPalpite(camera);
    }
    wire();
  }

  async function decidir(aprovar: boolean) {
    const e = view?.submissions[0];
    if (!e || !camera || ocupado || filtro !== 'pendente') return;
    const motivo = box.querySelector<HTMLInputElement>('[data-env-motivo]')?.value.trim() ?? '';
    ocupado = true;
    box.querySelectorAll<HTMLButtonElement>('[data-env-aprovar], [data-env-recusar]').forEach((b) => (b.disabled = true));
    const r = aprovar ? await aprovarEnvio(e.id, camera) : await recusarEnvio(e.id, motivo);
    if (!alive) return;
    ocupado = false;
    // Já analisada em outra aba (409): sai da fila do mesmo jeito.
    if (!r.ok && r.status !== 409) {
      msg = `Não deu: ${r.status === 0 ? 'sem conexão com o servidor' : r.error}.`;
      return draw();
    }
    msg = r.ok ? (aprovar ? `Aprovada: a foto de ${e.nickname} entra no jogo amanhã.` : `Recusada: a foto de ${e.nickname} foi apagada.`) : 'Esse envio já tinha sido analisado.';
    view!.submissions = view!.submissions.slice(1);
    view!.pending = Math.max(0, view!.pending - 1);
    camera = null;
    // A fila veio com um limite: acabou a página, busca a próxima.
    if (!view!.submissions.length && view!.pending > 0) return void load();
    draw();
  }

  function wire() {
    box.querySelectorAll<HTMLButtonElement>('[data-env-filtro]').forEach((b) =>
      b.addEventListener('click', () => {
        filtro = b.dataset.envFiltro as StatusEnvio;
        msg = '';
        camera = null;
        void load();
      }),
    );
    box.querySelector('[data-env-aprovar]')?.addEventListener('click', () => void decidir(true));
    box.querySelector('[data-env-recusar]')?.addEventListener('click', () => void decidir(false));
    box.querySelector('[data-env-voltar-ponto]')?.addEventListener('click', () => {
      const e = view?.submissions[0];
      if (!e) return;
      camera = { x: e.x, y: e.y };
      mm?.setPalpite(camera);
    });
    box.querySelectorAll<HTMLButtonElement>('[data-env-pronto]').forEach((b) =>
      b.addEventListener('click', () => {
        const campo = box.querySelector<HTMLInputElement>('[data-env-motivo]');
        if (campo) campo.value = b.dataset.envPronto ?? '';
      }),
    );
  }

  async function load() {
    const r = await getEnviosAdmin(filtro);
    if (!alive) return;
    if (!r.ok) {
      box.innerHTML = `<p class="muted">${esc(r.status === 403 ? 'Só o dono do site analisa as fotos enviadas.' : r.status === 0 ? 'Sem conexão com o servidor agora.' : r.error)}</p>`;
      return;
    }
    view = r.data;
    draw();
  }

  void load();
  return () => {
    alive = false;
    mm?.destroy();
  };
}
