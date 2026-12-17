/**
 * O desenho e o editor do avatar em pixel art (src/game/avatar-pixel.ts): as camadas PNG empilhadas num quadro
 * com o fundo em degradê. Em miniatura (fotos do ranking, chat, topo) aparece só o rosto; com `corpo`, o boneco inteiro.
 */
import { FUNDOS_AVATAR } from '../game/avatar';
import { CONJUNTOS_PIXEL, ESPECIAIS_PIXEL, VESTE_ESPECIAL, combinaComEspecial, PECAS_PIXEL, POSES_PIXEL, indicePose, poseServe, exclusivoDoConjunto, camadasPixel, codigoPixel, pixelAleatorio, vestirConjunto, type BonecoPixel, type ItemPixel, type PecaPixel } from '../game/avatar-pixel';
import { NIVEL_DO_PREMIO, premiosFaltando, soComOQueTenho } from '../game/passe';
import { esc } from './html';

const base = () => `${import.meta.env.BASE_URL}pixel/avatar/`;

/** O avatar como HTML (um <span>; `cls` vai nele). */
export function pixelHtml(b: BonecoPixel, cls: string, o: { corpo?: boolean; semFundo?: boolean; attrs?: string } = {}): string {
  const [c1, c2] = FUNDOS_AVATAR[b.fundo] ?? FUNDOS_AVATAR[0];
  const fundo = o.semFundo ? '' : ` style="background:linear-gradient(135deg,${c1},${c2})"`;
  const imgs = camadasPixel(b)
    .map((a) => `<img src="${base()}${a}.png" alt="" width="96" height="96" decoding="async" draggable="false" />`)
    .join('');
  return `<span class="${cls} av-px${o.corpo ? ' av-px-corpo' : ''}${b.especial ? ' av-px-esp' : ''}" aria-hidden="true"${fundo}${o.attrs ? ` ${o.attrs}` : ''}><span class="av-px-q">${imgs}</span></span>`;
}

/**
 * O avatar inteiro girando pelos 8 ângulos (tiras de 8 quadros em public/pixel/avatar/giro/, a mesma ordem do
 * mascote do hub). Sem fundo: fica solto na página. `cls` vai no <span>.
 */
export function pixelGiroHtml(b: BonecoPixel, cls: string, rotulo = ''): string {
  // Com uma pose (POSES_PIXEL), a animação dela, de frente, no lugar do giro.
  const escolhida = b.pose ? POSES_PIXEL[b.pose] : null;
  const pose = escolhida && poseServe(escolhida, b) ? escolhida : null;
  const pasta = pose ? `pose-${pose.id}` : 'giro';
  const n = pose?.quadros ?? 8;
  const imgs = camadasPixel(b)
    .map((a) => `<img src="${base()}${pasta}/${a}.png" alt="" width="${96 * n}" height="96" decoding="async" draggable="false" />`)
    .join('');
  const aria = rotulo ? `role="img" aria-label="${esc(rotulo)}"` : 'aria-hidden="true"';
  return `<span class="${cls} av-px-giro${pose ? ` av-px-pose av-px-pose-${pose.id}` : ''}" ${aria}><span class="av-px-giro-q">${imgs}</span></span>`;
}

/**
 * O boneco inteiro numa partida (1x1, Duo): parado de três-quartos, virado para o meio do placar (`olha`), ou,
 * com `comemora` (o id de uma pose), fazendo ela de frente: quem venceu a rodada ou a partida. Sem fundo; `cls` vai no <span>.
 */
export function pixelLutadorHtml(b: BonecoPixel, cls: string, olha: 'dir' | 'esq', comemora: string | null = null): string {
  if (comemora) return pixelGiroHtml({ ...b, pose: indicePose(comemora) }, `${cls} av-px-comemora`);
  // A tira do giro (sul, sudoeste, ..., sudeste): o quadro 7 olha para a direita; o 1, para a esquerda.
  const quadro = olha === 'dir' ? 7 : 1;
  const imgs = camadasPixel({ ...b, pose: undefined })
    .map((a) => `<img src="${base()}giro/${a}.png" alt="" width="768" height="96" decoding="async" draggable="false" style="transform:translateX(-${quadro * 12.5}%)" />`)
    .join('');
  return `<span class="${cls} av-px-giro av-px-parado" aria-hidden="true"><span class="av-px-giro-q">${imgs}</span></span>`;
}

