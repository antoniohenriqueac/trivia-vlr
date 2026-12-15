// Baixa do VLR.gg, para cada jogador do Jogador do dia, a página do jogador e TODO o histórico de
// partidas (uma página por vez, com pausa), e guarda o HTML num cache fora do repositório.
// Uso: node scripts/trajetoria/coletar.mjs <ids.json> <pasta-do-cache>
//   ids.json: { "<id do jogador no site>": { "vlr": "<id no VLR.gg>", "slug": "<slug no VLR.gg>" } }
// Depois: node scripts/trajetoria/montar.mjs <ids.json> <pasta-do-cache>
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [idsFile, cache] = process.argv.slice(2);
if (!idsFile || !cache) throw new Error('uso: coletar.mjs <ids.json> <pasta-do-cache>');
mkdirSync(cache, { recursive: true });
const ids = JSON.parse(readFileSync(idsFile, 'utf8'));
const PAUSA_MS = 900;
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));

async function baixa(url, arquivo) {
  if (existsSync(arquivo) && readFileSync(arquivo, 'utf8').includes('</html>')) return readFileSync(arquivo, 'utf8');
  for (let t = 0; t < 4; t++) {
    try {
      const html = execFileSync('curl', ['-s', '-m', '40', '--compressed', '-A', 'Mozilla/5.0', url], { encoding: 'utf8', maxBuffer: 64 << 20 });
      if (html.includes('</html>')) {
        writeFileSync(arquivo, html);
        await dorme(PAUSA_MS);
        return html;
      }
    } catch {
      /* tenta de novo */
    }
    await dorme(3000 * (t + 1));
  }
  throw new Error(`falhou: ${url}`);
}

let n = 0;
for (const [id, p] of Object.entries(ids)) {
  n++;
  await baixa(`https://www.vlr.gg/player/${p.vlr}/${p.slug}`, join(cache, `p-${p.vlr}.html`));
  const primeira = await baixa(`https://www.vlr.gg/player/matches/${p.vlr}/${p.slug}`, join(cache, `m-${p.vlr}-1.html`));
  const paginas = Math.max(1, ...[...primeira.matchAll(/[?&]page=(\d+)/g)].map((m) => Number(m[1])));
  for (let i = 2; i <= paginas; i++) await baixa(`https://www.vlr.gg/player/matches/${p.vlr}/${p.slug}/?page=${i}`, join(cache, `m-${p.vlr}-${i}.html`));
  console.log(`${n}/${Object.keys(ids).length} ${id}: ${paginas} página(s)`);
}
