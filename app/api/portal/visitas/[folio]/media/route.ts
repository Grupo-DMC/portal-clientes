import { getRepos } from "@/lib/datos";
import { nombreLocal } from "@/lib/datos/reglas/texto";
import { dispositionAdjunto, nombreZipMultimedia } from "@/lib/acta/nombres";
import { log } from "@/lib/log";
import { contextoApiCliente, respuestaNoEncontrada } from "@/lib/server/apiCliente";
import { zipEnStreaming, type EntradaZip } from "@/lib/zip/stream";
import { entradaFija, entradasMedia } from "../../../../visitaZip";
import { pdfActaPortal } from "../../armarActa";

// GET /api/portal/visitas/:folio/media?tipo=fotos|videos|todo — «Descargar todas las
// fotos / todos los videos» (prototipo: GET /portal/visitas/{folio}/media.zip?tipo=)
// y «Todo en un ZIP»: el acta en PDF (si la visita está completada y la cuenta tiene
// el permiso «pdf») más las fotos y los videos en sus carpetas. Solo el material
// para el cliente, en streaming (lib/zip/stream.ts). En el demo las fotos son
// imágenes de muestra y cada video es un aviso de texto.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const sinCache = { "Cache-Control": "no-store" };

export async function GET(req: Request, { params }: { params: Promise<{ folio: string }> }) {
  const auth = await contextoApiCliente("vis");
  if ("rechazo" in auth) return auth.rechazo;
  const { ctx } = auth;
  const folio = decodeURIComponent((await params).folio);
  const tipo = new URL(req.url).searchParams.get("tipo");
  if (tipo !== "fotos" && tipo !== "videos" && tipo !== "todo") return new Response("tipo debe ser fotos, videos o todo.", { status: 400, headers: sinCache });

  try {
    const repos = getRepos();
    const v = await repos.visitas.detalleVisita(ctx, folio);
    if (!v) return respuestaNoEncontrada();
    const [s, cliente] = await Promise.all([repos.sucursales.detalleSucursal(ctx, v.sucursalId), repos.clientes.obtenerCliente(ctx)]);
    if (!s || !cliente) return respuestaNoEncontrada();
    const local = nombreLocal(s.nombre, cliente.marcas);
    const datos = { folio: v.folio, sucursal: local, cliente: cliente.razonSocial || cliente.nombre };

    let entradas: EntradaZip[];
    let nombre: string;
    let cambio: string;
    if (tipo === "todo") {
      const conActa = v.estado === "completada" && ctx.permisos.includes("pdf");
      const acta = conActa ? await pdfActaPortal(ctx, v, s, cliente, local) : null;
      entradas = [
        ...(acta ? [entradaFija(acta.nombre, acta.pdf)] : []),
        ...(await entradasMedia(ctx, v, local, "fotos", "Fotos/")),
        ...(await entradasMedia(ctx, v, local, "videos", "Videos/")),
      ];
      if (!entradas.length) return respuestaNoEncontrada("La visita no tiene archivos para descargar.");
      nombre = nombreZipMultimedia(datos).replace(/^Multimedia/, acta ? "Acta y multimedia" : "Multimedia");
      cambio = `descargaste ${acta ? "el acta y " : ""}los archivos de la visita <b>${v.folio}</b>`;
    } else {
      entradas = await entradasMedia(ctx, v, local, tipo);
      if (!entradas.length) return respuestaNoEncontrada(tipo === "fotos" ? "La visita no tiene fotos." : "La visita no tiene videos.");
      nombre = nombreZipMultimedia(datos).replace(/^Multimedia/, tipo === "fotos" ? "Fotos" : "Videos");
      cambio = `descargaste ${tipo === "fotos" ? "las fotos" : "los videos"} de la visita <b>${v.folio}</b>`;
    }

    const cuerpo = zipEnStreaming(entradas, (err, n) => log.error("api.portal.media", { err, usuarioId: ctx.cuentaId, aviso: `falló ${n}` }));
    await repos.notificaciones.registrarCambio(ctx, cambio, `/portal/visitas/${encodeURIComponent(v.folio)}`).catch(() => {});
    return new Response(cuerpo, {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": dispositionAdjunto(nombre),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    log.error("api.portal.media", { err, usuarioId: ctx.cuentaId });
    return new Response("No se pudo armar el ZIP.", { status: 500, headers: sinCache });
  }
}
