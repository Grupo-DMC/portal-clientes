import "server-only";
import { usandoDemo } from "@/lib/datos";

// Parámetro de prueba `?mock=` para ver cómo se comporta una pantalla con datos
// vacíos, incompletos o con la API caída, sin tocar la base de datos. Solo
// existe con datos demo o fuera de producción: en producción con datos reales
// se ignora.
//
//   ?mock=vacio       todo llega vacío (arrays vacíos, null, 404)
//   ?mock=incompleto  registros sin sucursal, sin fecha, sin monto, sin folio, con estados desconocidos
//   ?mock=error       la API responde con error
//   ?mock=lento       igual que con datos, pero tarda 2,5 s (para ver el «Cargando…»)

export type ModoPrueba = "vacio" | "incompleto" | "error" | "lento";
const MODOS: ModoPrueba[] = ["vacio", "incompleto", "error", "lento"];

export function pruebaPermitida(): boolean {
  try {
    return usandoDemo() || process.env.NODE_ENV !== "production";
  } catch {
    return process.env.NODE_ENV !== "production";
  }
}

export function modoPrueba(v: unknown): ModoPrueba | null {
  if (!pruebaPermitida()) return null;
  const x = Array.isArray(v) ? v[0] : v;
  return MODOS.includes(x as ModoPrueba) ? (x as ModoPrueba) : null;
}

export class ErrorDePrueba extends Error {
  constructor() {
    super("Error simulado con ?mock=error");
    this.name = "ErrorDePrueba";
  }
}

export const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));
