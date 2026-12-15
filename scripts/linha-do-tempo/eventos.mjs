// Data da grande final de cada evento internacional do VCT, conferida em dois lugares do VLR.gg:
//  A) o fim do campo "Dates" da página do evento;
//  B) o dia da partida marcada como "Grand Final" na lista de partidas do evento (no fuso do VLR.gg).
// Só sai com `ok: true` quando as duas batem, com no máximo 1 dia de diferença (fuso). Por causa desse
// dia de fuso, o jogo mostra só o mês e o ano das finais. O campeão é quem tem mais mapas na final.
// Uso: node scripts/linha-do-tempo/eventos.mjs > scripts/linha-do-tempo/eventos.json
import { execFileSync } from 'node:child_process';

const EVENTOS = [
  [353, 'valorant-champions-tour-stage-2-masters-reykjav-k', 'Masters Reykjavík 2021'],
  [466, 'valorant-champions-tour-stage-3-masters-berlin', 'Masters Berlim 2021'],
  [449, 'valorant-champions-2021', 'Champions 2021 (Berlim)'],
  [926, 'valorant-champions-tour-stage-1-masters-reykjav-k', 'Masters Reykjavík 2022'],
  [1014, 'valorant-champions-tour-stage-2-masters-copenhagen', 'Masters Copenhague 2022'],
  [1015, 'valorant-champions-2022', 'Champions 2022 (Istambul)'],
  [1188, 'champions-tour-2023-lock-in-s-o-paulo', 'LOCK//IN São Paulo 2023'],
  [1494, 'champions-tour-2023-masters-tokyo', 'Masters Tóquio 2023'],
  [1657, 'valorant-champions-2023', 'Champions 2023 (Los Angeles)'],
  [1921, 'champions-tour-2024-masters-madrid', 'Masters Madri 2024'],
  [1999, 'champions-tour-2024-masters-shanghai', 'Masters Xangai 2024'],
  [2097, 'valorant-champions-2024', 'Champions 2024 (Seul)'],
  [2281, 'valorant-masters-bangkok-2025', 'Masters Bangkok 2025'],
  [2282, 'valorant-masters-toronto-2025', 'Masters Toronto 2025'],
  [2283, 'valorant-champions-2025', 'Champions 2025 (Paris)'],
  [2760, 'valorant-masters-santiago-2026', 'Masters Santiago 2026'],
  [2765, 'valorant-masters-london-2026', 'Masters Londres 2026'],
  [2766, 'valorant-champions-2026', 'Champions 2026 (Xangai)'],
];
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));
const curl = (url) => execFileSync('curl', ['-s', '-m', '40', '--compressed', '-A', 'Mozilla/5.0', url], { encoding: 'utf8', maxBuffer: 64 << 20 });
const texto = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const MES = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const iso = (mes, dia, ano) => `${ano}-${String(MES.indexOf(mes.slice(0, 3).toLowerCase()) + 1).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;

const out = [];
for (const [id, slug, nome] of EVENTOS) {
  const pagina = texto(curl(`https://www.vlr.gg/event/${id}/${slug}`));
  await dorme(900);
  // "Dates Sep 24 – Oct 18, 2026" ou "Dates Apr 10 – 24, 2022"
  const d = /Dates\s+([A-Z][a-z]{2}) (\d{1,2})(?:, (\d{4}))?\s*[–-]\s*(?:([A-Z][a-z]{2}) )?(\d{1,2}), (\d{4})/.exec(pagina);
  const fimEvento = d ? iso(d[4] ?? d[1], d[5], d[6]) : null;
  const html = curl(`https://www.vlr.gg/event/matches/${id}/${slug}/?series_id=all`);
  await dorme(900);
  // Blocos por dia: o rótulo do dia e as partidas até o próximo rótulo.
  const dias = [...html.matchAll(/<div class="wf-label mod-large">([\s\S]*?)<\/div>/g)].map((m) => ({ pos: m.index, rotulo: texto(m[1]) }));
  const finais = [...html.matchAll(/class="wf-module-item match-item[\s\S]*?<\/a>/g)].filter((m) => /Grand Final/.test(texto(m[0])));
  let diaFinal = null;
  let campeao = null;
  if (finais.length === 1) {
    const f = finais[0];
    const dia = dias.filter((x) => x.pos < f.index).pop();
    const r = /[A-Z][a-z]{2}, ([A-Z][a-z]+) (\d{1,2}), (\d{4})/.exec(dia?.rotulo ?? '');
    if (r) diaFinal = iso(r[1], r[2], r[3]);
    const times = [...f[0].matchAll(/match-item-vs-team-name">([\s\S]*?)<\/div>[\s\S]*?match-item-vs-team-score[^>]*>([\s\S]*?)<\/div>/g)].map((m) => [texto(m[1]), Number(texto(m[2]))]);
    if (times.length === 2 && times[0][1] !== times[1][1]) campeao = times[0][1] > times[1][1] ? times[0][0] : times[1][0];
  }
  out.push({ tipo: 'evento', vlr: id, nome, fimEvento, diaFinal, campeao, ok: !!fimEvento && !!diaFinal && Math.abs(Date.parse(fimEvento) - Date.parse(diaFinal)) <= 86400000 && !!campeao });
}
console.log(JSON.stringify(out, null, 1));