const TITULOS: Record<PecaPixel | 'fundo' | 'personagens' | 'pose', string> = {
  pose: '🕺 Pose',
  fundo: 'Fundo',
  cabelo: 'Cabelo',
  cabeca: 'Cabeça',
  roupa: 'Roupa',
  calca: 'Calça e saia',
  tenis: 'Calçado',
  costas: 'Costas',
  pele: 'Pele',
  personagens: 'Personagens',
};
type Aba = PecaPixel | 'fundo' | 'personagens' | 'pose';
const ABAS: Aba[] = ['personagens', 'pose', 'pele', 'cabelo', 'cabeca', 'roupa', 'calca', 'tenis', 'costas', 'fundo'];

/** Monta o editor em `box`; `codigo()` dá o código do boneco escolhido. */
/**
 * `tenho`: as skins da conta; os personagens exclusivos só aparecem para quem tem a skin deles (ou trancados, se são prêmio do passe).
 * `passe`: as peças do passe que a conta tem ("px:…"); as outras do passe aparecem com cadeado e o nível
 * em que saem. null = não deu para saber (nada fica trancado aqui; o servidor confere ao salvar).
 */
export function montarEditorPixel(box: HTMLElement, inicial: BonecoPixel, tenho: readonly string[] = [], passe: readonly string[] | null = null): { codigo: () => string } {
  const meus = new Set(passe ?? []);
  /** O nível do passe em que o prêmio sai, se a conta ainda não tem; 0 = livre. */
  const trava = (id: string) => (passe && !meus.has(id) ? (NIVEL_DO_PREMIO.get(id) ?? 0) : 0);
  const cadeado = '<i class="av-ed-cadeado" aria-hidden="true">🔒</i>';
  /** O recado da peça trancada que a pessoa tocou. */
  let recado = '';
  // O exclusivo que também é prêmio do passe aparece para todo mundo, trancado até o nível dele.
  const conjuntos = CONJUNTOS_PIXEL.filter((c) => {
    const ex = exclusivoDoConjunto(c);
    return !ex || tenho.includes(ex) || NIVEL_DO_PREMIO.has(`px:especial:${ESPECIAIS_PIXEL[c.especial ?? 0]?.id}`);
  });
  let b: BonecoPixel = { ...inicial };
  let aba: Aba = 'personagens';
  const opcoes = (): string => {
    if (aba === 'personagens')
      return conjuntos.map((c) => {
        const vestido = vestirConjunto(b, c);
        const on = codigoPixel(vestido) === codigoPixel(b);
        // Personagem com peça do passe que a conta ainda não tem: trancado, com o que falta.
        const falta = passe ? premiosFaltando(vestido, meus) : [];
        if (falta.length) {
          const ultimo = Math.max(...falta.map((id) => NIVEL_DO_PREMIO.get(id) ?? 0));
          const txt = falta.length === 1 && falta[0].startsWith('px:especial:') ? `${c.nome}: sai no nível ${ultimo} do passe` : `${c.nome}: ${falta.length === 1 ? 'falta 1 peça' : `faltam ${falta.length} peças`} do passe (completo no nível ${ultimo})`;
          return `<button type="button" class="av-ed-op av-ed-boneco av-px-op av-px-conj av-ed-trancada" data-px-trava="${esc(txt)}" aria-label="${esc(txt)}" title="${esc(txt)}">${pixelHtml(vestido, 'av-px-mini', { corpo: true, semFundo: true })}${cadeado}<span class="av-px-conj-nome">${esc(c.nome)}</span></button>`;
        }
        return `<button type="button" class="av-ed-op av-ed-boneco av-px-op av-px-conj${on ? ' on' : ''}" data-px-conj="${c.id}" aria-pressed="${on}" aria-label="${esc(c.nome)}" title="${esc(c.nome)}">${pixelHtml(vestido, 'av-px-mini', { corpo: true, semFundo: true })}<span class="av-px-conj-nome">${esc(c.nome)}</span></button>`;
      }).join('');
    if (aba === 'pose')
      return POSES_PIXEL.map((p, i) => {
        // As poses de um corpo especial (a "E daança" do Soca Fofo) só aparecem com ele.
        if (!poseServe(p, b)) return '';
        const on = (b.pose ?? 0) === i;
        const nv = p.soEspecial ? 0 : trava(`px:pose:${p.id}`);
        if (nv) {
          const txt = `${p.nome}: sai no nível ${nv} do passe`;
          return `<button type="button" class="av-ed-op av-ed-boneco av-px-op av-px-conj av-ed-trancada" data-px-trava="${esc(txt)}" aria-label="${esc(txt)}" title="${esc(txt)}">${pixelGiroHtml({ ...b, pose: i }, 'av-px-mini')}${cadeado}<span class="av-px-conj-nome">${esc(p.nome)}</span></button>`;
        }
        return `<button type="button" class="av-ed-op av-ed-boneco av-px-op av-px-conj${on ? ' on' : ''}" data-px-peca="pose" data-i="${i}" aria-pressed="${on}" aria-label="${esc(p.nome)}" title="${esc(p.nome)}">${pixelGiroHtml({ ...b, pose: i }, 'av-px-mini')}<span class="av-px-conj-nome">${esc(p.nome)}</span></button>`;
      }).join('');
    if (aba === 'fundo')
      return FUNDOS_AVATAR.map(
        ([c1, c2], i) =>
          `<button type="button" class="av-ed-op av-ed-cor${b.fundo === i ? ' on' : ''}" data-px-peca="fundo" data-i="${i}" aria-pressed="${b.fundo === i}" aria-label="Fundo ${i + 1}" style="background:linear-gradient(135deg,${c1},${c2})"></button>`,
      ).join('');
    const k = aba;
    const bit = VESTE_ESPECIAL[k];
    if (b.especial && k !== 'pele') {
      // Corpo especial: veste o que combina (cabelo, cabeça, costas); o resto fica borrado.
      const nomeEsp = ESPECIAIS_PIXEL[b.especial]?.nome ?? 'personagem';
      const veste = b.veste ?? 0;
      return (PECAS_PIXEL[k] as readonly ItemPixel[])
        .map((it, i) => {
          const ok = combinaComEspecial(k, it.arq);
          const on = ok && (bit && veste & bit ? b[k] === i : !it.arq && !!bit);
          const prova = { ...b, [k]: i, veste: bit ? (it.arq ? veste | bit : veste & ~bit) : veste };
          const nv = ok && it.arq ? trava(`px:${k}:${it.arq}`) : 0;
          const titulo = nv ? `${it.nome}: sai no nível ${nv} do passe` : ok ? it.nome : `${it.nome}: não combina com o ${nomeEsp}`;
          return `<button type="button" class="av-ed-op av-ed-boneco av-px-op${on ? ' on' : ''}${ok ? '' : ' av-ed-nao'}${nv ? ' av-ed-trancada' : ''}" ${nv ? `data-px-trava="${esc(titulo)}"` : `data-px-peca="${k}" data-i="${i}" aria-pressed="${on}"`}${ok ? '' : ' disabled'} aria-label="${esc(titulo)}" title="${esc(titulo)}">${nv ? cadeado : ''}${pixelHtml(
            // O que não combina aparece no corpo normal, borrado (dá para ver qual peça é).
            ok ? prova : { ...b, [k]: i, especial: 0, veste: 0 },
            'av-px-mini',
            { corpo: ok || k === 'calca' || k === 'tenis' || k === 'roupa' || k === 'costas', semFundo: true },
          )}${it.arq ? '' : '<i class="av-ed-sem" aria-hidden="true">∅</i>'}</button>`;
        })
        .join('');
    }
    return (PECAS_PIXEL[k] as readonly ItemPixel[])
      .map((it, i) => {
        const on = b[k] === i && (k === 'pele' || !b.especial);
        const nv = it.arq && k !== 'pele' ? trava(`px:${k}:${it.arq}`) : 0;
        const titulo = nv ? `${it.nome}: sai no nível ${nv} do passe` : it.nome;
        return `<button type="button" class="av-ed-op av-ed-boneco av-px-op${on ? ' on' : ''}${nv ? ' av-ed-trancada' : ''}" ${nv ? `data-px-trava="${esc(titulo)}"` : `data-px-peca="${k}" data-i="${i}" aria-pressed="${on}"`} aria-label="${esc(titulo)}" title="${esc(titulo)}">${nv ? cadeado : ''}${pixelHtml(
          { ...b, [k]: i, especial: k === 'pele' ? b.especial : 0 },
          'av-px-mini',
          { corpo: k === 'calca' || k === 'tenis' || k === 'roupa' || k === 'costas', semFundo: true },
        )}${it.arq ? '' : '<i class="av-ed-sem" aria-hidden="true">∅</i>'}</button>`;
      })
      .join('');
  };
  // A prévia grande: arrastar (mouse ou dedo) gira o boneco pelos 8 ângulos, para ver as costas.
  let angulo = 0;
  // Até arrastar, a prévia mostra a pose escolhida mexendo (o "Girando" gira sozinho); arrastou, fica no ângulo.
  let aMao = false;
  const especialSemPecas = () => !!b.especial && aba !== 'personagens' && aba !== 'pose' && aba !== 'pele' && aba !== 'fundo';
  const avisoEspecial = () => {
    const nome = ESPECIAIS_PIXEL[b.especial ?? 0]?.nome ?? 'personagem';
    return VESTE_ESPECIAL[aba as PecaPixel]
      ? `O ${nome} tem o corpo diferente: as peças que não combinam com ele ficam borradas.`
      : `O ${nome} tem o corpo diferente: essas peças não servem nele. Dá para vestir cabelo, cabeça e costas.`;
  };
  const previaHtml = () => {
    const [c1, c2] = FUNDOS_AVATAR[b.fundo] ?? FUNDOS_AVATAR[0];
    const boneco = !aMao ? pixelGiroHtml(b, 'av-ed-girar-b') : pixelGiroHtml({ ...b, pose: 0 }, 'av-ed-girar-b av-px-parado');
    return `<div class="av-ed-girar" data-px-girar role="img" aria-label="Prévia do avatar: arraste para girar" title="Arraste para girar" style="background:linear-gradient(135deg,${c1},${c2})">${boneco}<span class="av-ed-girar-dica" aria-hidden="true">⟲ arraste para girar</span></div>`;
  };
  const mostrarAngulo = (el: HTMLElement) => {
    el.querySelectorAll<HTMLImageElement>('.av-px-giro-q img').forEach((img) => (img.style.transform = `translateX(${-12.5 * angulo}%)`));
  };
  const ligarGiro = () => {
    const el = box.querySelector<HTMLElement>('[data-px-girar]');
    if (!el) return;
    if (aMao) mostrarAngulo(el);
    let x0: number | null = null;
    let a0 = 0;
    el.addEventListener('pointerdown', (e) => {
      x0 = e.clientX;
      a0 = angulo;
      el.setPointerCapture(e.pointerId);
      el.classList.add('girando');
    });
    el.addEventListener('pointermove', (e) => {
      if (x0 === null) return;
      // Cada 28px arrastados, um ângulo (arrastar para a direita gira para a direita).
      const novo = (((a0 - Math.round((e.clientX - x0) / 28)) % 8) + 8) % 8;
      if (novo === angulo && el.querySelector('.av-px-parado')) return;
      const eraPose = !aMao;
      aMao = true;
      angulo = novo;
      if (eraPose) el.querySelector('.av-ed-girar-b')!.outerHTML = pixelGiroHtml({ ...b, pose: 0 }, 'av-ed-girar-b av-px-parado');
      mostrarAngulo(el);
    });
    const soltar = () => {
      x0 = null;
      el.classList.remove('girando');
    };
    el.addEventListener('pointerup', soltar);
    el.addEventListener('pointercancel', soltar);
    // Teclado: setas giram também.
    el.tabIndex = 0;
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      angulo = (angulo + (e.key === 'ArrowLeft' ? 1 : 7)) % 8;
      aMao = true;
      el.querySelector('.av-ed-girar-b')!.outerHTML = pixelGiroHtml({ ...b, pose: 0 }, 'av-ed-girar-b av-px-parado');
      mostrarAngulo(el);
    });
  };
  const desenhar = () => {
    // Mudou algo no boneco: volta a mostrar a pose mexendo, de frente.
    aMao = false;
    angulo = 0;
    box.innerHTML = `<div class="av-ed">
      <div class="av-ed-previa">${previaHtml()}
        <button type="button" class="btn small" data-px-sortear>🎲 Aleatório</button></div>
      <div class="av-ed-lado">
        <div class="av-ed-cats" role="tablist">${ABAS.map(
          (x) => `<button type="button" role="tab" class="av-ed-cat${x === aba ? ' on' : ''}" aria-selected="${x === aba}" data-px-aba="${x}">${TITULOS[x]}</button>`,
        ).join('')}</div>
        <p class="conta-avatar-rot">${TITULOS[aba]}</p>
        ${especialSemPecas() ? `<p class="av-ed-aviso">${esc(avisoEspecial())}</p>` : ''}
        ${recado ? `<p class="av-ed-aviso av-ed-recado" role="status">🔒 ${esc(recado)}. As missões ficam no <b>Passe de Batalha</b>, na tela inicial.</p>` : ''}
        <div class="av-ed-grade" role="group" aria-label="${TITULOS[aba]}">${opcoes()}</div>
        <p class="fine">${passe ? 'As peças com 🔒 saem no passe: complete missões para liberar. ' : ''}Peças novas chegam com o tempo. Arte em pixel gerada no PixelLab.</p>
      </div>
    </div>`;
    ligarGiro();
    box.querySelector('[data-px-sortear]')!.addEventListener('click', () => {
      // O sorteio só veste o que a conta tem.
      const novo = { ...pixelAleatorio(), fundo: b.fundo, borda: b.borda, pose: b.pose };
      b = passe ? soComOQueTenho(novo, passe) : novo;
      recado = '';
      desenhar();
    });
    box.querySelectorAll<HTMLButtonElement>('[data-px-aba]').forEach((x) =>
      x.addEventListener('click', () => {
        aba = x.dataset.pxAba as Aba;
        recado = '';
        desenhar();
      }),
    );
    box.querySelectorAll<HTMLButtonElement>('[data-px-trava]').forEach((x, n) =>
      x.addEventListener('click', () => {
        recado = x.dataset.pxTrava ?? '';
        desenhar();
        box.querySelectorAll<HTMLElement>('[data-px-trava]')[n]?.focus({ preventScroll: true });
      }),
    );
    box.querySelectorAll<HTMLButtonElement>('[data-px-conj]').forEach((x) =>
      x.addEventListener('click', () => {
        recado = '';
        const c = conjuntos.find((y) => y.id === x.dataset.pxConj);
        if (c) b = vestirConjunto(b, c);
        desenhar();
        box.querySelector<HTMLElement>(`[data-px-conj="${x.dataset.pxConj}"]`)?.focus({ preventScroll: true });
      }),
    );
    box.querySelectorAll<HTMLButtonElement>('[data-px-peca]').forEach((x) =>
      x.addEventListener('click', () => {
        const k = x.dataset.pxPeca as Aba;
        const i = Number(x.dataset.i);
        recado = '';
        b = { ...b, [k]: i };
        const bit = k !== 'pele' && k !== 'fundo' && k !== 'pose' ? VESTE_ESPECIAL[k as PecaPixel] : undefined;
        if (b.especial && bit) {
          // O corpo especial veste a peça (ou tira, no "nenhum"); ele continua.
          const veste = (PECAS_PIXEL[k as PecaPixel][i] as ItemPixel).arq ? (b.veste ?? 0) | bit : (b.veste ?? 0) & ~bit;
          if (veste) b.veste = veste;
          else delete b.veste;
        }
        desenhar();
        box.querySelector<HTMLElement>(`[data-px-peca="${k}"][data-i="${x.dataset.i}"]`)?.focus({ preventScroll: true });
      }),
    );
  };
  desenhar();
  return { codigo: () => codigoPixel(b) };
}

