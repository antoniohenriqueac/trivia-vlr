/**
 * Sons do jogo, sintetizados na hora (Web Audio): nenhum arquivo de áudio é baixado.
 * Efeitos curtos (`tocar`) e uma música de tensão em laço (`musica`) para as rodadas valendo.
 * O jogador pode desligar tudo (`alternarSom`); a escolha fica guardada no navegador.
 */

const CHAVE = 'triviavlr:som';

export type Efeito = 'conta' | 'go' | 'palpite' | 'pressa' | 'golpe' | 'vitoria' | 'derrota' | 'mensagem' | 'convite';

let ctx: AudioContext | null = null;
let saida: GainNode | null = null;

/** 'tudo': efeitos e música; 'efeitos': só os efeitos (contagem, GO!, golpe…), sem a música da rodada; 'mudo': nada. */
export type ModoSom = 'tudo' | 'efeitos' | 'mudo';
export const ROTULO_SOM: Record<ModoSom, string> = { tudo: '🔊 som e música', efeitos: '🔉 só efeitos', mudo: '🔇 mudo' };
let naMemoria: ModoSom | null = null;

export function modoSom(): ModoSom {
  if (naMemoria) return naMemoria;
  try {
    const v = localStorage.getItem(CHAVE);
    return v === '0' ? 'mudo' : v === 'fx' ? 'efeitos' : 'tudo';
  } catch {
    return 'tudo';
  }
}
export const somLigado = () => modoSom() !== 'mudo';

/** Passa para o próximo modo: tudo → só efeitos → mudo → tudo. */
export function alternarSom(): ModoSom {
  return definirSom(modoSom() === 'tudo' ? 'efeitos' : modoSom() === 'efeitos' ? 'mudo' : 'tudo');
}

/** Escolhe o modo de som (fica guardado no navegador). */
export function definirSom(m: ModoSom): ModoSom {
  try {
    localStorage.setItem(CHAVE, m === 'mudo' ? '0' : m === 'efeitos' ? 'fx' : '1');
  } catch {
    naMemoria = m; // sem armazenamento: vale só nesta página
  }
  if (m !== 'tudo') pararMusica();
  return m;
}

/** O contexto de áudio (criado no primeiro uso); null onde não existe ou com o som desligado. */
function audio(): AudioContext | null {
  if (!somLigado() || typeof window === 'undefined') return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!ctx) {
    ctx = new Ctor();
    saida = ctx.createGain();
    saida.gain.value = 0.55;
    saida.connect(ctx.destination);
    // O navegador só libera o som depois de um gesto: retoma no próximo clique ou tecla.
    const retomar = () => void ctx?.resume();
    window.addEventListener('pointerdown', retomar);
    window.addEventListener('keydown', retomar);
  }
  if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
  return ctx;
}

/** Uma nota: oscilador com ataque rápido e queda exponencial. */
function nota(c: AudioContext, dest: AudioNode, o: { f: number; ate?: number; t: number; dur: number; vol: number; tipo?: OscillatorType }) {
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = o.tipo ?? 'sine';
  osc.frequency.setValueAtTime(o.f, o.t);
  if (o.ate) osc.frequency.exponentialRampToValueAtTime(o.ate, o.t + o.dur);
  g.gain.setValueAtTime(0.0001, o.t);
  g.gain.exponentialRampToValueAtTime(o.vol, o.t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, o.t + o.dur);
  osc.connect(g).connect(dest);
  osc.start(o.t);
  osc.stop(o.t + o.dur + 0.03);
}

