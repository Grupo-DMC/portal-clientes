// Fechas como texto de hora local (sin zona): "2026-11-25" y "2026-11-25T08:45:00".
// Funciones puras: sirven en el servidor y en el navegador y dan lo mismo en ambos.

export const MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
export const MESES_L = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
export const DIAS_L = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
export const DIA_MS = 864e5;

const pad = (n: number) => String(n).padStart(2, "0");

/** Date local → "AAAA-MM-DDTHH:mm:ss". */
export const aFechaHora = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;

/** Date local → "AAAA-MM-DD". */
export const aFecha = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** "AAAA-MM-DD[THH:mm[:ss]]" → Date en hora local. */
export function deTexto(s: string): Date {
  const [f, h = "00:00:00"] = s.split("T");
  const [y, m, d] = f.split("-").map(Number);
  const [hh, mi, ss = 0] = h.split(":").map(Number);
  return new Date(y, m - 1, d, hh, mi, ss);
}

/** 25/11/2026 */
export const dmy = (d: Date) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
/** 25 de noviembre de 2026 */
export const fechaLarga = (d: Date) => `${d.getDate()} de ${MESES_L[d.getMonth()]} de ${d.getFullYear()}`;
/** 540 → 09:00 */
export const hhmm = (m: number) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;

/** Días enteros entre una fecha y «hoy». */
export const diasDesde = (d: Date | null, hoy: Date) => (d ? Math.round((+hoy - +d) / DIA_MS) : null);
export const hace = (n: number) => (n === 0 ? "hoy" : n === 1 ? "ayer" : `hace ${n.toLocaleString("es-CL")} días`);
