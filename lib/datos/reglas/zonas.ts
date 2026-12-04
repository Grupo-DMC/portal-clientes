// Filtros por varias regiones y comunas (Visitas del portal y del panel): la lista
// de comunas sigue a las regiones elegidas; sin región elegida salen todas.

export interface Zona {
  region: string;
  comuna: string;
}

const SIN_REGION = "Sin región";
/** "", "—" o null: dato desconocido, no se ofrece como opción. */
const dato = (t: string | null | undefined) => (t && t !== "—" ? t : "");
const orden = (a: string, b: string) => a.localeCompare(b, "es");

/** Selección guardada en el navegador; acepta la forma anterior (un texto, "" = sin filtro). */
export function aLista(v: unknown): string[] {
  const l: unknown[] = Array.isArray(v) ? v : [v];
  return [...new Set(l.filter((x): x is string => typeof x === "string" && x !== ""))];
}

export function opcionesRegion(zonas: readonly Zona[]) {
  return [...new Set(zonas.map((z) => dato(z.region)).filter(Boolean))].sort(orden).map((r) => ({ valor: r, texto: r }));
}

/** Comunas de las regiones elegidas (todas si no hay ninguna), con encabezado de región cuando hay más de una. */
export function opcionesComuna(zonas: readonly Zona[], regiones: readonly string[]) {
  const m = new Map<string, string>();
  for (const z of zonas) {
    const comuna = dato(z.comuna);
    if (comuna && !m.has(comuna) && (!regiones.length || regiones.includes(z.region))) m.set(comuna, dato(z.region) || SIN_REGION);
  }
  const varias = new Set(m.values()).size > 1;
  return [...m]
    .sort(([c1, r1], [c2, r2]) => Number(r1 === SIN_REGION) - Number(r2 === SIN_REGION) || orden(r1, r2) || orden(c1, c2))
    .map(([comuna, region]) => ({ valor: comuna, texto: comuna, grupo: varias ? region : undefined }));
}

/** Las comunas elegidas que siguen existiendo con esas regiones: al quitar una región salen las suyas. */
export function comunasVigentes(zonas: readonly Zona[], regiones: readonly string[], comunas: readonly string[]): string[] {
  const hay = new Set(opcionesComuna(zonas, regiones).map((o) => o.valor));
  return comunas.filter((c) => hay.has(c));
}

/** ¿El local cae en alguna de las regiones y en alguna de las comunas elegidas? Una lista vacía no filtra. */
export function enZonas(z: Zona | undefined, regiones: readonly string[], comunas: readonly string[]): boolean {
  return (!regiones.length || (!!z && regiones.includes(z.region))) && (!comunas.length || (!!z && comunas.includes(z.comuna)));
}
