import { getRepos } from "@/lib/datos";
import { nombreLocal } from "@/lib/datos/reglas/texto";
import { dispositionAdjunto } from "@/lib/acta/nombres";
import { log } from "@/lib/log";
import { contextoApiCliente, respuestaNoEncontrada } from "@/lib/server/apiCliente";
import { pdfActaPortal } from "../../armarActa";

// GET /api/portal/visitas/:folio/acta — «Acta en PDF» (prototipo: GET
// /portal/visitas/{folio}/acta.pdf). Mismo generador que sys_tecnicos. Solo una
// visita del cliente y del alcance de la sesión (otra responde 404) y solo con
// el permiso «Descargar actas en PDF». En el demo las fotos y la firma son de muestra.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ folio: string }> }) {
  const auth = await contextoApiCliente("vis", "pdf");
  if ("rechazo" in auth) return auth.rechazo;
  const { ctx } = auth;
  const folio = decodeURIComponent((await params).folio);

  try {
    const repos = getRepos();
    const v = await repos.visitas.detalleVisita(ctx, folio);
    if (!v) return respuestaNoEncontrada();
    if (v.estado !== "completada") return new Response("El acta todavía no está cerrada.", { status: 409, headers: { "Cache-Control": "no-store" } });
    const [s, cliente] = await Promise.all([repos.sucursales.detalleSucursal(ctx, v.sucursalId), repos.clientes.obtenerCliente(ctx)]);
    if (!s || !cliente) return respuestaNoEncontrada();
    const { pdf, nombre } = await pdfActaPortal(ctx, v, s, cliente, nombreLocal(s.nombre, cliente.marcas));
    // «Mis cambios»: descargaste el acta (prototipo: ntMine). Si falla, la descarga sigue.
    await repos.notificaciones.registrarCambio(ctx, `descargaste el acta <b>${v.folio}</b>`, `/portal/visitas/${encodeURIComponent(v.folio)}`).catch(() => {});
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
    log.error("api.portal.acta", { err, usuarioId: ctx.cuentaId });
    return new Response("No se pudo generar el PDF.", { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
