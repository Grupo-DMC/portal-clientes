import { dispositionAdjunto } from "@/lib/acta/nombres";
import { getRepos } from "@/lib/datos";
import { log } from "@/lib/log";
import { contextoApiPanel, respuestaNoEncontrada } from "@/lib/server/apiPanel";
import { fuentesAdm, pdfActa } from "../../armarActa";

// GET /api/panel/visitas/:folio/acta — «Descargar acta» del panel de una visita
// (prototipo: GET /admin/visitas/{folio}/acta.pdf). Solo equipo DMC.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const sinCache = { "Cache-Control": "no-store" };

export async function GET(_req: Request, { params }: { params: Promise<{ folio: string }> }) {
  const auth = await contextoApiPanel();
  if ("rechazo" in auth) return auth.rechazo;
  const { ctx } = auth;
  const folio = decodeURIComponent((await params).folio);

  try {
    const repos = getRepos();
    const v = await repos.visitas.detalleVisitaAdm(ctx, folio);
    if (!v) return respuestaNoEncontrada("No encontramos esa visita.");
    if (v.estado !== "completada") return new Response("El acta existe cuando la visita está completada.", { status: 409, headers: sinCache });
    const { pdf, nombre } = await pdfActa(ctx, v, await fuentesAdm(ctx));
    // «Mis cambios». Si falla, la descarga sigue.
    await repos.notificaciones.registrarCambio(ctx, `descargaste el acta <b>${v.folio}</b>`, `/panel/visitas?folio=${encodeURIComponent(v.folio)}`).catch(() => {});
    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Length": String(pdf.length),
        "Content-Disposition": dispositionAdjunto(nombre),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    log.error("api.panel.acta", { err, usuarioId: ctx.cuentaId });
    return new Response("No se pudo generar el PDF.", { status: 500, headers: sinCache });
  }
}
