/**
 * O desenho das skins do avatar, em SVG, no mesmo quadro do boneco (280×280). As animações são classes
 * (`avx-*`) do CSS do site: assim respeitam "reduzir movimento" e não rodam fora da página.
 */
import { SKINS, type Skin } from '../game/skins';

const estrelas = (n: number, cor: string, semente: number) => {
  let t = semente;
  const r = () => ((t = (t * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  let s = '';
  for (let i = 0; i < n; i++) s += `<circle cx="${Math.round(r() * 280)}" cy="${Math.round(r() * 280)}" r="${(0.8 + r() * 2.2).toFixed(1)}" fill="${cor}" opacity="${(0.4 + r() * 0.6).toFixed(2)}"/>`;
  return s;
};

const FUNDO: Record<string, () => string> = {
  neon: () => {
    let linhas = '';
    for (let i = 0; i <= 8; i++) linhas += `<path d="M${140 + (i - 4) * 14} 150 L${140 + (i - 4) * 70} 280" stroke="#ff4dd8" stroke-width="2" opacity=".8"/>`;
    for (let i = 0; i < 6; i++) linhas += `<path d="M0 ${150 + i * i * 4 + i * 6} H280" stroke="#29e0ff" stroke-width="2" opacity=".7"/>`;
    return `<defs><linearGradient id="fx-neon" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1a0b3d"/><stop offset=".55" stop-color="#5b1a8a"/><stop offset="1" stop-color="#0b0620"/></linearGradient></defs>
      <rect width="280" height="280" fill="url(#fx-neon)"/><circle cx="140" cy="120" r="62" fill="#ff8a3d"/><circle cx="140" cy="120" r="62" fill="#ff4dd8" opacity=".45"/>
      <rect y="150" width="280" height="130" fill="#0b0620"/>${linhas}`;
  },
  confete: () => {
    const cores = ['#ff4d5e', '#ffd166', '#46d38a', '#4da3ff', '#c77dff', '#ff8a3d'];
    let t = 7;
    const r = () => ((t = (t * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    let s = '';
    for (let i = 0; i < 46; i++) {
      const x = Math.round(r() * 280), y = Math.round(r() * 280);
      s += `<rect x="${x}" y="${y}" width="10" height="5" rx="1.5" fill="${cores[i % cores.length]}" transform="rotate(${Math.round(r() * 180)} ${x} ${y})"/>`;
    }
    return `<rect width="280" height="280" fill="#1b2233"/><g class="avx-cai">${s}</g>`;
  },
  galaxia: () =>
    `<defs><radialGradient id="fx-gal" cx=".35" cy=".3" r=".9"><stop offset="0" stop-color="#7b3fe4"/><stop offset=".45" stop-color="#2a1466"/><stop offset="1" stop-color="#070418"/></radialGradient></defs>
     <rect width="280" height="280" fill="url(#fx-gal)"/><ellipse cx="190" cy="80" rx="90" ry="34" fill="#ff5fc8" opacity=".22" transform="rotate(-25 190 80)"/>
     <ellipse cx="80" cy="200" rx="100" ry="30" fill="#3fd0ff" opacity=".18" transform="rotate(-25 80 200)"/>
     <g class="avx-pisca">${estrelas(34, '#ffffff', 11)}</g>${estrelas(20, '#ffe9a8', 5)}`,
  chamas: () =>
    `<defs><linearGradient id="fx-cha" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a0606"/><stop offset=".6" stop-color="#a11212"/><stop offset="1" stop-color="#ff7a1a"/></linearGradient></defs>
     <rect width="280" height="280" fill="url(#fx-cha)"/>
     <g class="avx-chama"><path d="M0 280V190c20 10 22-40 40-60 6 36 28 30 34 70 12-30 8-70 34-100 4 50 34 54 38 104 10-26 6-52 26-76 8 44 30 40 36 82 8-22 6-44 22-62 6 30 30 40 50 20v112Z" fill="#ff9d2e" opacity=".85"/>
     <path d="M0 280V230c24 6 26-30 44-44 6 28 26 22 32 54 12-24 10-50 32-72 4 38 30 40 34 78 10-20 8-38 24-56 8 32 28 30 34 60 10-18 10-30 24-44 6 22 30 30 56 14v70Z" fill="#ffe066" opacity=".9"/></g>`,
  tempestade: () =>
    `<defs><linearGradient id="fx-tem" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0c1830"/><stop offset="1" stop-color="#27456e"/></linearGradient></defs>
     <rect width="280" height="280" fill="url(#fx-tem)"/>
     <g fill="#3b5a86"><ellipse cx="60" cy="52" rx="70" ry="30"/><ellipse cx="200" cy="40" rx="90" ry="34"/><ellipse cx="140" cy="70" rx="80" ry="26"/></g>
     <g class="avx-raio" fill="#fff27a" stroke="#fff" stroke-width="1.5"><path d="M52 70 30 130h20l-14 56 46-72H60l16-44Z"/><path d="M232 66 214 116h16l-10 44 36-58h-18l12-36Z"/></g>`,
  radiante: () => {
    let raios = '';
    for (let i = 0; i < 12; i++) raios += `<path d="M140 140 L${(140 + 260 * Math.cos(((i * 30 - 7) * Math.PI) / 180)).toFixed(1)} ${(140 + 260 * Math.sin(((i * 30 - 7) * Math.PI) / 180)).toFixed(1)} L${(140 + 260 * Math.cos(((i * 30 + 7) * Math.PI) / 180)).toFixed(1)} ${(140 + 260 * Math.sin(((i * 30 + 7) * Math.PI) / 180)).toFixed(1)}Z" fill="#fff6c9" opacity=".55"/>`;
    return `<defs><radialGradient id="fx-rad"><stop offset="0" stop-color="#fff3b0"/><stop offset=".55" stop-color="#ffc233"/><stop offset="1" stop-color="#c26a00"/></radialGradient></defs>
      <rect width="280" height="280" fill="url(#fx-rad)"/><g class="avx-gira-lento">${raios}</g>`;
  },
  holo: () =>
    `<defs><linearGradient id="fx-holo" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff5fc8"/><stop offset=".25" stop-color="#ffd166"/><stop offset=".5" stop-color="#5dffb0"/><stop offset=".75" stop-color="#4da3ff"/><stop offset="1" stop-color="#c77dff"/></linearGradient></defs>
     <g class="avx-hue"><rect width="280" height="280" fill="url(#fx-holo)"/>
     <g stroke="#fff" stroke-width="10" opacity=".28"><path d="M-40 120 160 -80"/><path d="M20 300 320 0"/><path d="M120 320 340 100"/></g></g>`,
};

FUNDO.brasas = () => {
  let t = 23;
  const r = () => ((t = (t * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  let pontos = '';
  for (let i = 0; i < 30; i++) pontos += `<circle cx="${Math.round(r() * 280)}" cy="${Math.round(40 + r() * 240)}" r="${(1.5 + r() * 3.5).toFixed(1)}" fill="${i % 3 ? '#ff9d2e' : '#ffe066'}" opacity="${(0.5 + r() * 0.5).toFixed(2)}"/>`;
  return `<defs><radialGradient id="fx-bra" cx=".5" cy="1.05" r="1"><stop offset="0" stop-color="#ff6a1a"/><stop offset=".45" stop-color="#5a1206"/><stop offset="1" stop-color="#120606"/></radialGradient></defs>
    <rect width="280" height="280" fill="url(#fx-bra)"/><g class="avx-sobe">${pontos}</g><g class="avx-pisca">${estrelas(10, '#ffd23f', 3)}</g>`;
};
FUNDO.aurora = () =>
  `<defs><linearGradient id="fx-aur" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#050b24"/><stop offset="1" stop-color="#0c2a3a"/></linearGradient>
   <linearGradient id="fx-aur2" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#3dffb0"/><stop offset=".5" stop-color="#4da3ff"/><stop offset="1" stop-color="#c56bff"/></linearGradient></defs>
   <rect width="280" height="280" fill="url(#fx-aur)"/>${estrelas(26, '#ffffff', 17)}
   <g class="avx-hue"><g class="avx-onda" fill="none" stroke="url(#fx-aur2)" stroke-linecap="round">
     <path d="M-20 90C40 40 90 130 150 80s110 10 160-30" stroke-width="34" opacity=".5"/>
     <path d="M-20 140C50 100 100 170 160 130s100 0 150-20" stroke-width="22" opacity=".42"/>
     <path d="M-20 60C60 20 110 90 170 50s90 10 140-10" stroke-width="14" opacity=".6"/></g></g>`;

const ACESSORIO: Record<string, () => string> = {
  gato: () =>
    `<g stroke="#2b2b33" stroke-width="5" stroke-linejoin="round"><path d="M84 92 78 28l50 34Z" fill="#3a3a46"/><path d="M196 92l6-64-50 34Z" fill="#3a3a46"/></g>
     <path d="M90 78 88 44l26 18Z" fill="#ff9ec4"/><path d="M190 78l2-34-26 18Z" fill="#ff9ec4"/>`,
  festa: () =>
    `<g transform="rotate(-12 140 60)"><path d="M140 -6 100 70h80Z" fill="#4da3ff" stroke="#1d3f8a" stroke-width="4" stroke-linejoin="round"/>
     <path d="M127 20l26 8M119 38l42 12M110 56l60 14" stroke="#ffd166" stroke-width="6"/>
     <circle cx="140" cy="-6" r="11" fill="#ff4d5e"/><rect x="96" y="64" width="88" height="12" rx="6" fill="#ff4d5e"/></g>`,
  headset: () =>
    `<path d="M74 130C70 40 210 40 206 130" stroke="#22252e" stroke-width="13" fill="none" stroke-linecap="round"/>
     <path d="M78 122C76 52 204 52 202 122" stroke="#ff4d5e" stroke-width="4" fill="none"/>
     <rect x="58" y="112" width="30" height="50" rx="12" fill="#22252e"/><rect x="192" y="112" width="30" height="50" rx="12" fill="#22252e"/>
     <rect x="64" y="122" width="8" height="30" rx="4" fill="#29e0ff" class="avx-pulsa"/><rect x="208" y="122" width="8" height="30" rx="4" fill="#29e0ff" class="avx-pulsa"/>
     <path d="M76 160c0 30 20 38 44 38" stroke="#22252e" stroke-width="6" fill="none" stroke-linecap="round"/><rect x="116" y="191" width="22" height="13" rx="6" fill="#22252e"/>`,
  chifres: () =>
    `<g fill="#d7263d" stroke="#7a0f1e" stroke-width="5" stroke-linejoin="round"><path d="M98 78C70 70 62 44 70 18c12 24 30 30 50 40Z"/><path d="M182 78c28-8 36-34 28-60-12 24-30 30-50 40Z"/></g>`,
  aureola: () =>
    `<g class="avx-flutua"><ellipse cx="140" cy="26" rx="56" ry="15" fill="none" stroke="#fff3a6" stroke-width="16" opacity=".35"/>
     <ellipse cx="140" cy="26" rx="56" ry="15" fill="none" stroke="#ffd84d" stroke-width="9"/><ellipse cx="140" cy="24" rx="56" ry="15" fill="none" stroke="#fff8d6" stroke-width="3"/></g>`,
  antenas: () =>
    `<g stroke="#2fa35a" stroke-width="6" fill="none" stroke-linecap="round"><path d="M112 70C104 40 96 30 82 22"/><path d="M168 70c8-30 16-40 30-48"/></g>
     <circle cx="80" cy="20" r="13" fill="#7dff9b" class="avx-pulsa"/><circle cx="200" cy="20" r="13" fill="#7dff9b" class="avx-pulsa"/>
     <circle cx="76" cy="16" r="4" fill="#fff"/><circle cx="196" cy="16" r="4" fill="#fff"/>`,
  coroa: () =>
    `<g transform="rotate(-8 140 50)"><path d="M88 70 80 14l32 26 28-36 28 36 32-26-8 56Z" fill="#ffcc33" stroke="#a86a00" stroke-width="5" stroke-linejoin="round"/>
     <rect x="86" y="62" width="108" height="16" rx="5" fill="#ffb300" stroke="#a86a00" stroke-width="4"/>
     <circle cx="140" cy="70" r="6" fill="#ff4d5e"/><circle cx="112" cy="70" r="5" fill="#4da3ff"/><circle cx="168" cy="70" r="5" fill="#46d38a"/>
     <circle cx="80" cy="14" r="7" fill="#fff3a6"/><circle cx="140" cy="4" r="8" fill="#fff3a6"/><circle cx="200" cy="14" r="7" fill="#fff3a6"/>
     <path d="M100 30l4 8 8 4-8 4-4 8-4-8-8-4 8-4Z" fill="#fff" class="avx-pisca"/></g>`,
  chama: () =>
    `<g class="avx-chama"><path d="M86 92C60 60 84 40 80 8c22 14 26 30 34 44 2-22 12-36 30-52 2 26 22 36 26 58 8-12 8-24 18-34 12 30 16 52 6 78Z" fill="#ff6a1a"/>
     <path d="M100 92c-14-22 0-34 0-52 14 10 16 22 22 32 2-16 8-26 20-38 2 20 14 28 16 46 6-8 8-16 14-22 8 22 6 30 0 34Z" fill="#ffd23f"/>
     <path d="M122 92c-6-12 2-18 4-28 8 8 10 14 14 20 4-8 6-12 12-18 2 12 6 18 2 26Z" fill="#fff6c9"/></g>`,
};

ACESSORIO.chamaazul = () =>
  `<g class="avx-chama"><path d="M86 92C60 60 84 40 80 8c22 14 26 30 34 44 2-22 12-36 30-52 2 26 22 36 26 58 8-12 8-24 18-34 12 30 16 52 6 78Z" fill="#2b6bff"/>
   <path d="M100 92c-14-22 0-34 0-52 14 10 16 22 22 32 2-16 8-26 20-38 2 20 14 28 16 46 6-8 8-16 14-22 8 22 6 30 0 34Z" fill="#35d0ff"/>
   <path d="M122 92c-6-12 2-18 4-28 8 8 10 14 14 20 4-8 6-12 12-18 2 12 6 18 2 26Z" fill="#eaffff"/></g>`;

ACESSORIO.cartola = () =>
  `<g transform="rotate(-7 140 60)"><ellipse cx="140" cy="84" rx="74" ry="13" fill="#15171f" stroke="#000" stroke-width="4"/>
   <path d="M98 84V22c0-10 84-10 84 0v62Z" fill="#1d2030" stroke="#000" stroke-width="4" stroke-linejoin="round"/>
   <path d="M98 62h84v18H98Z" fill="#ffcc33" stroke="#a86a00" stroke-width="3"/><rect x="130" y="60" width="20" height="22" rx="3" fill="#fff3a6" stroke="#a86a00" stroke-width="3"/>
   <path d="M108 26v30" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".22"/>
   <path d="M172 10l3 7 7 3-7 3-3 7-3-7-7-3 7-3Z" fill="#fff6c9" class="avx-pisca"/></g>`;

/** Quanto cada acessório desce (e anda para o lado) para assentar na cabeça. */
const DY_ACESSORIO: Record<string, number> = { aureola: 30, headset: 44, festa: 34, coroa: 34, cartola: 26 };
const DX_ACESSORIO: Record<string, number> = {};

const MOLDURA: Record<string, () => string> = {
  ouro: () =>
    `<defs><linearGradient id="fx-ouro" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff3a6"/><stop offset=".5" stop-color="#e0a100"/><stop offset="1" stop-color="#fff3a6"/></linearGradient></defs>
     <circle cx="140" cy="140" r="132" fill="none" stroke="url(#fx-ouro)" stroke-width="16"/><circle cx="140" cy="140" r="123" fill="none" stroke="#7a5200" stroke-width="2" opacity=".6"/>`,
  gelo: () =>
    `<defs><linearGradient id="fx-gelo" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e8fbff"/><stop offset=".5" stop-color="#5cc8ff"/><stop offset="1" stop-color="#e8fbff"/></linearGradient></defs>
     <circle cx="140" cy="140" r="132" fill="none" stroke="url(#fx-gelo)" stroke-width="16"/>
     <g fill="#e8fbff"><path d="M40 236l10 26 14-22Z"/><path d="M70 256l6 22 12-18Z"/><path d="M226 240l-8 24-14-20Z"/><path d="M200 258l-4 20-12-16Z"/></g>`,
  neon: () =>
    `<g class="avx-pulsa"><circle cx="140" cy="140" r="131" fill="none" stroke="#29e0ff" stroke-width="18" opacity=".35"/>
     <circle cx="140" cy="140" r="131" fill="none" stroke="#29e0ff" stroke-width="9"/><circle cx="140" cy="140" r="131" fill="none" stroke="#eaffff" stroke-width="3"/></g>`,
  louros: () => {
    let folhas = '';
    for (let i = 0; i < 9; i++) {
      const a = 100 + i * 17;
      const x = 140 + 128 * Math.cos((a * Math.PI) / 180), y = 140 + 128 * Math.sin((a * Math.PI) / 180);
      folhas += `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="17" ry="8" fill="#ffcc33" stroke="#a86a00" stroke-width="2" transform="rotate(${a + 60} ${x.toFixed(1)} ${y.toFixed(1)})"/>`;
      const x2 = 280 - x;
      folhas += `<ellipse cx="${x2.toFixed(1)}" cy="${y.toFixed(1)}" rx="17" ry="8" fill="#ffcc33" stroke="#a86a00" stroke-width="2" transform="rotate(${-(a + 60)} ${x2.toFixed(1)} ${y.toFixed(1)})"/>`;
    }
    return folhas;
  },
  arcoiris: () =>
    `<defs><linearGradient id="fx-arco" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff4d5e"/><stop offset=".2" stop-color="#ffd166"/><stop offset=".4" stop-color="#46d38a"/><stop offset=".6" stop-color="#29e0ff"/><stop offset=".8" stop-color="#7b5cff"/><stop offset="1" stop-color="#ff4dd8"/></linearGradient></defs>
     <g class="avx-gira"><circle cx="140" cy="140" r="131" fill="none" stroke="url(#fx-arco)" stroke-width="18"/></g><circle cx="140" cy="140" r="121" fill="none" stroke="#fff" stroke-width="2" opacity=".7"/>`,
  fogo: () => {
    let labaredas = '';
    for (let i = 0; i < 18; i++) {
      const a = i * 20;
      labaredas += `<path d="M140 2c10 10 12 18 6 28-2-6-6-8-10-6-6-8-2-14 4-22Z" fill="${i % 2 ? '#ffd23f' : '#ff6a1a'}" transform="rotate(${a} 140 140)"/>`;
    }
    return `<circle cx="140" cy="140" r="130" fill="none" stroke="#c2260a" stroke-width="16"/><circle cx="140" cy="140" r="130" fill="none" stroke="#ff8a1a" stroke-width="7"/><g class="avx-gira">${labaredas}</g>`;
  },
};

MOLDURA.cometa = () =>
  `<circle cx="140" cy="140" r="131" fill="none" stroke="#1c2a4a" stroke-width="16"/><circle cx="140" cy="140" r="131" fill="none" stroke="#6fa8ff" stroke-width="3" stroke-dasharray="2 14" stroke-linecap="round"/>
   <g class="avx-gira"><path d="M140 9a131 131 0 0 0-92 38" fill="none" stroke="#ffd23f" stroke-width="9" stroke-linecap="round" opacity=".55"/>
   <path d="M140 9a131 131 0 0 0-46 9" fill="none" stroke="#fff6c9" stroke-width="9" stroke-linecap="round"/>
   <circle cx="140" cy="9" r="12" fill="#fff6c9"/><circle cx="140" cy="9" r="7" fill="#ffffff"/></g>`;

MOLDURA.constelacao = () => {
  let pontos = '', linhas = '';
  const pt = (i: number) => [140 + 131 * Math.cos(((i * 30 - 90) * Math.PI) / 180), 140 + 131 * Math.sin(((i * 30 - 90) * Math.PI) / 180)];
  for (let i = 0; i < 12; i++) {
    const [x, y] = pt(i), [x2, y2] = pt(i + 1);
    linhas += `<path d="M${x.toFixed(1)} ${y.toFixed(1)} L${x2.toFixed(1)} ${y2.toFixed(1)}" stroke="#9db8ff" stroke-width="2.5" opacity=".7"/>`;
    const r = i % 3 === 0 ? 11 : 6;
    pontos += `<path d="M${x.toFixed(1)} ${(y - r).toFixed(1)}l${(r * 0.3).toFixed(1)} ${(r * 0.7).toFixed(1)} ${(r * 0.7).toFixed(1)} ${(r * 0.3).toFixed(1)}-${(r * 0.7).toFixed(1)} ${(r * 0.3).toFixed(1)}-${(r * 0.3).toFixed(1)} ${(r * 0.7).toFixed(1)}-${(r * 0.3).toFixed(1)}-${(r * 0.7).toFixed(1)}-${(r * 0.7).toFixed(1)}-${(r * 0.3).toFixed(1)} ${(r * 0.7).toFixed(1)}-${(r * 0.3).toFixed(1)}Z" fill="${i % 3 === 0 ? '#fff6c9' : '#cfe0ff'}"${i % 2 ? ' class="avx-pisca"' : ''}/>`;
  }
  return `<circle cx="140" cy="140" r="131" fill="none" stroke="#131c3a" stroke-width="18"/>${linhas}${pontos}`;
};

const BICHO: Record<string, string> = { pintinho: '🐥', gato: '🐱', raposa: '🦊', fantasma: '👻', robo: '🤖', dragao: '🐉', foguinho: '🔥', coracao: '💖' };
const COR_BICHO: Record<string, string> = { pintinho: '#fff3a6', gato: '#ffd9b0', raposa: '#ffb37a', fantasma: '#c9b8ff', robo: '#a8e9ff', dragao: '#9dffb0', foguinho: '#ffd9a8', coracao: '#ffd0e4' };
const mascote = (id: string) =>
  `<g class="avx-flutua"><circle cx="208" cy="210" r="42" fill="#12141c" opacity=".55"/><circle cx="208" cy="210" r="38" fill="${COR_BICHO[id]}" stroke="#12141c" stroke-width="5"/>
   <text x="208" y="228" font-size="48" text-anchor="middle" fill="#000">${BICHO[id]}</text></g>`;

/** As camadas da skin: `fundo` vai atrás do boneco (vazio = usar o fundo normal); `frente` vai por cima. */
export function camadasDaSkin(s: Skin): { fundo: string; frente: string } {
  const f = SKINS.fundo[s.fundo]?.id, a = SKINS.acessorio[s.acessorio]?.id, m = SKINS.moldura[s.moldura]?.id, b = SKINS.mascote[s.mascote]?.id;
  return {
    fundo: f && f !== 'sem' ? FUNDO[f]() : '',
    // Os acessórios foram desenhados para o topo do quadro: descem até encostar na cabeça do boneco.
    frente: `${a && a !== 'sem' ? `<g transform="translate(${DX_ACESSORIO[a] ?? -3} ${DY_ACESSORIO[a] ?? 36})">${ACESSORIO[a]()}</g>` : ''}${m && m !== 'sem' ? MOLDURA[m]() : ''}${b && b !== 'sem' ? mascote(b) : ''}`,
  };
}
