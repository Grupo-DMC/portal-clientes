import "server-only";
import { fuenteDatos } from "@/lib/modo";
import { reposDemo } from "./demo/repos";
import { reposSql } from "./sql";
import type { ReposApp } from "./repos";
import { ahoraChile, hoyChile } from "./sql/tiempo";

// Punto único de acceso a los datos. Las pantallas, Server Actions y Route
// Handlers piden getRepos(); qué implementación responde lo decide DATA_SOURCE
// (lib/modo.ts). Para conectar SQL Server se agrega lib/datos/sql/ con las
// mismas interfaces y se elige aquí: nada más cambia.

let cache: ReposApp | null = null;

export function getRepos(): ReposApp {
  const fuente = fuenteDatos(); // lanza con un mensaje claro si la configuración no es válida
  cache ??= fuente === "demo" ? reposDemo() : reposSql();
  return cache;
}

export type { Repos, ReposApp } from "./repos";

/** «Hoy» del sistema como "AAAA-MM-DD": DEMO_HOY en el demo (25-11-2026 por defecto). */
export async function hoySistema(): Promise<string> {
  if (fuenteDatos() === "sql") return hoyChile();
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
  if (fuenteDatos() === "sql") return ahoraChile();
  const { almacen } = await import("./demo/almacen");
  const { aFechaHora } = await import("./reglas/fechas");
  return aFechaHora(almacen().ahora);
}
