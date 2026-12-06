// Nomes oficiais dos callouts em pt-BR (valorant-api, ?language=pt-BR), usados por gerar-runtime.mjs.
// A tabela (scripts/mapas/nomes-pt-BR.json) é por MAPA: o mesmo nome em inglês muda conforme o mapa
// (ex.: "Mid Bottom" = "Meio Baixo" na Ascent, "Meio Churros" na Sunset, "Meio Flor" na Corrode).

/**
 * Monta o nome pt-BR a partir de superRegionName + regionName da API em pt-BR. Quando o super começa
 * com preposição (no/na/em/do/da, ex.: "no Lado Atacante"), inverte: "Surgimento no Lado Atacante".
 */
export function montarNomePt(superRegion, region) {
  const s = String(superRegion ?? '').replace(/\s+/g, ' ').trim();
  const r = String(region ?? '').replace(/\s+/g, ' ').trim();
  if (!s) return r;
  if (!r) return s;
  return /^(no|na|em|do|da)\s/i.test(s) ? `${r} ${s}` : `${s} ${r}`;
}

const norm = (s) => String(s).toLowerCase().replace(/\s+/g, ' ').trim();

/** Nome pt-BR do callout `nomeEn` no mapa `mapa`, ou undefined se a tabela não tem (chave = mapa + nome em inglês, sem diferenciar maiúsculas). */
export function buscarNomePt(tabela, mapa, nomeEn) {
  const mapas = tabela?.mapas ?? {};
  const chaveMapa = Object.keys(mapas).find((m) => norm(m) === norm(mapa));
  if (!chaveMapa) return undefined;
  const nomes = mapas[chaveMapa];
  const chave = Object.keys(nomes).find((n) => norm(n) === norm(nomeEn));
  return chave && nomes[chave] ? nomes[chave] : undefined;
}

/** Como buscarNomePt, mas sem tradução conhecida devolve o próprio nome em inglês (fallback). */
export function nomePtBR(tabela, mapa, nomeEn) {
  return buscarNomePt(tabela, mapa, nomeEn) ?? nomeEn;
}
