// Levanta as datas de lançamento de agentes e mapas para a Linha do tempo, em duas conferências:
//  A) o campo `added` da ficha do agente/mapa no VALORANT Wiki oficial (wiki.playvalorant.com): data + patch;
//  B) a data do MESMO patch na página de notas do patch (valorant.fandom.com, Patch_Notes/<n>).
//  C) nos agentes novos, o `releaseDate` da valorant-api.com (o dump do cliente).
// Só sai com `ok: true` quem tem a MESMA data em pelo menos duas das três; `data` é essa data.
// Uso: node scripts/linha-do-tempo/coletar.mjs > scripts/linha-do-tempo/lancamentos.json
import { execFileSync } from 'node:child_process';

const W = 'https://wiki.playvalorant.com/en-us/api.php';
const F = 'https://valorant.fandom.com/api.php';
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));
const curl = (url) => execFileSync('curl', ['-s', '-L', '-m', '40', '--compressed', '-A', 'Mozilla/5.0', url], { encoding: 'utf8', maxBuffer: 64 << 20 });
async function wikitext(api, page) {
  await dorme(500);
  try {
    return JSON.parse(curl(`${api}?action=parse&page=${encodeURIComponent(page)}&prop=wikitext&redirects=1&format=json`)).parse?.wikitext?.['*'] ?? null;
  } catch {
    return null;
  }
}
const MESES = { january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 };
/** "August 4th, 2020" → "2020-08-04" (a primeira data do texto). */
function data(texto) {
  const m = /([A-Z][a-z]+) (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})/.exec(texto ?? '');
  if (!m || !MESES[m[1].toLowerCase()]) return null;
  return `${m[3]}-${String(MESES[m[1].toLowerCase()]).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
}
const campo = (wt, nome) => new RegExp(`\\|\\s*${nome}\\s*=([^\\n]*)`).exec(wt ?? '')?.[1]?.trim() ?? null;

const api = (p) => JSON.parse(curl(`https://valorant-api.com/v1/${p}`)).data;
const agentes = api('agents?isPlayableCharacter=true').map((a) => ({ tipo: 'agente', nome: a.displayName, api: a.releaseDate?.startsWith('1970') ? null : a.releaseDate?.slice(0, 10) ?? null }));
// Mapas do modo padrão: os que têm sites (tacticalDescription) na API.
const mapas = api('maps').filter((m) => m.tacticalDescription).map((m) => ({ tipo: 'mapa', nome: m.displayName, api: null }));

const patches = new Map();
const out = [];
for (const it of [...agentes, ...mapas]) {
  const wt = (await wikitext(W, it.nome)) ?? (await wikitext(W, `${it.nome} (${it.tipo === 'mapa' ? 'map' : 'agent'})`));
  const added = campo(wt, 'added');
  const dataFicha = data(added);
  const patch = /\{\{patchv\|([0-9.]+)\}\}/.exec(added ?? '')?.[1] ?? null;
  let dataPatch = null;
  if (patch) {
    if (!patches.has(patch)) patches.set(patch, data(campo(await wikitext(F, `Patch_Notes/${patch}`), 'date')));
    dataPatch = patches.get(patch);
  }
  const datas = [dataFicha, dataPatch, it.api].filter(Boolean);
  const data2 = datas.find((d, i) => datas.indexOf(d) !== i) ?? null;
  out.push({ ...it, added, patch, dataFicha, dataPatch, data: data2, ok: !!data2 });
}
console.log(JSON.stringify(out, null, 1));
