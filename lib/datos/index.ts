import "server-only";
import { fuenteDatos } from "@/lib/modo";
import { reposDemo } from "./demo/repos";
import type { Repos } from "./repos";

// Punto único de acceso a los datos. Las pantallas, Server Actions y Route
// Handlers piden getRepos(); qué implementación responde lo decide DATA_SOURCE
// (lib/modo.ts). Para conectar SQL Server se agrega lib/datos/sql/ con las
// mismas interfaces y se elige aquí: nada más cambia.

let cache: Repos | null = null;

export function getRepos(): Repos {
  const fuente = fuenteDatos(); // lanza con un mensaje claro si la configuración no es válida
  if (fuente !== "demo") throw new Error("Solo existe la implementación demo en esta etapa.");
  cache ??= reposDemo();
  return cache;
}

export type { Repos } from "./repos";

/** «Hoy» del sistema como "AAAA-MM-DD": DEMO_HOY en el demo (25-11-2026 por defecto). */
export async function hoySistema(): Promise<string> {
  const { almacen } = await import("./demo/almacen");
  const { aFecha } = await import("./reglas/fechas");
  return aFecha(almacen().hoy);
}

/** ¿Se están usando los datos demo? (para la etiqueta «Datos demo»). */
export function usandoDemo(): boolean {
  return fuenteDatos() === "demo";
}

/** Corte de los datos de tickets como "AAAA-MM-DDTHH:mm:ss" (demo: 25-11 08:45). El plazo de 48 h se cuenta hasta aquí. */
export async function ahoraTickets(): Promise<string> {
  const { almacen } = await import("./demo/almacen");
  const { aFechaHora } = await import("./reglas/fechas");
  return aFechaHora(almacen().ahora);
}
