import { MAX_ACTAS_ZIP } from "@/components/panel/visitas/limites";
import { dispositionAdjunto } from "@/lib/acta/nombres";
import { getRepos, hoySistema } from "@/lib/datos";
import { log } from "@/lib/log";
import { contextoApiPanel, respuestaNoEncontrada } from "@/lib/server/apiPanel";
import { zipEnStreaming } from "@/lib/zip/stream";
import { datosDe, fuentesAdm, pdfActa } from "../armarActa";

// GET /api/panel/visitas/actas?folios=V-…,V-… — «Actas de las completadas (ZIP)»
// de la lista filtrada: un PDF por visita, armado a medida que se descarga.
// Solo equipo DMC; hasta MAX_ACTAS_ZIP visitas.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const sinCache = { "Cache-Control": "no-store" };

export async function GET(req: Request) {
  const auth = await contextoApiPanel();
  if ("rechazo" in auth) return auth.rechazo;
  const { ctx } = auth;
  const pedidos = [...new Set((new URL(req.url).searchParams.get("folios") ?? "").split(",").map((f) => f.trim()).filter((f) => /^V-\d{4}-\d{3,6}$/.test(f)))];
  if (!pedidos.length) return new Response("Indica los folios de las visitas.", { status: 400, headers: sinCache });
  if (pedidos.length > MAX_ACTAS_ZIP) return new Response(`El ZIP admite hasta ${MAX_ACTAS_ZIP} actas. Filtra la lista y vuelve a intentarlo.`, { status: 413, headers: sinCache });

  try {
    const repos = getRepos();
    const [todas, fuentes, hoy] = await Promise.all([repos.visitas.listarVisitasAdm(ctx), fuentesAdm(ctx), hoySistema()]);
    const quiero = new Set(pedidos);
    const visitas = todas.filter((v) => quiero.has(v.folio) && v.estado === "completada" && datosDe(v, fuentes));
    if (!visitas.length) return respuestaNoEncontrada("No hay visitas completadas en esta lista.");

    const entradas = visitas.map((v) => {
      const x = datosDe(v, fuentes)!;
      return {
        nombre: `${v.folio} - ${x.nombre.cliente} - ${x.local}`.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").slice(0, 150).trim() + ".pdf",
        trozos: async function* () {
          const detalle = await repos.visitas.detalleVisitaAdm(ctx, v.folio);
          if (!detalle) throw new Error(`La visita ${v.folio} dejó de estar disponible.`);
          yield (await pdfActa(ctx, detalle, fuentes)).pdf;
        },
      };
    });
    const cuerpo = zipEnStreaming(entradas, (err, n) => log.error("api.panel.actas", { err, usuarioId: ctx.cuentaId, aviso: `falló ${n}` }));
    const n = visitas.length;
    await repos.notificaciones.registrarCambio(ctx, `descargaste ${n} ${n === 1 ? "acta" : "actas"} en ZIP`, "/panel/visitas").catch(() => {});
    return new Response(cuerpo, {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": dispositionAdjunto(`Actas de visitas ${hoy.split("-").reverse().join("-")}.zip`),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    log.error("api.panel.actas", { err, usuarioId: ctx.cuentaId });
    return new Response("No se pudo armar el ZIP.", { status: 500, headers: sinCache });
  }
}
