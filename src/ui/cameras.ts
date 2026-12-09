import { getCameras, onlineEnabled, setCamera, type CameraFoto, type CamerasView } from '../online/api';
import { esc } from './html';
import { urlAsset } from './mapas';

/**
 * #/cameras — só o dono do site: marca no minimapa ONDE A CÂMERA ESTAVA em cada foto do modo Mapas.
 * Cada clique é salvo no servidor na hora; a marcação passa a valer no jogo a partir de amanhã
 * (a diária de hoje não muda). Com o mínimo marcado, o Diário de mapas só sorteia fotos marcadas.
 * Atalhos: Enter = próxima pendente · ←/→ = navegar · Delete = apagar a marcação.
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
  let msg = '';

  const mapaDe = (id: string) => view!.mapas.find((m) => m.id === id)!;
  const marcadas = () => view!.fotos.filter((f) => f.camera).length;
  const dot = (cls: string, p: { x: number; y: number }) => `<span class="cam-dot ${cls}" style="left:${p.x * 100}%;top:${p.y * 100}%"></span>`;

  function filtrar(manterId?: string) {
    visiveis = view!.fotos.filter((f) => (!filtroMapa || f.mapa === filtroMapa) && (!soPendentes || !f.camera || f.id === manterId));
    const k = manterId ? visiveis.findIndex((f) => f.id === manterId) : -1;
    i = k >= 0 ? k : Math.min(i, Math.max(0, visiveis.length - 1));
    render();
  }

  function render() {
    if (!alive || !view) return;
    const f = visiveis[i];
    const total = view.fotos.length;
    const n = marcadas();
    const falta = Math.max(0, view.minimo - view.valendoHoje);
    const resumo = `<p class="cam-resumo"><b>${n}</b> de ${total} fotos marcadas · <b>${view.valendoHoje}</b> já valendo hoje.
      ${falta ? `O Diário de mapas passa a usar só fotos marcadas quando houver ${view.minimo} valendo (faltam ${falta}).` : 'O Diário de mapas já sorteia só fotos marcadas.'}
      Marcações novas valem a partir de amanhã.</p>`;
    const filtros = `<div class="cam-filtros">
      <select data-cam-mapa aria-label="Mapa"><option value="">Todos os mapas</option>${view.mapas
        .map((m) => `<option value="${esc(m.id)}"${m.id === filtroMapa ? ' selected' : ''}>${esc(m.nome)}</option>`)
        .join('')}</select>
      <label><input type="checkbox" data-cam-pend${soPendentes ? ' checked' : ''} /> só pendentes</label>
      <span class="muted">${visiveis.length ? `foto ${i + 1} de ${visiveis.length}` : ''}</span>
    </div>`;
    if (!f) {
      box.innerHTML = `${resumo}${filtros}<p class="lead">Nada pendente neste filtro 🎉</p>`;
      wire();
      return;
    }
    const m = mapaDe(f.mapa);
    box.innerHTML = `${resumo}${filtros}
      <div class="cam-grid">
        <div>
          <img class="cam-foto" src="${esc(urlAsset(f.foto))}" alt="Foto: ${esc(f.nomePt)}" />
          <h2 class="cam-tit">${esc(f.nomePt)} · ${esc(m.nome)}</h2>
          <p class="muted">${esc(f.nome)}${f.site ? ' · spike site' : ''}${
            f.camera ? (f.valendo ? ' · <b class="cam-ok">valendo</b>' : ' · <b class="cam-pend">vale amanhã</b>') : ''
          }</p>
          <p class="fine muted">Clique no minimapa <b>onde a câmera estava</b> (de onde a foto foi tirada). Salva na hora.
            <kbd>Enter</kbd> próxima · <kbd>←</kbd>/<kbd>→</kbd> navegar · <kbd>Delete</kbd> apagar.</p>
          ${msg ? `<p class="fine" role="status">${esc(msg)}</p>` : ''}
        </div>
        <div>
          <div class="cam-mm" data-cam-mm><img src="${esc(urlAsset(m.minimapa))}" alt="Minimapa de ${esc(m.nome)}" draggable="false" />
            ${dot('cam-callout', f.callout)}${f.camera ? dot('cam-camera', f.camera) : ''}</div>
          <p class="cam-legenda"><span><i class="cam-callout"></i>callout (alvo antigo)</span><span><i class="cam-camera"></i>câmera</span></p>
          <div class="cam-acoes">
            <button class="btn" data-cam-ant${i === 0 ? ' disabled' : ''}>← Anterior</button>
            <button class="btn primary" data-cam-prox>Próxima →</button>
            ${f.camera ? '<button class="btn" data-cam-apagar>Apagar marcação</button>' : ''}
          </div>
        </div>
      </div>`;
    wire();
  }

  async function salvar(f: CameraFoto, p: { x: number; y: number } | null) {
    const antes = f.camera;
    f.camera = p;
    f.valendo = false;
    msg = '';
    render();
    const r = await setCamera(f.id, p);
    if (!alive) return;
    if (!r.ok) {
      f.camera = antes;
      msg = `Não salvou: ${r.error}`;
      render();
    }
  }

  function ir(k: number) {
    msg = '';
    i = Math.max(0, Math.min(visiveis.length - 1, k));
    render();
  }
  const proxima = () => (soPendentes ? filtrar(visiveis[i + 1]?.id) : ir(i + 1));

  function wire() {
    box.querySelector<HTMLSelectElement>('[data-cam-mapa]')?.addEventListener('change', (e) => {
      filtroMapa = (e.target as HTMLSelectElement).value;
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
    const mm = box.querySelector<HTMLElement>('[data-cam-mm]');
    mm?.addEventListener('click', (e) => {
      const r = mm.getBoundingClientRect();
      const c = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 1e4) / 1e4;
      void salvar(visiveis[i], { x: c((e.clientX - r.left) / r.width), y: c((e.clientY - r.top) / r.height) });
    });
  }

  const onKey = (e: KeyboardEvent) => {
    if (!view || e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) return;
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
    alive = false;
    document.removeEventListener('keydown', onKey);
  };
}
