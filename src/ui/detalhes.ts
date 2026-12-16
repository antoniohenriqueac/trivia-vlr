import { getDetalhes, onlineEnabled, publicarDetalhes, resolverReportesLugar, setCamera, setDetalhe, type DetalheFoto, type DetalhesView, type FotoDetalhes, type ReporteLugar } from '../online/api';
import { DIFICULDADES, type Ponto } from '../game/mapas';
import { sugerirLugar } from '../game/detalhe-sugestao';
import { confirmar as confirmarCaixa } from './confirmar';
import { esc } from './html';
import { urlAsset } from './mapas';
import { minimapaHtml, montarMinimapa, type Minimapa } from './minimapa';

/**
 * #/detalhes — só o dono do site: marca em cada foto do modo Mapas um DETALHE (um ponto na foto)
 * e o lugar dele no minimapa. O recorte com zoom vai ficar em volta do detalhe, e o jogo vai
 * pontuar o lugar do detalhe (o que o jogador vê) em vez do lugar da câmera.
 *
 * Por enquanto é só a ferramenta: o jogo NÃO usa nada daqui, e as fotos novas não entram em sorteio.
 *
 * Fluxo: a mira começa no centro da foto (clique na foto para mover) e um clique no mapa salva o lugar
 * dela. Não há mais sugestão de lugar: o marcador antigo da foto (wiki) não é o que a mira aponta, e
 * os detalhes gravados nele aparecem na lista "Lugar suspeito" para corrigir.
 *
 * Marcação livre: quantos detalhes quiser por foto. Com um detalhe salvo, um novo clique na foto
 * já começa OUTRO detalhe naquele ponto (clique na foto, clique no mapa, clique na foto…). Todos
 * os detalhes da foto aparecem numerados na foto e no mapa; clicar num número abre aquele detalhe
 * para corrigir (aí o clique na foto move a mira dele). Também dá para marcar a câmera.
 */
const ZOOM = DIFICULDADES.dificil.zoom;
type Alvo = 'detalhe' | 'camera';
type Tipo = '' | 'jogo' | 'novas';

type Situacao = 'pendentes' | 'apublicar' | 'noar' | 'suspeitas' | 'reportadas' | 'todas';

