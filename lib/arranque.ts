import { describirDestinoSql, getSqlConfig } from "@/lib/db/config";
import { getPool } from "@/lib/db/pool";
import { enProduccion, env } from "@/lib/env";
import { log } from "@/lib/log";
import { fuenteDatos } from "@/lib/modo";

// Validación al arrancar el servidor (la llama instrumentation.ts una vez por
// instancia). Lo que falta en la configuración se ve aquí, con un mensaje
// claro, y no como una pantalla vacía en la primera petición.
//
// - Una variable obligatoria ausente o inválida: el arranque FALLA.
// - DATA_SOURCE=demo sin DEMO_PERMITIDO=true: el arranque FALLA (lib/modo.ts).
// - En demo no se exige ni se abre SQL Server.
// - Con SQL, la base caída solo se registra: /api/salud lo informa.

export async function validarArranque(): Promise<void> {
  if (enProduccion) {
    const secreto = env("SESSION_SECRET");
    if (!secreto || secreto.length < 32) {
      throw new Error("Falta SESSION_SECRET (mínimo 32 caracteres). Genéralo con `npm run secreto`.");
    }
  }

  const fuente = fuenteDatos();
  if (fuente === "demo") {
    log.warn("arranque", { datos: "demo", aviso: "Modo demo: se entra con cualquier contraseña. No usar con datos reales." });
    return;
  }

  getSqlConfig();
  log.info("arranque", { destino: describirDestinoSql() });
  getPool()
    .then(() => log.info("arranque", { bd: "conectada", destino: describirDestinoSql() }))
    .catch((err) => log.error("arranque: no se pudo conectar a SQL Server", { destino: describirDestinoSql(), err }));
}