/** O editor num modal: o código escolhido em "Usar este avatar", ou null se a pessoa cancelar. */
export function abrirEditorPixel(inicial: BonecoPixel, tenho: readonly string[] = [], passe: readonly string[] | null = null): Promise<string | null> {
  const dlg = document.createElement('dialog');
  dlg.className = 'confirmar-modal av-modal';
  dlg.setAttribute('aria-labelledby', 'px-modal-tit');
  dlg.innerHTML = `<div class="av-modal-topo"><h2 id="px-modal-tit">👾 Avatar pixel</h2>
      <button type="button" class="creditos-fechar" data-px-fechar aria-label="Fechar">×</button></div>
    <div data-px-monta></div>
    <div class="confirmar-acoes"><button type="button" class="btn ghost" data-px-cancelar>Cancelar</button>
      <button type="button" class="btn primary" data-px-usar>Usar este avatar</button></div>`;
  document.body.append(dlg);
  const editor = montarEditorPixel(dlg.querySelector<HTMLElement>('[data-px-monta]')!, inicial, tenho, passe);
  return new Promise((resolve) => {
    let resposta: string | null = null;
    const fechar = (v: string | null) => {
      resposta = v;
      dlg.close();
    };
    dlg.querySelector('[data-px-cancelar]')!.addEventListener('click', () => fechar(null));
    dlg.querySelector('[data-px-fechar]')!.addEventListener('click', () => fechar(null));
    dlg.querySelector('[data-px-usar]')!.addEventListener('click', () => fechar(editor.codigo()));
    dlg.addEventListener('click', (e) => {
      if (e.target !== dlg) return;
      const r = dlg.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) fechar(null);
    });
    dlg.addEventListener('close', () => {
      dlg.remove();
      resolve(resposta);
    });
    if (typeof dlg.showModal === 'function') dlg.showModal();
    else dlg.setAttribute('open', '');
  });
}

