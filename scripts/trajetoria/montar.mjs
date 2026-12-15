// Lê o cache do coletar.mjs e monta, para cada jogador, a lista bruta de partidas
// ([data, time, sigla, evento]) e a lista de times da página do jogador no VLR.gg
// (Current Teams + Past Teams, com o texto do período).
// Uso: node scripts/trajetoria/montar.mjs <ids.json> <pasta-do-cache> > scripts/trajetoria/bruto.json
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const [idsFile, cache] = process.argv.slice(2);
const ids = JSON.parse(readFileSync(idsFile, 'utf8'));
const texto = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#0?39;/g, "'").replace(/\s+/g, ' ').trim();

const out = {};
for (const [id, p] of Object.entries(ids)) {
  const partidas = [];
  for (let i = 1; existsSync(join(cache, `m-${p.vlr}-${i}.html`)); i++) {
    const html = readFileSync(join(cache, `m-${p.vlr}-${i}.html`), 'utf8');
    for (const m of html.matchAll(/<a href="\/(\d+)\/[^"]*" class="wf-card fc-flex m-item">([\s\S]*?)<\/a>/g)) {
      const bloco = m[2];
      const evento = texto(/<div style="margin-bottom: 10px; font-weight: 700;" class="text-of">([\s\S]*?)<\/div>/.exec(bloco)?.[1] ?? '');
      const time = texto(/<span class="m-item-team-name">([\s\S]*?)<\/span>/.exec(bloco)?.[1] ?? '');
      const sigla = texto(/<span class="m-item-team-tag">([\s\S]*?)<\/span>/.exec(bloco)?.[1] ?? '');
      const data = /(\d{4})\/(\d{2})\/(\d{2})/.exec(/<div class="m-item-date">([\s\S]*?)$/.exec(bloco)?.[1] ?? '');
      if (!time || !data) continue;
      partidas.push([`${data[1]}-${data[2]}-${data[3]}`, time, sigla, evento, Number(m[1])]);
    }
  }
  // Times da página do jogador: cada item tem o nome e a linha do período ("joined in …", "A – B", "stand-in", "inactive").
  const pag = readFileSync(join(cache, `p-${p.vlr}.html`), 'utf8');
  const times = [];
  for (const [rotulo, atual] of [['Current Teams', true], ['Past Teams', false]]) {
    const ini = pag.search(new RegExp(`<h2 class="wf-label mod-large">\\s*${rotulo}\\s*</h2>`));
    if (ini < 0) continue;
    const fim = pag.indexOf('<h2 class="wf-label mod-large">', ini + 20);
    const trecho = pag.slice(ini, fim < 0 ? undefined : fim);
    for (const m of trecho.matchAll(/<a class="wf-module-item[^"]*" href="\/team\/(\d+)\/[^"]*"[^>]*>([\s\S]*?)<\/a>/g)) {
      const nome = texto(/<div style="font-weight: 500;">([\s\S]*?)<\/div>/.exec(m[2])?.[1] ?? '');
      const linhas = [...m[2].matchAll(/<div class="ge-text-light"[^>]*>([\s\S]*?)<\/div>/g)].map((x) => texto(x[1])).filter(Boolean);
      times.push({ vlr: Number(m[1]), nome, atual, linhas });
    }
  }
  out[id] = { vlr: Number(p.vlr), nome: p.nome, partidas: partidas.sort((a, b) => a[0].localeCompare(b[0]) || a[4] - b[4]), times };
}
console.log(JSON.stringify(out));
