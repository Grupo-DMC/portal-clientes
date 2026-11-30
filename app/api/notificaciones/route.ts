import { getRepos } from "@/lib/datos";
import { log } from "@/lib/log";
import { obtenerContexto } from "@/lib/server/contexto";
import { esperar, modoPrueba } from "@/lib/server/prueba";

// GET /api/notificaciones — la campana (prototipo: GET /portal/notificaciones y
// GET /admin/notificaciones). El modo sale de la sesión: el admin fuera de la
// vista cliente recibe los avisos de la administración; el resto, los de su
// empresa. `?modo=` es lo que espera el navegador: si no calza con la sesión
// (p. ej. se cambió de vista en otra pestaña) responde 409 y la campana se
// queda vacía en vez de mostrar la lista del otro modo.
// `?mock=vacio|error|lento` (solo demo o desarrollo) para probar la campana.

export const dynamic = "force-dynamic";
const sinCache = { "Cache-Control": "no-store" };

export async function GET(req: Request) {
  const url = new URL(req.url);
  const ctx = await obtenerContexto();
  if (!ctx) return Response.json({ error: "Tu sesión terminó." }, { status: 401, headers: sinCache });
  const modo = ctx.tipo === "admin" && !ctx.vistaCliente ? "admin" : "cliente";
  const pedido = url.searchParams.get("modo");
  if (pedido && pedido !== modo) return Response.json({ error: "La vista cambió." }, { status: 409, headers: sinCache });

  const mock = modoPrueba(url.searchParams.get("mock"));
  if (mock === "error") return Response.json({ error: "Error simulado" }, { status: 503, headers: sinCache });
  if (mock === "lento") await esperar(2500);
  try {
    const b = await getRepos().notificaciones.bandeja(ctx);
    return Response.json(mock === "vacio" ? { ...b, lista: [] } : b, { headers: sinCache });
  } catch (e) {
    log.error("GET /api/notificaciones", { usuarioId: ctx.cuentaId, err: e });
    return Response.json({ error: "No pudimos cargar las notificaciones." }, { status: 500, headers: sinCache });
  }
}
