export interface TabelaNomesPt {
  mapas: Record<string, Record<string, string>>;
}
export function montarNomePt(superRegion: string, region: string): string;
export function nomePtBR(tabela: TabelaNomesPt, mapa: string, nomeEn: string): string;
export function buscarNomePt(tabela: TabelaNomesPt, mapa: string, nomeEn: string): string | undefined;
