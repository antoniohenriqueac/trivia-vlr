// Gera os dados de runtime do modo Mapas:
//   server/data/mapas.json  GABARITO (posições, nomes das fotos) — fica SÓ no Worker, como as respostas da Trivia
//   src/data/mapas.json     só a lista de mapas e minimapas (público, vai para o site)
// e renomeia as fotos para nomes NEUTROS (public/mapas/f/<hash>.webp), para o nome do arquivo não
// entregar o lugar. A partir de:
//   scripts/mapas/locais-wiki.json       294 locais com foto (VALORANT Wiki), nx/ny já em 0..1, origem topo-esquerda
//   scripts/mapas/callouts-oficiais.json callouts oficiais da valorant-api (nomes + posição pelo transform da API)
//   scripts/mapas/nomes-pt-BR.json       nomes oficiais em pt-BR (valorant-api ?language=pt-BR), por mapa + nome em inglês
//   public/mapas/minimapas/<mapa>.png    para descartar pontos da API que caem na área transparente (fora do mapa)
//
// Uso: node scripts/mapas/gerar-runtime.mjs
//
// Regras (ver também src/game/mapas.ts e tests/mapas.test.ts, que confere este arquivo):
// - Fotos: posição = marcador da wiki (nx, ny).
// - Só o nome: nome OFICIAL da API ("superRegion region", ex. "A Main", "Mid Top"). Posição = marcador da wiki com o
//   mesmo nome quando existe (mais confiável); senão a posição da API, e só se ela cair em pixel visível do minimapa.
// - nomePt: nome oficial em pt-BR (chave = mapa + nome em inglês; ver nomes-pt.mjs). Sem tradução → o inglês.
// - Nada aqui aponta para a wiki ou para media.valorant-api.com: fotos e minimapas são cópias em public/mapas.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { buscarNomePt } from './nomes-pt.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const wiki = JSON.parse(readFileSync(`${root}scripts/mapas/locais-wiki.json`, 'utf8'));
const oficiais = JSON.parse(readFileSync(`${root}scripts/mapas/callouts-oficiais.json`, 'utf8'));
const nomesPt = JSON.parse(readFileSync(`${root}scripts/mapas/nomes-pt-BR.json`, 'utf8'));
const semPt = new Set();
const pt = (mapa, nome) => {
  const p = buscarNomePt(nomesPt, mapa, nome);
  if (p === undefined) semPt.add(`${mapa}: ${nome}`);
  return p ?? nome;
};

/** Decodifica um PNG RGBA 8 bits não entrelaçado (é o formato dos displayIcons) e devolve largura/altura/pixels. */
function lerPng(path) {
  const buf = readFileSync(path);
  let pos = 8;
  let w = 0, h = 0, colorType = 0, depth = 0;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0);
      h = data.readUInt32BE(4);
      depth = data[8];
      colorType = data[9];
      if (data[12] !== 0) throw new Error(`${path}: PNG entrelaçado não suportado`);
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  if (depth !== 8 || colorType !== 6) throw new Error(`${path}: esperado RGBA 8 bits`);
  const raw = inflateSync(Buffer.concat(idat));
  const bpp = 4;
  const stride = w * bpp;
  const out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[y * stride + x - bpp] : 0;
      const b = y > 0 ? out[(y - 1) * stride + x] : 0;
      const c = x >= bpp && y > 0 ? out[(y - 1) * stride + x - bpp] : 0;
      let v = line[x];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[y * stride + x] = v & 0xff;
    }
  }
  return { w, h, px: out };
}

/** Algum pixel visível (alpha > 0) num raio de `r` px em volta do ponto normalizado? */
function visivel(img, nx, ny, r = 6) {
  const cx = Math.round(nx * img.w), cy = Math.round(ny * img.h);
  for (let y = cy - r; y <= cy + r; y++)
    for (let x = cx - r; x <= cx + r; x++) {
      if (x < 0 || y < 0 || x >= img.w || y >= img.h) continue;
      if (img.px[(y * img.w + x) * 4 + 3] > 0) return true;
    }
  return false;
}

const slug = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const r4 = (n) => Math.round(n * 10000) / 10000;
const norm = (s) => s.toLowerCase().replace(/\s+/g, ' ').trim();

const mapas = [];
const fotos = [];
const callouts = [];
const avisos = [];

