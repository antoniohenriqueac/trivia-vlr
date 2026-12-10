import { getCameras, onlineEnabled, setCamera, setDetalhe, type CameraFoto, type CamerasView } from '../online/api';
import type { Ponto } from '../game/mapas';
import { esc } from './html';
import { urlAsset } from './mapas';
import { minimapaHtml, montarMinimapa, type Minimapa } from './minimapa';

/**
 * #/cameras — só o dono do site: marca no minimapa ONDE A CÂMERA ESTAVA em cada foto do modo Mapas.
 * Cada clique é salvo no servidor na hora; a marcação passa a valer no jogo a partir de amanhã
 * (a diária de hoje não muda). Com o mínimo marcado, o Diário de mapas só sorteia fotos marcadas.
 * Minimapa com zoom (o mesmo do jogo): +/−, roda do mouse, pinça; com zoom, arrastar move o mapa.
 * Atalhos: Enter = próxima pendente · ←/→ = navegar (fora do minimapa) · Delete = apagar a marcação.
 * Foto que não presta (ex.: versão antiga do mapa), nova ou do jogo, pode ser descartada daqui — o mesmo descarte
 * de #/detalhes: some desta lista e sai do jogo a partir de amanhã. Dá para desfazer o último.
 */
export function mountCamerasPage(main: HTMLElement): () => void {
  main.innerHTML = `<section class="card cam-page">
    <p class="eyebrow">Mapas · só para você</p>
    <h1>📷 Marcar câmeras</h1>
    <div data-cam aria-live="polite"><p class="muted">Carregando…</p></div>
  </section>`;
  const box = main.querySelector<HTMLElement>('[data-cam]')!;
  if (!onlineEnabled()) {
    box.innerHTML = '<p class="muted">Precisa do servidor do Trivia VLR.</p>';
    return () => {};
  }
  let alive = true;
  let view: CamerasView | null = null;
  let visiveis: CameraFoto[] = [];
  let i = 0;
  let filtroMapa = '';
  let soPendentes = true;
  let tipo: '' | 'jogo' | 'novas' = '';
  let msg = '';
  let mm: Minimapa | null = null;
  let salvarDepois: number | undefined;
  /** Último descarte (para o botão Desfazer): a foto e onde ela estava na lista. */
  let descarte: { f: CameraFoto; pos: number } | null = null;

  const mapaDe = (id: string) => view!.mapas.find((m) => m.id === id)!;
  const doJogo = () => view!.fotos.filter((f) => !f.nova);
  const novas = () => view!.fotos.filter((f) => f.nova);
  const marcadas = () => doJogo().filter((f) => f.camera).length;
  const estadoTxt = (f: CameraFoto) =>
    `${esc(f.nome)}${f.site ? ' · spike site' : ''}${f.nova ? ' · <b class="det-nova">foto nova</b>' : ''}${f.camera ? (f.valendo ? ' · <b class="cam-ok">valendo</b>' : ' · <b class="cam-pend">salva · vale amanhã</b>') : ' · <span>sem marcação</span>'}`;
  const resumoTxt = () => {
    const falta = Math.max(0, view!.minimo - view!.valendoHoje);
    const n = novas();
    return `<b>${marcadas()}</b> de ${doJogo().length} fotos do jogo marcadas · <b>${view!.valendoHoje}</b> já valendo hoje.
      ${n.length ? `Fotos novas: <b>${n.filter((f) => f.camera).length}</b> de ${n.length} marcadas, <b>${n.filter((f) => f.valendo).length}</b> já no jogo. Foto nova com câmera entra no jogo no dia seguinte.` : ''}
      ${falta ? `O Diário de mapas passa a usar só fotos marcadas quando houver ${view!.minimo} valendo (faltam ${falta}).` : 'O Diário de mapas já sorteia só fotos marcadas.'}
      Marcações novas valem a partir de amanhã.`;
  };
  /** Atualiza só os textos (sem redesenhar o minimapa, para não perder o zoom). */
  function atualizarTextos() {
    const f = visiveis[i];
    const r = box.querySelector('[data-cam-resumo]');
    if (r) r.innerHTML = resumoTxt();
    const e = box.querySelector('[data-cam-estado]');
    if (e && f) e.innerHTML = estadoTxt(f);
    const m = box.querySelector('[data-cam-msg]');
    if (m) m.textContent = msg;
    box.querySelector('[data-cam-apagar]')?.toggleAttribute('hidden', !f?.camera);
    box.querySelector('[data-cam-desfazer]')?.toggleAttribute('hidden', !descarte);
  }

  function filtrar(manterId?: string) {
    visiveis = view!.fotos.filter(
      (f) => (!filtroMapa || f.mapa === filtroMapa) && (!tipo || (tipo === 'novas') === !!f.nova) && (!soPendentes || !f.camera || f.id === manterId),
    );
    const k = manterId ? visiveis.findIndex((f) => f.id === manterId) : -1;
    i = k >= 0 ? k : Math.min(i, Math.max(0, visiveis.length - 1));
    render();
  }

  function render() {
    if (!alive || !view) return;
    mm?.destroy();
    mm = null;
    const f = visiveis[i];
    const resumo = `<p class="cam-resumo" data-cam-resumo>${resumoTxt()}</p>`;
    const filtros = `<div class="cam-filtros">
      <select data-cam-mapa aria-label="Mapa"><option value="">Todos os mapas</option>${view.mapas
        .map((m) => `<option value="${esc(m.id)}"${m.id === filtroMapa ? ' selected' : ''}>${esc(m.nome)}</option>`)
        .join('')}</select>
      <select data-cam-tipo aria-label="Quais fotos"><option value="">Todas as fotos</option><option value="jogo"${tipo === 'jogo' ? ' selected' : ''}>Só as do jogo</option><option value="novas"${tipo === 'novas' ? ' selected' : ''}>Só as novas</option></select>
      <label><input type="checkbox" data-cam-pend${soPendentes ? ' checked' : ''} /> só pendentes</label>
      <span class="muted">${visiveis.length ? `foto ${i + 1} de ${visiveis.length}` : ''}</span>
    </div>`;
    if (!f) {
      box.innerHTML = `${resumo}${filtros}<p class="lead">Nada pendente neste filtro 🎉</p>
        <p class="fine" role="status" data-cam-msg>${esc(msg)}</p>
        <button class="btn" data-cam-desfazer${descarte ? '' : ' hidden'}>↩ Desfazer descarte</button>`;
      wire();
      return;
    }
    const m = mapaDe(f.mapa);
    box.innerHTML = `${resumo}${filtros}
      <div class="cam-grid">
        <div>
          <a href="${esc(urlAsset(f.foto))}" target="_blank" rel="noopener" title="Abrir a foto em tamanho real"><img class="cam-foto" src="${esc(urlAsset(f.foto))}" alt="Foto: ${esc(f.nomePt)}" /></a>
          <h2 class="cam-tit">${esc(f.nomePt)} · ${esc(m.nome)}</h2>
          <p class="muted" data-cam-estado>${estadoTxt(f)}</p>
          <p class="fine muted">Clique no minimapa <b>onde a câmera estava</b> (de onde a foto foi tirada) — salva na hora.
            Zoom: <kbd>+</kbd>/<kbd>−</kbd>, roda do mouse ou pinça; com zoom, arraste para mover. Com o minimapa selecionado,
            as setas ajustam o ponto. <kbd>Enter</kbd> próxima · <kbd>Delete</kbd> apagar. Clique na foto para abrir em tamanho real.</p>
          <p class="fine" role="status" data-cam-msg>${esc(msg)}</p>
        </div>
        <div>
          ${minimapaHtml(m, urlAsset(m.minimapa))}
          <p class="cam-legenda">${f.callout ? '<span><i class="cam-callout"></i>callout (alvo antigo)</span>' : ''}<span><i class="cam-camera"></i>câmera</span></p>
          <div class="cam-acoes">
            <button class="btn" data-cam-ant${i === 0 ? ' disabled' : ''}>← Anterior</button>
            <button class="btn primary" data-cam-prox>Próxima →</button>
            <button class="btn" data-cam-apagar${f.camera ? '' : ' hidden'}>Apagar marcação</button>
            <button class="btn" data-cam-descartar title="Tira a foto da lista e do jogo a partir de amanhã (ex.: versão antiga do mapa)">🗑 Descartar foto</button>
            <button class="btn" data-cam-desfazer${descarte ? '' : ' hidden'}>↩ Desfazer descarte</button>
          </div>
        </div>
      </div>`;
    mm = montarMinimapa(box.querySelector<HTMLElement>('[data-minimapa]')!, {
      fixas: f.callout ? [{ p: f.callout, tipo: 'outro' }] : [],
      onPalpite: (p) => marcarDepois(f, p),
      onConfirmar: proxima,
    });
    if (f.camera) mm.setPalpite(f.camera);
    wire();
  }

  /** Salva com um respiro: as setas do teclado mexem o ponto várias vezes seguidas. */
  function marcarDepois(f: CameraFoto, p: Ponto) {
    f.camera = p;
    f.valendo = false;
    atualizarTextos();
    clearTimeout(salvarDepois);
    salvarDepois = window.setTimeout(() => {
      salvarDepois = undefined;
      void salvar(f, p);
    }, 350);
  }

  async function salvar(f: CameraFoto, p: Ponto | null) {
    f.camera = p;
    f.valendo = false;
    msg = '';
    if (!p && visiveis[i] === f) mm?.setPalpite(null);
    atualizarTextos();
    const r = await setCamera(f.id, p);
    if (!alive) return;
    msg = r.ok ? '' : `Não salvou: ${r.error}. Clique de novo para tentar outra vez.`;
    if (visiveis[i] === f) atualizarTextos();
  }

  /** Descarta a foto atual (some da lista; sai do jogo a partir de amanhã). */
  async function descartar() {
    const f = visiveis[i];
    if (!view || !f) return;
    flush();
    const proximo = (visiveis[i + 1] ?? visiveis[i - 1])?.id;
    const pos = view.fotos.indexOf(f);
    view.fotos.splice(pos, 1);
    descarte = { f, pos };
    msg = `“${f.nomePt}” descartada.`;
    filtrar(proximo);
    const r = await setDetalhe(f.id, 0, { estado: 'descartada' });
    if (!alive || r.ok) return;
    // Não salvou: a foto volta para a lista.
    if (descarte?.f === f) descarte = null;
    if (!view.fotos.includes(f)) view.fotos.splice(Math.min(pos, view.fotos.length), 0, f);
    msg = `Não descartou “${f.nomePt}”: ${r.error}.`;
    filtrar(f.id);
  }

  /** Desfaz o último descarte: a foto volta para a lista (e fica pendente em #/detalhes). */
  async function desfazer() {
    if (!view || !descarte) return;
    const { f, pos } = descarte;
    descarte = null;
    flush();
    const r = await setDetalhe(f.id, 0, { estado: 'apagada' });
    if (!alive) return;
    if (!r.ok) {
      descarte = { f, pos };
      msg = `Não desfez: ${r.error}.`;
      atualizarTextos();
      return;
    }
    if (!view.fotos.includes(f)) view.fotos.splice(Math.min(pos, view.fotos.length), 0, f);
    msg = '';
    filtrar(f.id);
  }

  function ir(k: number) {
    msg = '';
    flush();
    i = Math.max(0, Math.min(visiveis.length - 1, k));
    render();
  }
  const proxima = () => {
    flush();
    if (soPendentes) filtrar(visiveis[i + 1]?.id);
    else ir(i + 1);
  };
  /** Trocar de foto com um salvamento pendente: salva já. */
  function flush() {
    if (salvarDepois === undefined) return;
    clearTimeout(salvarDepois);
    salvarDepois = undefined;
    const f = visiveis[i];
    if (f?.camera) void salvar(f, f.camera);
  }

  function wire() {
    box.querySelector<HTMLSelectElement>('[data-cam-mapa]')?.addEventListener('change', (e) => {
      filtroMapa = (e.target as HTMLSelectElement).value;
      i = 0;
      filtrar();
    });
    box.querySelector<HTMLSelectElement>('[data-cam-tipo]')?.addEventListener('change', (e) => {
      tipo = (e.target as HTMLSelectElement).value as typeof tipo;
      i = 0;
      filtrar();
    });
    box.querySelector<HTMLInputElement>('[data-cam-pend]')?.addEventListener('change', (e) => {
      soPendentes = (e.target as HTMLInputElement).checked;
      filtrar(visiveis[i]?.id);
    });
    box.querySelector('[data-cam-ant]')?.addEventListener('click', () => ir(i - 1));
    box.querySelector('[data-cam-prox]')?.addEventListener('click', proxima);
    box.querySelector('[data-cam-apagar]')?.addEventListener('click', () => void salvar(visiveis[i], null));
    box.querySelector('[data-cam-descartar]')?.addEventListener('click', () => void descartar());
    box.querySelector('[data-cam-desfazer]')?.addEventListener('click', () => void desfazer());
  }

  const onKey = (e: KeyboardEvent) => {
    if (!view || e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) return;
    // Dentro do minimapa, setas/Enter/+/− são dele (mover o ponto, confirmar, zoom).
    if ((e.target as HTMLElement).closest?.('[data-minimapa]')) return;
    if (e.key === 'Enter') proxima();
    else if (e.key === 'ArrowRight') ir(i + 1);
    else if (e.key === 'ArrowLeft') ir(i - 1);
    else if ((e.key === 'Delete' || e.key === 'Backspace') && visiveis[i]?.camera) void salvar(visiveis[i], null);
    else return;
    e.preventDefault();
  };
  document.addEventListener('keydown', onKey);

  void getCameras().then((r) => {
    if (!alive) return;
    if (!r.ok) {
      box.innerHTML = `<p class="muted">${r.status === 403 || r.status === 401 ? 'Só o dono do site marca as câmeras.' : `Não carregou: ${esc(r.error)}`}</p>`;
      return;
    }
    view = r.data;
    filtrar();
  });

  return () => {
    flush();
    mm?.destroy();
    alive = false;
    document.removeEventListener('keydown', onKey);
  };
}
