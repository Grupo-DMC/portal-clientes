import { getRepos } from "@/lib/datos";
import { log } from "@/lib/log";
import { contextoApiPanel, respuestaNoEncontrada } from "@/lib/server/apiPanel";

// GET /api/panel/visitas/:folio/evidencia — qué fotos y videos tiene la visita (ids y
// nombres, solo el material para el cliente); cada archivo se pide en …/archivo/:id.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const sinCache = { "Cache-Control": "no-store" };

export async function GET(_req: Request, { params }: { params: Promise<{ folio: string }> }) {
  const auth = await contextoApiPanel();
  if ("rechazo" in auth) return auth.rechazo;
  const { ctx } = auth;
  try {
    const v = await getRepos().visitas.detalleVisitaAdm(ctx, decodeURIComponent((await params).folio));
    if (!v) return respuestaNoEncontrada("No encontramos esa visita.");
    return Response.json({ evidencia: v.evidencia }, { headers: sinCache });
  } catch (err) {
    log.error("api.panel.evidencia", { err, usuarioId: ctx.cuentaId });
    return new Response("No se pudo leer la evidencia.", { status: 500, headers: sinCache });
  }
}