/** Um sopro de ruído filtrado (o estalo do golpe, o tique do relógio). */
function ruido(c: AudioContext, dest: AudioNode, o: { t: number; dur: number; vol: number; f: number; tipo?: BiquadFilterType }) {
  const n = Math.max(1, Math.floor(c.sampleRate * o.dur));
  const buf = c.createBuffer(1, n, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const src = c.createBufferSource();
  src.buffer = buf;
  const filtro = c.createBiquadFilter();
  filtro.type = o.tipo ?? 'lowpass';
  filtro.frequency.value = o.f;
  const g = c.createGain();
  g.gain.value = o.vol;
  src.connect(filtro).connect(g).connect(dest);
  src.start(o.t);
}

/** Os avisos da barra de amigos que o jogador pode calar um a um (o resto segue o modo geral). */
export type SomDeAviso = 'mensagem' | 'convite';
const CHAVE_AVISOS = 'triviavlr:som-avisos';
let avisosNaMemoria: Partial<Record<SomDeAviso, boolean>> | null = null;

function avisosCalados(): Partial<Record<SomDeAviso, boolean>> {
  if (avisosNaMemoria) return avisosNaMemoria;
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE_AVISOS) ?? '{}') as unknown;
    return v && typeof v === 'object' ? (v as Partial<Record<SomDeAviso, boolean>>) : {};
  } catch {
    return {};
  }
}
/** Esse aviso toca som? (ligado, a não ser que o jogador tenha calado). */
export const somDoAviso = (e: SomDeAviso) => avisosCalados()[e] !== true;
export function ligarSomDoAviso(e: SomDeAviso, ligar: boolean) {
  const v = { ...avisosCalados(), [e]: !ligar };
  try {
    localStorage.setItem(CHAVE_AVISOS, JSON.stringify(v));
  } catch {
    avisosNaMemoria = v; // sem armazenamento: vale só nesta página
  }
}

export function tocar(e: Efeito) {
  if ((e === 'mensagem' || e === 'convite') && !somDoAviso(e)) return;
  const c = audio();
  if (!c || !saida) return;
  const t = c.currentTime + 0.01;
  const d = saida;
  if (e === 'conta') nota(c, d, { f: 660, t, dur: 0.16, vol: 0.3, tipo: 'triangle' });
  else if (e === 'go') {
    nota(c, d, { f: 660, ate: 1320, t, dur: 0.12, vol: 0.3, tipo: 'triangle' });
    nota(c, d, { f: 1320, t: t + 0.1, dur: 0.45, vol: 0.32, tipo: 'triangle' });
    nota(c, d, { f: 1980, t: t + 0.1, dur: 0.35, vol: 0.12 });
  } else if (e === 'palpite') {
    nota(c, d, { f: 520, t, dur: 0.09, vol: 0.25, tipo: 'triangle' });
    nota(c, d, { f: 780, t: t + 0.07, dur: 0.16, vol: 0.25, tipo: 'triangle' });
  } else if (e === 'pressa') {
    for (let i = 0; i < 3; i++) nota(c, d, { f: 880, t: t + i * 0.13, dur: 0.09, vol: 0.26, tipo: 'square' });
  } else if (e === 'golpe') {
    nota(c, d, { f: 170, ate: 42, t, dur: 0.42, vol: 0.9 });
    ruido(c, d, { t, dur: 0.22, vol: 0.5, f: 1400 });
  } else if (e === 'mensagem') {
    // Mensagem nova no chat privado: um "plim" curto e baixo, de duas notas.
    nota(c, d, { f: 988, t, dur: 0.12, vol: 0.16 });
    nota(c, d, { f: 1319, t: t + 0.09, dur: 0.3, vol: 0.16 });
  } else if (e === 'convite') {
    // Convite de partida de um amigo: três notas subindo, repetidas uma vez (chama mais atenção que a mensagem).
    for (const r of [0, 0.5]) [659, 880, 1175].forEach((f, i) => nota(c, d, { f, t: t + r + i * 0.1, dur: i === 2 ? 0.32 : 0.14, vol: 0.2, tipo: 'triangle' }));
  } else if (e === 'vitoria') {
    [523, 659, 784, 1047].forEach((f, i) => nota(c, d, { f, t: t + i * 0.13, dur: i === 3 ? 0.7 : 0.22, vol: 0.28, tipo: 'triangle' }));
  } else {
    [392, 330, 262, 196].forEach((f, i) => nota(c, d, { f, t: t + i * 0.17, dur: i === 3 ? 0.8 : 0.26, vol: 0.26, tipo: 'triangle' }));
  }
}

