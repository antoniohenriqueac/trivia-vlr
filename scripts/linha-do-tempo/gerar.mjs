// Junta as duas coletas (lancamentos.json e eventos.json) no arquivo que o servidor lê:
// server/data/linha-do-tempo.json. Só entra quem passou na conferência (`ok: true`).
// Uso: node scripts/linha-do-tempo/gerar.mjs
import { readFileSync, writeFileSync } from 'node:fs';

const aqui = (f) => new URL(f, import.meta.url);
const ler = (f) => JSON.parse(readFileSync(aqui(f), 'utf8'));
const slug = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** "Champions 2021 (Berlim)" → "Champions de Berlim"; "Masters Tóquio 2023" → "Masters Tóquio". */
const semAno = (n) => n.replace(/ \d{4}/, '').replace(/ \((.+)\)$/, ' de $1');

const itens = [
  ...ler('./lancamentos.json').filter((x) => x.ok).map((x) => ({ id: `${x.tipo}-${slug(x.nome)}`, tipo: x.tipo, nome: x.nome, data: x.data })),
  // Finais: vale o fim do evento na página dele; a tela mostra só mês e ano (ver eventos.mjs).
  // O nome NÃO leva o ano (entregaria a ordem): "Sentinels vence o Masters Reykjavík".
  ...ler('./eventos.json').filter((x) => x.ok).map((x) => ({ id: `final-${slug(x.nome)}`, tipo: 'evento', nome: `${x.campeao} vence o ${semAno(x.nome)}`, data: x.fimEvento })),
].sort((a, b) => a.data.localeCompare(b.data) || a.id.localeCompare(b.id));
writeFileSync(aqui('../../server/data/linha-do-tempo.json'), JSON.stringify(itens, null, 1) + '\n');
console.log(`${itens.length} itens`);
