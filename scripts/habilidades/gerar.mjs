// Gera server/data/habilidades-dia.json (Habilidade do dia) a partir da valorant-api.com (dados do cliente, pt-BR).
// Uso: node scripts/habilidades/gerar.mjs
// Entram as 4 habilidades de cada agente (Q, E, C e X); as passivas ficam de fora.
// O texto sai sem as marcações de cor do jogo (<whitebold>…</>) e com os espaços normalizados.
import { writeFileSync } from 'node:fs';

const TECLA = { Ability1: 'q', Ability2: 'e', Grenade: 'c', Ultimate: 'x' };
const ORDEM = ['q', 'e', 'c', 'x'];
const idAgente = (nome) => nome.toLowerCase().replace(/[^a-z]/g, '');
const limpar = (s) => s.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();

const r = await fetch('https://valorant-api.com/v1/agents?isPlayableCharacter=true&language=pt-BR');
if (!r.ok) throw new Error(`valorant-api: ${r.status}`);
const { data } = await r.json();
const out = [];
for (const a of data) {
  const agente = idAgente(a.displayName);
  for (const h of a.abilities) {
    const tecla = TECLA[h.slot];
    if (!tecla) continue;
    out.push({ id: `${agente}-${tecla}`, agente, tecla, nome: h.displayName.trim(), descricao: limpar(h.description) });
  }
}
out.sort((x, y) => x.agente.localeCompare(y.agente) || ORDEM.indexOf(x.tecla) - ORDEM.indexOf(y.tecla));
const porAgente = new Map();
for (const h of out) porAgente.set(h.agente, (porAgente.get(h.agente) ?? 0) + 1);
for (const [ag, n] of porAgente) if (n !== 4) throw new Error(`${ag}: ${n} habilidades (esperado 4)`);
writeFileSync(new URL('../../server/data/habilidades-dia.json', import.meta.url), JSON.stringify(out, null, 1) + '\n');
console.log(`${out.length} habilidades de ${porAgente.size} agentes`);
