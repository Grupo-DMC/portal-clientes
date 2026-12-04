// Las 16 regiones de Chile, de norte a sur, como las escribe sys_tecnicos en
// clientes.sucursal y clientes.mall (sys_tecnicos/lib/ui/regiones.ts › REGIONES).
// En la base conviven además nombres cortos («Araucanía», «O'Higgins»…): el catálogo
// del panel suma los que aparezcan en los datos, junto a su región.
export const REGIONES_CHILE = [
  "Arica y Parinacota",
  "Tarapacá",
  "Antofagasta",
  "Atacama",
  "Coquimbo",
  "Valparaíso",
  "Metropolitana",
  "Libertador General Bernardo O'Higgins",
  "Maule",
  "Ñuble",
  "Biobío",
  "La Araucanía",
  "Los Ríos",
  "Los Lagos",
  "Aysén del General Carlos Ibáñez del Campo",
  "Magallanes y de la Antártica Chilena",
] as const;

/** Nombre corto de cada región (mismo orden), para reconocer las variantes de la base. */
const CORTAS = ["Arica y Parinacota", "Tarapacá", "Antofagasta", "Atacama", "Coquimbo", "Valparaíso", "Metropolitana", "O'Higgins", "Maule", "Ñuble", "Biobío", "Araucanía", "Los Ríos", "Los Lagos", "Aysén", "Magallanes"];

const clave = (r: string) =>
  r
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/^region (de |del )?/, "")
    .trim();

/** Posición (norte a sur) de una región escrita en cualquiera de sus formas; 99 si no se reconoce. */
function orden(r: string): number {
  const k = clave(r);
  const i = REGIONES_CHILE.findIndex((x, j) => clave(x) === k || clave(CORTAS[j]) === k || (k.length > 4 && clave(x).includes(k)));
  return i < 0 ? 99 : i;
}

/** Catálogo completo de regiones más las variantes que ya están en los datos, de norte a sur y sin repetir. */
export function catalogoRegiones(enDatos: readonly (string | null | undefined)[]): string[] {
  const todas = new Set<string>(REGIONES_CHILE);
  for (const r of enDatos) {
    const t = String(r ?? "").trim();
    if (t) todas.add(t);
  }
  return [...todas].sort((a, b) => orden(a) - orden(b) || a.localeCompare(b, "es"));
}