for (const m of oficiais) {
  const id = slug(m.map);
  mapas.push({ id, nome: m.map, minimapa: m.minimap });
  const img = lerPng(`${root}public/${m.minimap}`);
  const daWiki = wiki.filter((w) => w.map === m.map);
  const vistos = new Set();
  for (const c of m.callouts) {
    const nome = `${c.superRegion} ${c.region}`.replace(/\s+/g, ' ').trim();
    if (vistos.has(norm(nome))) continue;
    vistos.add(norm(nome));
    const w = daWiki.find((x) => norm(x.title) === norm(nome));
    if (w) {
      callouts.push({ id: `${id}-${slug(nome)}`, mapa: id, nome, nomePt: pt(m.map, nome), x: r4(w.nx), y: r4(w.ny), fonte: 'wiki' });
    } else if (c.nx >= 0 && c.nx <= 1 && c.ny >= 0 && c.ny <= 1 && visivel(img, c.nx, c.ny)) {
      callouts.push({ id: `${id}-${slug(nome)}`, mapa: id, nome, nomePt: pt(m.map, nome), x: r4(c.nx), y: r4(c.ny), fonte: 'api' });
    } else {
      avisos.push(`${m.map}: "${nome}" (API) cai fora da área visível do minimapa — descartado`);
    }
  }
}

/** Nome neutro e estável da foto (o arquivo original em locais-wiki.json → public/mapas/f/<hash>.webp). */
const neutro = (id) => `mapas/f/${createHash('sha256').update(`trivia-vlr|mapas|foto|${id}`).digest('hex').slice(0, 16)}.webp`;
mkdirSync(`${root}public/mapas/f`, { recursive: true });

for (const w of wiki) {
  const mapa = slug(w.map);
  if (!mapas.some((m) => m.id === mapa)) throw new Error(`mapa sem minimapa: ${w.map}`);
  const foto = neutro(w.id);
  const original = `${root}public/${w.photo}`;
  if (existsSync(original)) renameSync(original, `${root}public/${foto}`);
  if (!existsSync(`${root}public/${foto}`)) throw new Error(`foto não encontrada: ${w.photo} / ${foto}`);
  fotos.push({ id: w.id, mapa, nome: w.title, nomePt: pt(w.map, w.title), site: w.category === 'site' ? 1 : 0, foto, x: r4(w.nx), y: r4(w.ny) });
}

/**
 * Fotos novas em triagem (scripts/mapas/candidatas-wiki.json → public/mapas/c/<hash>.webp): screenshots da wiki
 * SEM marcador no mapa. Ficam só no JSON do servidor, numa lista à parte (`candidatas`), para a ferramenta de
 * marcação do dono (#/detalhes). Nenhum sorteio do jogo lê essa lista.
 */
const candidatasWiki = JSON.parse(readFileSync(`${root}scripts/mapas/candidatas-wiki.json`, 'utf8'));
const neutroCandidata = (id) => `mapas/c/${createHash('sha256').update(`trivia-vlr|mapas|candidata|${id}`).digest('hex').slice(0, 16)}.webp`;
const candidatas = [];
for (const w of candidatasWiki) {
  const mapa = slug(w.map);
  if (!mapas.some((m) => m.id === mapa)) throw new Error(`candidata de mapa desconhecido: ${w.map}`);
  if (fotos.some((f) => f.id === w.id) || candidatas.some((f) => f.id === w.id)) throw new Error(`id repetido: ${w.id}`);
  const foto = neutroCandidata(w.id);
  if (!existsSync(`${root}public/${foto}`)) throw new Error(`candidata sem arquivo: ${w.id} / ${foto}`);
  candidatas.push({ id: w.id, mapa, nome: w.title, foto });
}

const fonte =
  'Gerado por scripts/mapas/gerar-runtime.mjs. Fotos e posições: VALORANT Wiki (CC BY-SA 3.0; screenshots da Riot Games). ' +
  'Minimapas e nomes de callouts (inglês e pt-BR): valorant-api.com. Não edite à mão.';
writeFileSync(`${root}server/data/mapas.json`, JSON.stringify({ _fonte: fonte, mapas, fotos, callouts, candidatas }) + '\n');
writeFileSync(`${root}src/data/mapas.json`, JSON.stringify({ _fonte: fonte, mapas }, null, 1) + '\n');
console.log(`mapas: ${mapas.length} · fotos: ${fotos.length} · candidatas (fora do jogo): ${candidatas.length} · callouts: ${callouts.length} (wiki ${callouts.filter((c) => c.fonte === 'wiki').length}, api ${callouts.filter((c) => c.fonte === 'api').length})`);
for (const a of avisos) console.log(`  aviso: ${a}`);
for (const n of semPt) console.log(`  sem pt-BR (fica em inglês): ${n}`);