// ------------------------------------------------------------------ música de tensão

/** Linha do baixo (Hz), uma nota por colcheia: ré menor, sempre voltando ao ré. */
const BAIXO = [73.42, 73.42, 87.31, 73.42, 55, 73.42, 65.41, 73.42, 73.42, 73.42, 87.31, 73.42, 98, 87.31, 65.41, 69.3];
/** O que entra por cima quando o relógio aperta. */
const AGUDO = [587.33, 698.46, 587.33, 880, 587.33, 698.46, 554.37, 698.46];

let faixa: GainNode | null = null;
let fundo: OscillatorNode[] = [];
let relogio = 0;
let proxima = 0;
let passo = 0;
let urgente = false;

function agendar() {
  const c = ctx;
  if (!c || !faixa) return;
  const colcheia = 60 / (urgente ? 138 : 100) / 2;
  if (proxima < c.currentTime) proxima = c.currentTime + 0.05;
  while (proxima < c.currentTime + 0.25) {
    const i = passo % BAIXO.length;
    nota(c, faixa, { f: BAIXO[i], t: proxima, dur: colcheia * 0.9, vol: i % 4 === 0 ? 0.5 : 0.32, tipo: 'triangle' });
    // O tique do relógio a cada tempo; mais forte no primeiro.
    if (i % 2 === 0) ruido(c, faixa, { t: proxima, dur: 0.03, vol: i % 8 === 0 ? 0.16 : 0.09, f: 5000, tipo: 'highpass' });
    if (urgente) nota(c, faixa, { f: AGUDO[passo % AGUDO.length], t: proxima, dur: colcheia * 0.7, vol: 0.07, tipo: 'square' });
    proxima += colcheia;
    passo++;
  }
}

/**
 * Liga ou desliga a música de tensão; `pressa` acelera e põe uma linha aguda por cima
 * (relógio apertado). Pode ser chamada a cada quadro: só age quando algo muda.
 */
export function musica(ligar: boolean, pressa = false) {
  if (!ligar || modoSom() !== 'tudo') return pararMusica();
  urgente = pressa;
  if (faixa) return;
  const c = audio();
  if (!c || !saida) return;
  faixa = c.createGain();
  faixa.gain.setValueAtTime(0.0001, c.currentTime);
  // Bem baixa: fica no fundo, atrás dos efeitos.
  faixa.gain.exponentialRampToValueAtTime(0.15, c.currentTime + 1.2);
  faixa.connect(saida);
  // Fundo: duas ondas levemente desafinadas, bem abafadas.
  const filtro = c.createBiquadFilter();
  filtro.type = 'lowpass';
  filtro.frequency.value = 420;
  const g = c.createGain();
  g.gain.value = 0.07;
  filtro.connect(g).connect(faixa);
  fundo = [146.83, 147.6, 220.4].map((f) => {
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = f;
    o.connect(filtro);
    o.start();
    return o;
  });
  passo = 0;
  proxima = 0;
  agendar();
  relogio = window.setInterval(agendar, 80);
}

export function pararMusica() {
  if (!faixa || !ctx) return;
  window.clearInterval(relogio);
  const f = faixa;
  const os = fundo;
  faixa = null;
  fundo = [];
  const t = ctx.currentTime;
  f.gain.cancelScheduledValues(t);
  f.gain.setValueAtTime(Math.max(0.0001, f.gain.value), t);
  f.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
  window.setTimeout(() => {
    os.forEach((o) => o.stop());
    f.disconnect();
  }, 650);
}
