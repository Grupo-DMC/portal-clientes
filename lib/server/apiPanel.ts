import "server-only";
import type { Contexto } from "@/lib/datos/contratos/comun";
import { obtenerContexto } from "@/lib/server/contexto";

// Autorización de los Route Handlers del panel (descargas de la administración).
// Exige una cuenta del equipo DMC fuera de la vista cliente; la capa de datos lo
// vuelve a comprobar. Sin sesión: 401. Con sesión que no es del panel: 403.

const sinCache = { "Cache-Control": "no-store" };

export async function contextoApiPanel(): Promise<{ ctx: Contexto } | { rechazo: Response }> {
  const ctx = await obtenerContexto();
  if (!ctx) return { rechazo: new Response("No autorizado", { status: 401, headers: sinCache }) };
  if (ctx.tipo !== "admin" || ctx.vistaCliente) return { rechazo: new Response("Esta descarga es solo para el panel de administración.", { status: 403, headers: sinCache }) };
  return { ctx };
}

export { respuestaNoEncontrada } from "@/lib/server/apiCliente";
