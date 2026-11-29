import "server-only";
import { env } from "@/lib/env";

// De dónde salen los datos de la app.
//
//   DATA_SOURCE=demo  → datos demo del prototipo, en memoria del servidor.
//                       En demo se entra con cualquier contraseña, así que
//                       además exige DEMO_PERMITIDO=true: sin ella la app no
//                       arranca (instrumentation.ts) ni atiende (layouts y API).
//   DATA_SOURCE=sql   → DMC_Core. Todavía no tiene implementación en la capa
//                       nueva (lib/datos): se agrega en la etapa de datos.
//
// No hay valor por defecto: si falta, el error dice qué poner.

export type FuenteDatos = "demo" | "sql";

export class ConfiguracionInvalida extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "ConfiguracionInvalida";
  }
}

/** Revisa la configuración y devuelve la fuente. Lanza ConfiguracionInvalida con un mensaje claro. */
export function fuenteDatos(): FuenteDatos {
  const valor = env("DATA_SOURCE")?.toLowerCase();
  if (valor === "demo") {
    if (env("DEMO_PERMITIDO")?.toLowerCase() !== "true") {
      throw new ConfiguracionInvalida(
        "DATA_SOURCE=demo necesita además DEMO_PERMITIDO=true. El modo demo deja entrar con cualquier contraseña: " +
          "actívalo solo en tu máquina o en un preview de demostración, nunca con datos reales."
      );
    }
    return "demo";
  }
  if (valor === "sql") {
    throw new ConfiguracionInvalida(
      "DATA_SOURCE=sql todavía no está disponible: la implementación de SQL Server de la capa de datos se agrega en la etapa de datos. Usa DATA_SOURCE=demo con DEMO_PERMITIDO=true."
    );
  }
  throw new ConfiguracionInvalida(
    `Falta DATA_SOURCE (o tiene un valor inválido: «${valor ?? ""}»). En esta etapa usa DATA_SOURCE=demo con DEMO_PERMITIDO=true. Ver .env.example.`
  );
}

/** true si la configuración es válida y la fuente es demo (no lanza). */
export function esDemo(): boolean {
  try {
    return fuenteDatos() === "demo";
  } catch {
    return false;
  }
}

/** El error de configuración, o null si está todo bien. Para mostrarlo en pantalla. */
export function errorDeConfiguracion(): string | null {
  try {
    fuenteDatos();
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}
