// Anterior/siguiente del detalle de una visita (prototipo: vdNav). Quien abre
// el detalle deja aquí la lista sobre la que se navega: Visitas, la lista
// filtrada; Mis sucursales, las visitas de esa sucursal. Si el folio no está en
// la lista guardada, el detalle usa todas las visitas, de la más reciente a la más antigua.

const CLAVE = "dmc-portal-visitas-nav";

export function guardarNavVisitas(folios: string[]): void {
  try {
    sessionStorage.setItem(CLAVE, JSON.stringify(folios));
  } catch {}
}

export function leerNavVisitas(): string[] | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(CLAVE) || "null");
    return Array.isArray(v) && v.every((x) => typeof x === "string") ? v : null;
  } catch {
    return null;
  }
}
