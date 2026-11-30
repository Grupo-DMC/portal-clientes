// RUT chileno: dígito verificador, formato y enmascarado (mismas funciones del prototipo).
// Sin dependencias de servidor: lo usan también los formularios del navegador.

/** Dígito verificador de un cuerpo numérico. */
export function rutDv(cuerpo: number | string): string {
  let s = 0;
  let m = 2;
  for (const d of String(cuerpo).split("").reverse()) {
    s += Number(d) * m;
    m = m === 7 ? 2 : m + 1;
  }
  const r = 11 - (s % 11);
  return r === 11 ? "0" : r === 10 ? "K" : String(r);
}

/** Deja solo dígitos y K. */
export const rutLimpio = (t: string) => String(t).toUpperCase().replace(/[^0-9K]/g, "");

/** 16842123 → 16.842.123-1 (calcula el DV). */
export const rutFormato = (cuerpo: number | string) =>
  `${String(cuerpo).replace(/\B(?=(\d{3})+(?!\d))/g, ".")}-${rutDv(cuerpo)}`;

/** ¿El RUT escrito tiene 8 o 9 caracteres y su DV calza? */
export function rutValido(t: string): boolean {
  const r = rutLimpio(t);
  if (r.length < 8 || r.length > 9) return false;
  const cuerpo = r.slice(0, -1);
  return /^\d+$/.test(cuerpo) && rutDv(cuerpo) === r.slice(-1);
}

/** Normaliza lo escrito a 16.842.123-1 (o null si no es válido). */
export function rutNormalizado(t: string): string | null {
  if (!rutValido(t)) return null;
  const r = rutLimpio(t);
  return rutFormato(r.slice(0, -1));
}

/** 16.842.123-1 → 16.842.***-1. Lo aplica la capa de datos, nunca el componente. */
export const rutEnmascarado = (rut: string) => rut.replace(/^(\d+\.\d{3})\.\d{3}/, "$1.***");

/** RUT de un tercero tal como debe salir según el contexto. */
export function rutParaMostrar(rut: { completo?: string | null; enmascarado: string }, rutCompleto: boolean): string {
  if (rutCompleto && rut.completo) return rut.completo;
  return rut.completo ? rutEnmascarado(rut.completo) : rut.enmascarado;
}
