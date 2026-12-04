import type { EstadoProblema, Problema } from "@/lib/datos/contratos/modulos";
import { deTexto, dmy, hhmm } from "@/lib/datos/reglas/fechas";
import { diasDesde } from "../comun";

// Tramos, estados y cálculos de «Tiendas con problemas» (prototipo: PB_TRAMOS,
// PB_ESTL, pbDias, pbTramo y pbColor).

export const TRAMOS: [string, number, number, string][] = [
  ["Hasta 7 días", 0, 7, "#F0BDBD"],
  ["8 a 15 días", 8, 15, "#E28A89"],
  ["16 a 30 días", 16, 30, "#D0524F"],
  ["31 a 60 días", 31, 60, "#A82A24"],
  ["Más de 60 días", 61, Infinity, "#6B1414"],
];

export const ESTADOS: Record<EstadoProblema, string> = { abierto: "Abierto", agendado: "Agendado", repuesto: "Espera repuesto", resuelto: "Resuelto" };

export const abierto = (p: Problema) => p.estado !== "resuelto";

const positivo = (n: number) => (Number.isFinite(n) ? Math.max(0, n) : 0);
/** Días sin cerrar; en uno resuelto, los que tardó. */
export const dias = (p: Problema, hoy: string) => positivo(diasDesde(p.fecha, abierto(p) ? hoy : (p.resueltoEn ?? p.fecha)));
export const tramoDe = (d: number) => Math.max(0, TRAMOS.findIndex(([, a, b]) => d >= a && d <= b));
export const color = (p: Problema, hoy: string) => (abierto(p) ? TRAMOS[tramoDe(dias(p, hoy))][3] : "var(--green)");

export const fechaTxt = (iso: string) => dmy(deTexto(iso));
export function fechaHoraTxt(iso: string): string {
  const f = deTexto(iso);
  return `${dmy(f)} ${hhmm(f.getHours() * 60 + f.getMinutes())}`;
}
