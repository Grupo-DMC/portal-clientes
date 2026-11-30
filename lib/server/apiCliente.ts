import "server-only";
import type { Contexto, Permiso } from "@/lib/datos/contratos/comun";
import { obtenerContexto } from "@/lib/server/contexto";

// Autorización de los Route Handlers del portal cliente (descargas). El
// cliente y el alcance salen SIEMPRE de la sesión; la capa de datos filtra.
// Sin sesión: 401. Sin el permiso del rol: 403. El admin entra solo en la vista cliente.

const sinCache = { "Cache-Control": "no-store" };

export async function contextoApiCliente(...permisos: Permiso[]): Promise<{ ctx: Contexto } | { rechazo: Response }> {
  const ctx = await obtenerContexto();
  if (!ctx || (ctx.tipo === "admin" && !ctx.vistaCliente)) return { rechazo: new Response("No autorizado", { status: 401, headers: sinCache }) };
  if (permisos.some((p) => !ctx.permisos.includes(p))) return { rechazo: new Response("Tu cuenta no tiene permiso para esta descarga.", { status: 403, headers: sinCache }) };
  return { ctx };
}

export const respuestaNoEncontrada = (texto = "No encontrada") => new Response(texto, { status: 404, headers: sinCache });