export function mountDetalhesPage(main: HTMLElement): () => void {
  main.innerHTML = `<section class="card cam-page det-page">
    <p class="eyebrow">Mapas · só para você</p>
    <h1>🎯 Marcar detalhes</h1>
    <div data-det aria-live="polite"><p class="muted">Carregando…</p></div>
  </section>`;
  const box = main.querySelector<HTMLElement>('[data-det]')!;
  if (!onlineEnabled()) {
    box.innerHTML = '<p class="muted">Precisa do servidor do Trivia VLR.</p>';
    return () => {};
  }
  let alive = true;
  let view: DetalhesView | null = null;
  let visiveis: FotoDetalhes[] = [];
  let i = 0;
  let filtroMapa = '';
  let tipo: Tipo = '';
  /** Quais fotos aparecem: as que faltam marcar, as que já têm detalhe (para voltar e marcar mais) ou todas. */
  let situacao: Situacao = 'pendentes';
  let slot = 0;
  /** true = um detalhe já salvo foi aberto pelo número para corrigir: clicar na foto move a mira dele. */
  let editando = false;
  let alvo: Alvo = 'detalhe';
  let msg = '';
  let mm: Minimapa | null = null;
  /** Mira (ponto na foto) e lugar no mapa do slot aberto; `sugerido` = o lugar ainda é só a sugestão. */
  let mira: Ponto = { x: 0.5, y: 0.5 };
  let lugar: Ponto | null = null;
  let sugerido = false;
  /** A mira do detalhe aberto foi escolhida com um clique na foto (o S só salva assim, para não criar detalhe no centro por engano). */
  let miraClicada = false;
  /** Área jogável de cada minimapa (canal alfa), para a sugestão de lugar não atravessar parede. */
  const chaos = new Map<string, Promise<((x: number, y: number) => boolean) | undefined>>();
  let salvarDepois: number | undefined;
  /** Fotos mexidas nesta visita: continuam na lista mesmo com "só pendentes", para dar para voltar nelas. */
  const mexidas = new Set<string>();

  const mapaDe = (id: string) => view!.mapas.find((m) => m.id === id)!;
  const det = (f: FotoDetalhes, s = slot): DetalheFoto | undefined => f.detalhes.find((d) => d.slot === s);
  const oks = (f: FotoDetalhes) => f.detalhes.filter((d) => d.estado === 'ok');
  /** Número (1, 2, 3…) de um detalhe salvo, na ordem em que aparece na lista. */
  const numero = (f: FotoDetalhes, s: number) => oks(f).findIndex((d) => d.slot === s) + 1;
  /** Slot livre para um detalhe novo (o 0 quando a foto ainda não tem nenhum: troca o "sem detalhe"). */
  const slotNovo = (f: FotoDetalhes) => (oks(f).length ? Math.max(...oks(f).map((d) => d.slot)) + 1 : 0);
  /** Resolvida = tem algum detalhe, ou foi dada como sem detalhe / descartada. */
  const resolvida = (f: FotoDetalhes) => f.detalhes.length > 0;
  /** A foto tem detalhe marcado diferente do que está no ar: publicar mudaria algo nela. */
  const aPublicar = (f: FotoDetalhes) => JSON.stringify(oks(f).map((d) => ({ fx: d.fx, fy: d.fy, x: d.x, y: d.y }))) !== JSON.stringify(f.publicados ?? []);
  /** A foto tem detalhe valendo para os jogadores, e nada esperando publicação. */
  const noAr = (f: FotoDetalhes) => (f.publicados?.length ?? 0) > 0 && !aPublicar(f);
  /**
   * Detalhe gravado exatamente no marcador antigo da foto (a sugestão amarela que o Enter aceitava): o lugar não é
   * o que a mira mostra, e o jogo ignora esse detalhe até ele ser corrigido.
   */
  const noMarcador = (f: FotoDetalhes, d: DetalheFoto) =>
    d.estado === 'ok' &&
    ((!!f.callout && Math.abs(f.callout.x - d.x!) < 0.0005 && Math.abs(f.callout.y - d.y!) < 0.0005) ||
      // Ou em cima da câmera (até 10 px): o "Sugerir lugar" gravava ali quando a câmera estava fora da área jogável.
      (!!f.camera && Math.hypot(f.camera.x - d.x!, f.camera.y - d.y!) * 1024 <= 10));
  /**
   * Dois detalhes com o ponto quase no mesmo lugar da FOTO e lugares bem diferentes no MAPA: um dos dois está
   * errado (ex.: a mira de um detalhe antigo foi movida para outro ponto e ele ficou com o lugar de antes).
   */
  const emConflito = (f: FotoDetalhes, d: DetalheFoto) =>
    oks(f).some((e) => e.slot !== d.slot && Math.hypot(e.fx! - d.fx!, e.fy! - d.fy!) < 0.04 && Math.hypot(e.x! - d.x!, e.y! - d.y!) * 1024 > 60);
  const suspeitos = (f: FotoDetalhes) => oks(f).filter((d) => noMarcador(f, d) || emConflito(f, d));
  /** Reportes de lugar errado ainda abertos (de jogadores, na revelação da rodada). */
  const reportes = (f: FotoDetalhes) => f.reportes ?? [];
  /** O detalhe salvo de um reporte: o mesmo ponto na foto (o lugar pode ter mudado depois). */
  const slotDoReporte = (f: FotoDetalhes, r: ReporteLugar) => oks(f).find((d) => Math.abs(d.fx! - r.fx) < 0.002 && Math.abs(d.fy! - r.fy) < 0.002)?.slot;
  const naSituacao = (f: FotoDetalhes, v: Situacao) =>
    v === 'todas' ||
    (v === 'noar' ? noAr(f) : v === 'apublicar' ? aPublicar(f) : v === 'suspeitas' ? suspeitos(f).length > 0 : v === 'reportadas' ? reportes(f).length > 0 : !resolvida(f));
  /** Os reportes abertos da foto, com o detalhe de cada um e o botão de resolver todos. */
  const reportesHtml = (f: FotoDetalhes) => {
    const rs = reportes(f);
    if (!rs.length) return '';
    const linha = (r: ReporteLugar) => {
      const s = slotDoReporte(f, r);
      const qual = s === undefined ? 'detalhe que não existe mais' : `detalhe ${numero(f, s)}`;
      const abrir = s === undefined ? '' : ` <button type="button" class="btn small ghost" data-det-rep-slot="${s}">Abrir</button>`;
      return `<li><b>${esc(r.nick)}</b> · ${qual}${r.note ? ` · “${esc(r.note)}”` : ''}${abrir}</li>`;
    };
    return `<div class="det-reportes"><p><b>📍 ${rs.length} reporte${rs.length === 1 ? '' : 's'} de lugar errado</b> <span class="muted">(rosa no mapa: onde a pessoa acha que fica)</span></p>
      <ul>${rs.map(linha).join('')}</ul>
      <button type="button" class="btn small" data-det-resolver title="Corrigiu o lugar (ou viu que estava certo)? Fecha os reportes desta foto.">✓ Resolver reportes desta foto</button></div>`;
  };
  const descartada = (f: FotoDetalhes) => f.detalhes.some((d) => d.estado === 'descartada');
  const estadoTxt = (f: FotoDetalhes) => {
    if (descartada(f)) return `${f.nova ? '<b class="det-nova">foto nova</b>' : 'foto do jogo'} · <b class="cam-pend">descartada${f.nova ? '' : ' (fora do jogo a partir do dia seguinte)'}</b>`;
    const n = oks(f).length;
    const d0 = n ? undefined : f.detalhes[0];
    const base = f.nova ? `<b class="det-nova">foto nova · ${f.camera ? 'entra no jogo pela câmera' : 'fora do jogo até ter câmera'}</b>` : 'foto do jogo';
    const st = n
      ? `<b class="cam-ok">${n} detalhe${n === 1 ? '' : 's'} marcado${n === 1 ? '' : 's'}</b>`
      : !d0
        ? '<span>pendente</span>'
        : d0.estado === 'sem'
          ? '<b class="cam-pend">sem detalhe bom (vale a câmera)</b>'
          : '<b class="cam-pend">descartada</b>';
    const ar = aPublicar(f) ? ' · <b class="det-espera">esperando publicar</b>' : noAr(f) ? ' · <b class="cam-ok">no ar</b>' : '';
    return `${base} · ${st}${ar}${f.camera ? '' : ' · <span>sem câmera</span>'}`;
  };
  const resumoTxt = () => {
    const fs = view!.fotos;
    const jogo = fs.filter((f) => !f.nova);
    const novas = fs.filter((f) => f.nova);
    const ok = (l: FotoDetalhes[]) => l.filter((f) => oks(f).length).length;
    const total = fs.reduce((t, f) => t + oks(f).length, 0);
    const ar = fs.reduce((t, f) => t + (f.publicados?.length ?? 0), 0);
    const quando = view!.publicadoEm ? new Date(view!.publicadoEm).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : null;
    return `<b class="cam-ok">${ar}</b> detalhe${ar === 1 ? '' : 's'} no ar para os jogadores${quando ? ` (última publicação: ${quando})` : ' (nada publicado ainda)'} ·
      <b>${total}</b> marcado${total === 1 ? '' : 's'} ao todo ·
      Fotos do jogo: <b>${ok(jogo)}</b> de ${jogo.length} com detalhe · Fotos novas: <b>${ok(novas)}</b> de ${novas.length} com detalhe,
      ${novas.filter(descartada).length} descartadas${jogo.some(descartada) ? ` · Fotos do jogo descartadas: <b>${jogo.filter(descartada).length}</b>` : ''}.
      <b>Em todo modo com zoom de 3,5×, a foto com detalhe publicado vira recorte em volta dele, valendo o lugar do detalhe. O que você marca só vai para os jogadores quando você clica em Publicar.</b> Vale na hora: na diária e no semanal já em andamento, e nas próximas partidas do Duelo, do 1x1 ao vivo, do modo livre e do chat. Foto nova com câmera marcada entra no jogo no dia seguinte, valendo a câmera.`;
  };

  /** Recorte que o jogador veria (zoom do Difícil), centrado na mira e preso dentro da foto. */
  function recorte() {
    const w = 1 / ZOOM;
    const c = (v: number) => Math.min(1 - w, Math.max(0, v - w / 2));
    return { x: c(mira.x), y: c(mira.y), w };
  }
  const pct = (n: number) => `${Math.round(n * 1e4) / 1e2}%`;
  function desenharFoto() {
    const r = recorte();
    const miraEl = box.querySelector<HTMLElement>('[data-det-mira]');
    const ret = box.querySelector<HTMLElement>('[data-det-ret]');
    const prev = box.querySelector<HTMLElement>('[data-det-previa] img');
    if (miraEl) Object.assign(miraEl.style, { left: pct(mira.x), top: pct(mira.y) });
    if (ret) Object.assign(ret.style, { left: pct(r.x), top: pct(r.y), width: pct(r.w), height: pct(r.w) });
    if (prev) Object.assign(prev.style, { left: pct(-r.x * ZOOM), top: pct(-r.y * ZOOM) });
  }
  /** Números dos detalhes salvos: a fila de botões e os pontos em cima da foto (menos o que está aberto). */
  function desenharLista() {
    const f = visiveis[i];
    const lista = box.querySelector<HTMLElement>('[data-det-lista]');
    const pts = box.querySelector<HTMLElement>('[data-det-pts]');
    if (!f || !lista || !pts) return;
    const salvos = oks(f);
    const novo = !det(f) || det(f)!.estado !== 'ok';
    lista.innerHTML =
      salvos.map((d, k) => `<button type="button" class="btn small det-slot${d.slot === slot ? ' det-slot-atual' : ''}" data-det-slot="${d.slot}" title="Abrir o detalhe ${k + 1} para corrigir">${k + 1}</button>`).join('') +
      `<button type="button" class="btn small det-slot${novo ? ' det-slot-atual' : ''}" data-det-novo title="Começar um detalhe novo (N)">＋ Novo</button>`;
    pts.innerHTML = salvos
      .filter((d) => d.slot !== slot)
      .map((d) => `<button type="button" class="det-pt" data-det-slot="${d.slot}" style="left:${pct(d.fx!)};top:${pct(d.fy!)}" title="Abrir o detalhe ${numero(f, d.slot)}">${numero(f, d.slot)}</button>`)
      .join('');
    const abrirSlot = (el: HTMLElement) =>
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        flush();
        slot = Number(el.dataset.detSlot);
        editando = true;
        alvo = 'detalhe';
        abrir(true);
      });
    lista.querySelectorAll<HTMLElement>('[data-det-slot]').forEach(abrirSlot);
    pts.querySelectorAll<HTMLElement>('[data-det-slot]').forEach(abrirSlot);
    lista.querySelector('[data-det-novo]')?.addEventListener('click', () => novoDetalhe());
  }
  /** Começa um detalhe novo na foto atual (com a mira em `em`, ou no centro). */
  function novoDetalhe(em?: Ponto) {
    const f = visiveis[i];
    if (!f) return;
    flush();
    slot = slotNovo(f);
    editando = false;
    alvo = 'detalhe';
    abrir(true);
    if (em) {
      mira = em;
      miraClicada = true;
      desenharFoto();
    }
  }
  function atualizarTextos() {
    const f = visiveis[i];
    const set = (sel: string, html: string) => {
      const el = box.querySelector(sel);
      if (el) el.innerHTML = html;
    };
    set('[data-det-resumo]', resumoTxt());
    if (f) set('[data-det-estado]', estadoTxt(f));
    // Contadores dos filtros e do botão de publicar acompanham cada marcação.
    for (const v of ['pendentes', 'apublicar', 'noar', 'suspeitas', 'reportadas', 'todas'] as const) set(`[data-det-sit="${v}"] b`, String(contar(v)));
    const pub = box.querySelector<HTMLButtonElement>('[data-det-publicar]');
    if (pub) {
      const n = nPublicar();
      pub.disabled = !n;
      pub.innerHTML = `🚀 Publicar${n ? ` <b>${n}</b>` : ''}`;
    }
    set('[data-det-msg]', esc(msg));
    set(
      '[data-det-dica]',
      alvo === 'camera'
        ? 'Clique no mapa <b>onde a câmera estava</b>.'
        : sugerido
          ? 'O ponto amarelo é a <b>sugestão</b> (o lugar marcado na wiki). Se é ali que a mira aponta, aperte <kbd>Enter</kbd>. Se não, clique no lugar certo.'
          : lugar && editando && f && det(f) && !noMarcador(f, det(f)!) && emConflito(f, det(f)!)
            ? '⚠ Há <b>outro detalhe quase no mesmo ponto da foto</b>, mas num lugar bem diferente do mapa: um dos dois está errado. Confira a mira e o lugar deste; se for o errado, clique no lugar certo no mapa ou apague (<kbd>Delete</kbd>).'
          : lugar && editando && f && det(f) && noMarcador(f, det(f)!)
            ? '⚠ Este detalhe está com o lugar <b>em cima da câmera ou do marcador antigo da foto</b>, não o do que a mira aponta; o jogo não usa enquanto estiver assim. <b>Clique no mapa onde fica o ponto da mira</b> e depois publique.'
          : lugar && editando
            ? 'Corrigindo este detalhe: clique na foto para mover a mira ou no mapa para mudar o lugar. <kbd>N</kbd> começa um detalhe novo.'
            : lugar
              ? 'Detalhe salvo. <b>Clique em outro ponto da foto e aperte <kbd>S</kbd> para marcar mais um</b>, clique no mapa para corrigir o lugar, ou <kbd>D</kbd> para a próxima foto.'
              : f && oks(f).length
                ? 'Detalhe novo: clique na foto no ponto que quer marcar e depois no mapa onde ele fica.'
                : 'Clique no mapa <b>onde fica o que a mira está apontando</b>.',
    );
    box.querySelector('[data-det-apagar]')?.toggleAttribute('hidden', !f || !det(f));
    box.querySelector<HTMLButtonElement>('[data-det-ok]')?.toggleAttribute('disabled', !lugar && alvo === 'detalhe' && !(f && oks(f).length));
    desenharLista();
  }

  /** Quantas fotos há em cada situação, dentro do mapa e do tipo escolhidos. */
  const nPublicar = () => view!.fotos.filter(aPublicar).length;
  function contar(v: Situacao): number {
    const l = view!.fotos.filter((f) => (!filtroMapa || f.mapa === filtroMapa) && (!tipo || (tipo === 'novas') === f.nova));
    return l.filter((f) => naSituacao(f, v)).length;
  }
  function filtrar(manterId?: string) {
    visiveis = view!.fotos.filter(
      (f) => (!filtroMapa || f.mapa === filtroMapa) && (!tipo || (tipo === 'novas') === f.nova) && (f.id === manterId || naSituacao(f, situacao) || mexidas.has(f.id)),
    );
    const k = manterId ? visiveis.findIndex((f) => f.id === manterId) : -1;
    i = k >= 0 ? k : Math.min(i, Math.max(0, visiveis.length - 1));
    abrir();
  }

  /** Carrega o slot aberto da foto atual: o que está salvo, ou a mira no centro + a sugestão. */
  function abrir(manterSlot = false) {
    const f = visiveis[i];
    if (!manterSlot) {
      // Foto que já tem detalhes abre pronta para mais um; foto pendente abre no primeiro (com a sugestão).
      slot = f ? slotNovo(f) : 0;
      editando = false;
      alvo = 'detalhe';
      // Na lista "Lugar suspeito" a foto já abre no detalhe a corrigir: um clique no mapa troca o lugar dele.
      const ruim = f && situacao === 'suspeitas' ? suspeitos(f)[0] : undefined;
      if (ruim) {
        slot = ruim.slot;
        editando = true;
      }
      // Na lista "Reportados", a foto abre no detalhe do primeiro reporte.
      const rep = f && situacao === 'reportadas' ? reportes(f).map((r) => slotDoReporte(f, r)).find((s) => s !== undefined) : undefined;
      if (rep !== undefined) {
        slot = rep;
        editando = true;
      }
    }
    miraClicada = false;
    const d = f ? det(f) : undefined;
    if (d?.estado === 'ok') {
      mira = { x: d.fx!, y: d.fy! };
      lugar = { x: d.x!, y: d.y! };
      sugerido = false;
    } else {
      mira = { x: 0.5, y: 0.5 };
      // Sem sugestão de lugar: o marcador antigo da foto não é o que a mira aponta. O clique no mapa é obrigatório.
      sugerido = false;
      lugar = null;
    }
    render();
  }

  function render() {
    if (!alive || !view) return;
    mm?.destroy();
    mm = null;
    const f = visiveis[i];
    const sel = (v: string, atual: string) => (v === atual ? ' selected' : '');
    const resumo = `<p class="cam-resumo" data-det-resumo>${resumoTxt()}</p>`;
    const filtros = `<div class="cam-filtros">
      <select data-det-mapa aria-label="Mapa"><option value="">Todos os mapas</option>${view.mapas
        .map((m) => `<option value="${esc(m.id)}"${sel(m.id, filtroMapa)}>${esc(m.nome)}</option>`)
        .join('')}</select>
      <select data-det-tipo aria-label="Quais fotos"><option value="">Todas as fotos</option><option value="jogo"${sel('jogo', tipo)}>Só as do jogo</option><option value="novas"${sel('novas', tipo)}>Só as novas</option></select>
      <span class="det-sit" role="group" aria-label="Situação das fotos">${(
        [
          ['pendentes', 'Falta marcar'],
          ['apublicar', 'Para publicar'],
          ['noar', 'No ar'],
          ['suspeitas', '⚠ Lugar suspeito'],
          ['reportadas', '📍 Reportados'],
          ['todas', 'Todas'],
        ] as const
      )
        .map(([v, r]) => `<button type="button" class="btn small det-slot${v === situacao ? ' det-slot-atual' : ''}" data-det-sit="${v}"${v === situacao ? ' aria-pressed="true"' : ''}>${r} <b>${contar(v)}</b></button>`)
        .join('')}</span>
      <span class="muted">${visiveis.length ? `foto ${i + 1} de ${visiveis.length}` : ''}</span>
      <button type="button" class="btn small det-publicar" data-det-publicar${nPublicar() ? '' : ' disabled'} title="Manda para os jogadores tudo o que está marcado agora">🚀 Publicar${nPublicar() ? ` <b>${nPublicar()}</b>` : ''}</button>
    </div>`;
    if (!f) {
      box.innerHTML = `${resumo}${filtros}<p class="lead">${situacao === 'pendentes' ? 'Nada pendente neste filtro 🎉' : situacao === 'apublicar' ? 'Nada esperando publicação neste filtro.' : situacao === 'suspeitas' ? 'Nenhum detalhe com lugar suspeito neste filtro 🎉' : situacao === 'reportadas' ? 'Nenhum reporte aberto neste filtro 🎉' : 'Nenhuma foto neste filtro ainda.'}</p>`;
      wire();
      return;
    }
    const m = mapaDe(f.mapa);
    box.innerHTML = `${resumo}${filtros}
      <div class="cam-grid">
        <div>
          <div class="det-foto" data-det-foto title="Clique para mover a mira">
            <img src="${esc(urlAsset(f.foto))}" width="1280" height="720" alt="Foto: ${esc(f.nome)}" draggable="false" />
            <div class="det-ret" data-det-ret></div><div data-det-pts></div><div class="det-mira" data-det-mira></div>
          </div>
          <h2 class="cam-tit">${esc(f.nome)} · ${esc(m.nome)}</h2>
          <p class="muted" data-det-estado>${estadoTxt(f)}</p>
          ${reportesHtml(f)}
          <div class="det-previa-linha">
            <div class="det-previa" data-det-previa><img src="${esc(urlAsset(f.foto))}" alt="O recorte que o jogador veria" draggable="false" /></div>
            <p class="fine muted"><b>O que o jogador vai ver</b> no zoom ${String(ZOOM).replace('.', ',')}× (o retângulo tracejado). Clique na foto para mover a mira
              até algo reconhecível. <a href="${esc(urlAsset(f.foto))}" target="_blank" rel="noopener">Abrir a foto inteira</a>.</p>
          </div>
        </div>
        <div>
          <div class="det-slots">
            <label class="det-alvo"><input type="checkbox" data-det-camera${alvo === 'camera' ? ' checked' : ''} /> marcar a câmera</label>
          </div>
          ${minimapaHtml(m, urlAsset(m.minimapa))}
          <p class="cam-legenda"><span><i class="cam-camera"></i>${alvo === 'camera' ? 'câmera' : 'detalhe'}</span><span><i class="cam-callout"></i>${alvo === 'camera' ? 'detalhe' : 'câmera'}</span></p>
          <div class="det-slots det-slots-baixo"><span class="fine muted">Detalhes desta foto:</span><span class="det-lista" data-det-lista></span></div>
          <p class="fine" data-det-dica></p>
          <p class="fine" role="status" data-det-msg></p>
          <div class="det-acoes">
            <div class="det-acoes-linha det-acoes-salvar">
              <button class="btn primary" data-det-ok title="Salva e vai para a próxima foto (Enter)">✓ Confirmar e próxima <kbd>Enter</kbd></button>
              <button class="btn" data-det-ficar title="Salva e continua nesta foto para marcar outro detalhe (W)">✓ Confirmar e ficar <kbd>W</kbd></button>
            </div>
            <div class="det-acoes-linha det-acoes-nav">
              <button class="btn small" data-det-ant${i === 0 ? ' disabled' : ''}>← Anterior <kbd>A</kbd></button>
              <button type="button" class="btn small det-acoes-sugerir" data-det-sugerir title="Calcula o lugar pela câmera e pelo ponto clicado na foto e já salva o detalhe. (S)">🧭 Sugerir lugar <kbd>S</kbd></button>
              <button class="btn small" data-det-pular>Próxima → <kbd>D</kbd></button>
            </div>
            <div class="det-acoes-linha det-acoes-tirar">
              <button class="btn small" data-det-sem>${f.nova ? '🗑 Descartar foto' : 'Sem detalhe bom'}</button>
              ${f.nova ? '' : descartada(f) ? '<button class="btn small" data-det-voltar title="A foto volta para o jogo (a partir de amanhã)">↩ Desfazer descarte</button>' : '<button class="btn small" data-det-descartar title="Tira a foto do jogo a partir de amanhã (ex.: versão antiga do mapa)">🗑 Descartar foto</button>'}
              <button class="btn small" data-det-apagar hidden>Apagar este detalhe <kbd>Del</kbd></button>
            </div>
          </div>
          <p class="fine muted"><b>Atalhos:</b> <kbd>W</kbd> salva e fica nesta foto para mais um detalhe · <kbd>S</kbd> sugere o lugar do ponto clicado na foto e já salva · <kbd>A</kbd> foto anterior · <kbd>D</kbd> próxima foto.
            O clique no mapa já salva na hora. <kbd>Enter</kbd> confirma e vai para a próxima · <kbd>N</kbd> detalhe novo · <kbd>Delete</kbd> apaga o detalhe aberto.
            No mapa: <kbd>+</kbd>/<kbd>−</kbd> ou roda do mouse dão zoom, e com zoom dá para arrastar.</p>
        </div>
      </div>`;
    const outro = alvo === 'camera' ? lugar : f.camera;
    // Os outros detalhes já salvos desta foto ficam no mapa, numerados.
    const demais = oks(f)
      .filter((d) => d.slot !== slot || alvo === 'camera')
      .map((d) => ({ p: { x: d.x!, y: d.y! }, tipo: 'certo' as const, rotulo: String(numero(f, d.slot)) }));
    // Reportes abertos do detalhe aberto: onde os jogadores acham que fica (rosa, com o apelido).
    const deste = alvo === 'camera' ? [] : reportes(f).filter((r) => slotDoReporte(f, r) === slot);
    const reps = deste.map((r) => ({ p: r.p, tipo: 'reporte' as const, rotulo: r.nick }));
    mm = montarMinimapa(box.querySelector<HTMLElement>('[data-minimapa]')!, {
      fixas: [...demais, ...reps, ...(outro && alvo !== 'camera' ? [{ p: outro, tipo: 'outro' as const }] : [])],
      onPalpite: (p) => marcarDepois(f, p),
      onConfirmar: () => confirmar(),
    });
    const meu = alvo === 'camera' ? f.camera : lugar;
    if (meu) mm.setPalpite(meu);
    desenharFoto();
    atualizarTextos();
    wire();
  }

  /** Clique no mapa: salva com um respiro (as setas do teclado mexem o ponto várias vezes seguidas). */
  function marcarDepois(f: FotoDetalhes, p: Ponto) {
    if (alvo === 'camera') f.camera = p;
    else {
      lugar = p;
      sugerido = false;
    }
    atualizarTextos();
    clearTimeout(salvarDepois);
    const a = alvo;
    salvarDepois = window.setTimeout(() => {
      salvarDepois = undefined;
      void (a === 'camera' ? salvarCamera(f, p) : salvarDetalhe(f));
    }, 350);
  }

  /** Área jogável do minimapa (pixels opacos). Se a imagem não puder ser lida, a sugestão sai sem o limite da parede. */
  function chaoDe(mapa: string) {
    let c = chaos.get(mapa);
    if (!c) {
      c = new Promise((ok) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
          try {
            const cv = document.createElement('canvas');
            cv.width = cv.height = 1024;
            const ctx = cv.getContext('2d', { willReadFrequently: true })!;
            ctx.drawImage(img, 0, 0, 1024, 1024);
            const px = ctx.getImageData(0, 0, 1024, 1024).data;
            ok((x, y) => px[(y * 1024 + x) * 4 + 3] >= 40);
          } catch {
            ok(undefined);
          }
        };
        img.onerror = () => ok(undefined);
        img.src = urlAsset(mapaDe(mapa).minimapa);
      });
      chaos.set(mapa, c);
    }
    return c;
  }
  /**
   * Botão "Sugerir lugar" / tecla S: calcula o lugar pela câmera e pelo ponto clicado na foto e JÁ SALVA o detalhe.
   * Fluxo rápido: clica na foto, S, clica em outro ponto, S… Se o ponto ficou errado, um clique no mapa corrige.
   */
  async function sugerirBeta() {
    const f = visiveis[i];
    if (!f || alvo !== 'detalhe') {
      msg = 'A sugestão é só para o detalhe: desmarque "marcar a câmera".';
      return atualizarTextos();
    }
    if (!f.camera) {
      msg = 'Sem sugestão: esta foto ainda não tem a câmera marcada.';
      return atualizarTextos();
    }
    // Detalhe já salvo e aberto (sem estar corrigindo): o S não mexe nele; falta escolher o ponto do próximo na foto.
    if (!editando && (det(f)?.estado === 'ok' || !miraClicada)) {
      msg = 'Clique primeiro na foto, no ponto do próximo detalhe, e aí aperte S.';
      return atualizarTextos();
    }
    const miraAgora = mira;
    const slotAgora = slot;
    const chao = await chaoDe(f.mapa);
    if (!alive || visiveis[i] !== f || mira !== miraAgora || slot !== slotAgora) return;
    const marcas = oks(f)
      .filter((d) => d.slot !== slot)
      .map((d) => ({ fx: d.fx!, fy: d.fy!, x: d.x!, y: d.y! }));
    // Sem nenhum detalhe marcado, a direção da câmera teria de vir do callout, e esse chute erra demais: não sugere.
    const s = sugerirLugar({ camera: f.camera, callout: null, marcas, mira, chao });
    if (!s) {
      msg = 'Sem sugestão ainda: marque o primeiro detalhe desta foto à mão. A sugestão usa os detalhes já marcados para saber para onde a câmera olha.';
      return atualizarTextos();
    }
    clearTimeout(salvarDepois);
    salvarDepois = undefined;
    lugar = s.p;
    sugerido = false;
    mm?.setPalpite(lugar);
    void salvarDetalhe(f);
    msg = `Detalhe ${numero(f, slot)} salvo pela sugestão${chao ? '' : ' (sem o limite das paredes)'}. Se o ponto ficou errado, clique no lugar certo no mapa.`;
    atualizarTextos();
  }

  /** Publica tudo o que está marcado agora (depois de confirmar): passa a valer para os jogadores. */
  async function publicar() {
    const n = nPublicar();
    if (!n) return;
    if (!(await confirmarCaixa(`Publicar os detalhes de ${n} foto${n === 1 ? '' : 's'}? Eles passam a valer para os jogadores na hora, inclusive na diária e no semanal de hoje.`, { ok: 'Publicar' }))) return;
    // Um clique no mapa que ainda ia ser gravado entra na publicação.
    flush();
    await new Promise((r) => setTimeout(r, 400));
    const r = await publicarDetalhes();
    if (!alive || !view) return;
    if (!r.ok) {
      msg = `Não publicou: ${r.error}. Tente de novo.`;
      return atualizarTextos();
    }
    view.publicadoEm = r.data.publicadoEm;
    for (const f of view.fotos) f.publicados = oks(f).map((d) => ({ fx: d.fx!, fy: d.fy!, x: d.x!, y: d.y! }));
    msg = `Publicado: os detalhes de ${n} foto${n === 1 ? '' : 's'} já estão indo para os jogadores.`;
    mexidas.clear();
    filtrar(visiveis[i]?.id);
  }

  const erro = (e: string) => `Não salvou: ${e}. Tente de novo.`;
  async function salvarCamera(f: FotoDetalhes, p: Ponto) {
    const r = await setCamera(f.id, p);
    if (!alive) return;
    msg = r.ok ? '' : erro(r.error);
    if (visiveis[i] === f) atualizarTextos();
  }
  /** Grava o slot aberto com a mira e o lugar atuais. */
  async function salvarDetalhe(f: FotoDetalhes, s = slot, m = mira, l = lugar) {
    if (!l) return;
    mexidas.add(f.id);
    f.detalhes = [...f.detalhes.filter((d) => d.slot !== s), { slot: s, estado: 'ok' as const, fx: m.x, fy: m.y, x: l.x, y: l.y }].sort((a, b) => a.slot - b.slot);
    if (visiveis[i] === f) atualizarTextos();
    const r = await setDetalhe(f.id, s, { estado: 'ok', fx: m.x, fy: m.y, x: l.x, y: l.y });
    if (!alive) return;
    msg = r.ok ? '' : erro(r.error);
    if (visiveis[i] === f) atualizarTextos();
  }
  async function marcarEstado(f: FotoDetalhes, estado: 'sem' | 'descartada' | 'apagada', s = slot) {
    clearTimeout(salvarDepois);
    salvarDepois = undefined;
    mexidas.add(f.id);
    f.detalhes = f.detalhes.filter((d) => d.slot !== s);
    if (estado !== 'apagada') f.detalhes = [{ slot: s, estado, fx: null, fy: null, x: null, y: null }, ...f.detalhes];
    const r = await setDetalhe(f.id, s, { estado });
    if (!alive) return;
    msg = r.ok ? '' : erro(r.error);
    if (visiveis[i] === f) atualizarTextos();
  }

  /** Um salvamento pendente (ou a mira movida depois de salvo) é gravado antes de trocar de foto. */
  function flush() {
    const f = visiveis[i];
    const pendente = salvarDepois !== undefined;
    clearTimeout(salvarDepois);
    salvarDepois = undefined;
    if (!f) return;
    if (pendente && alvo === 'camera' && f.camera) void salvarCamera(f, f.camera);
    const d = det(f);
    const mudou = d?.estado === 'ok' && lugar && (d.fx !== mira.x || d.fy !== mira.y || d.x !== lugar.x || d.y !== lugar.y);
    if (alvo === 'detalhe' && lugar && !sugerido && (pendente || mudou)) void salvarDetalhe(f);
  }
  function ir(k: number) {
    msg = '';
    flush();
    i = Math.max(0, Math.min(visiveis.length - 1, k));
    abrir();
  }
  /** Enter / "Confirmar e próxima": aceita a sugestão (se ainda for só sugestão), salva e segue. */
  function confirmar(ficar = false) {
    const f = visiveis[i];
    if (!f) return;
    if (alvo === 'detalhe') {
      if (!lugar && !oks(f).length) {
        msg = 'Clique no mapa primeiro, onde fica o que a mira aponta.';
        atualizarTextos();
        return;
      }
      clearTimeout(salvarDepois);
      salvarDepois = undefined;
      if (lugar) {
        sugerido = false;
        void salvarDetalhe(f);
      }
    } else flush();
    msg = '';
    // "Ficar": salva e já deixa pronto para mais um detalhe na mesma foto.
    if (ficar) return novoDetalhe();
    i = Math.min(visiveis.length - 1, i + 1);
    abrir();
  }

  function wire() {
    const on = <E extends Element>(s: string, ev: string, fn: (el: E, e: Event) => void) => box.querySelector<E>(s)?.addEventListener(ev, (e) => fn(e.currentTarget as E, e));
    on<HTMLSelectElement>('[data-det-mapa]', 'change', (el) => {
      flush();
      filtroMapa = el.value;
      i = 0;
      filtrar();
    });
    on<HTMLSelectElement>('[data-det-tipo]', 'change', (el) => {
      flush();
      tipo = el.value as Tipo;
      i = 0;
      filtrar();
    });
    box.querySelectorAll<HTMLElement>('[data-det-sit]').forEach((b) =>
      b.addEventListener('click', () => {
        flush();
        situacao = b.dataset.detSit as typeof situacao;
        // Cada lista começa limpa: as fotos mexidas só ficam presas na lista em que foram mexidas.
        mexidas.clear();
        i = 0;
        filtrar();
      }),
    );
    on<HTMLElement>('[data-det-foto]', 'click', (el, e) => {
      const r = el.getBoundingClientRect();
      const ev = e as MouseEvent;
      const c = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 1e4) / 1e4;
      const p = { x: c((ev.clientX - r.left) / r.width), y: c((ev.clientY - r.top) / r.height) };
      const f = visiveis[i];
      // Com o detalhe aberto já salvo (e sem estar corrigindo), o clique começa OUTRO detalhe ali.
      if (f && alvo === 'detalhe' && det(f)?.estado === 'ok' && !editando) return novoDetalhe(p);
      mira = p;
      miraClicada = true;
      desenharFoto();
    });
    on<HTMLInputElement>('[data-det-camera]', 'change', (el) => {
      flush();
      alvo = el.checked ? 'camera' : 'detalhe';
      render();
    });
    on('[data-det-publicar]', 'click', () => void publicar());
    box.querySelectorAll<HTMLElement>('[data-det-rep-slot]').forEach((b) =>
      b.addEventListener('click', () => {
        flush();
        slot = Number(b.dataset.detRepSlot);
        editando = true;
        alvo = 'detalhe';
        abrir(true);
      }),
    );
    on('[data-det-resolver]', 'click', async () => {
      const f = visiveis[i];
      if (!f) return;
      const r = await resolverReportesLugar(f.id);
      if (!alive) return;
      if (!r.ok) {
        msg = `Não resolveu: ${r.error}. Tente de novo.`;
        return atualizarTextos();
      }
      f.reportes = [];
      msg = 'Reportes desta foto resolvidos.';
      filtrar(f.id);
    });
    on('[data-det-ok]', 'click', () => confirmar(false));
    on('[data-det-ficar]', 'click', () => confirmar(true));
    on('[data-det-sugerir]', 'click', () => void sugerirBeta());
    on('[data-det-ant]', 'click', () => ir(i - 1));
    on('[data-det-pular]', 'click', () => ir(i + 1));
    on('[data-det-sem]', 'click', () => {
      const f = visiveis[i];
      // Vale para a foto inteira: os detalhes que ela tinha são apagados.
      for (const d of oks(f)) if (d.slot !== 0) void marcarEstado(f, 'apagada', d.slot);
      void marcarEstado(f, f.nova ? 'descartada' : 'sem', 0);
      ir(i + 1);
    });
    on('[data-det-apagar]', 'click', apagar);
    // Foto do jogo: sai do jogo a partir de amanhã. Os outros detalhes ficam guardados (o descarte ocupa o slot 0).
    on('[data-det-descartar]', 'click', () => {
      void marcarEstado(visiveis[i], 'descartada', 0);
      ir(i + 1);
    });
    on('[data-det-voltar]', 'click', () => {
      void marcarEstado(visiveis[i], 'apagada', 0);
      render();
    });
  }
  function apagar() {
    const f = visiveis[i];
    if (!f || !det(f)) return;
    void marcarEstado(f, 'apagada');
    slot = slotNovo(f);
    editando = false;
    abrir(true);
  }

  const onKey = (e: KeyboardEvent) => {
    if (!view || e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) return;
    if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
    const k = e.key.toLowerCase();
    // W / S / A / D valem em qualquer lugar da página, mesmo com o minimapa selecionado (depois de clicar nele).
    if (k === 'w' || k === 's' || k === 'a' || k === 'd') {
      if (k === 'w') confirmar(true);
      else if (k === 's') void sugerirBeta();
      else ir(i + (k === 'a' ? -1 : 1));
      e.preventDefault();
      return;
    }
    // Dentro do minimapa, setas/Enter/+/− são dele (mover o ponto, confirmar, zoom).
    if ((e.target as HTMLElement).closest?.('[data-minimapa]')) return;
    if (e.key === 'Enter') confirmar(e.shiftKey);
    else if (e.key === 'ArrowRight') ir(i + 1);
    else if (e.key === 'ArrowLeft') ir(i - 1);
    else if (e.key === 'Delete' || e.key === 'Backspace') apagar();
    else if (e.key === 'n' || e.key === 'N') novoDetalhe();
    else return;
    e.preventDefault();
  };
  document.addEventListener('keydown', onKey);

  void getDetalhes().then((r) => {
    if (!alive) return;
    if (!r.ok) {
      box.innerHTML = `<p class="muted">${r.status === 403 || r.status === 401 ? 'Só o dono do site marca os detalhes.' : `Não carregou: ${esc(r.error)}`}</p>`;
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
