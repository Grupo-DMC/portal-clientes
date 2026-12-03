import { dispositionAdjunto, nombreZipMultimedia } from "@/lib/acta/nombres";
import { getRepos } from "@/lib/datos";
import { log } from "@/lib/log";
import { contextoApiPanel, respuestaNoEncontrada } from "@/lib/server/apiPanel";
import { zipEnStreaming, type EntradaZip } from "@/lib/zip/stream";
import { entradaFija, entradasMedia } from "../../../../visitaZip";
import { ctxDeVisita, datosDe, fuentesAdm, pdfActa } from "../../armarActa";

// GET /api/panel/visitas/:folio/media?tipo=fotos|videos|todo — fotos o videos de una
// visita en un ZIP, o «todo junto» (el acta en PDF si la visita está completada,
// más las fotos y los videos en sus carpetas), para el panel (la ruta del portal no
// atiende al admin). Igual que el portal: solo el material para el cliente; en el
// demo, imágenes de muestra y cada video es un aviso de texto.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const sinCache = { "Cache-Control": "no-store" };

export async function GET(req: Request, { params }: { params: Promise<{ folio: string }> }) {
  const auth = await contextoApiPanel();
  if ("rechazo" in auth) return auth.rechazo;
  const { ctx } = auth;
  const folio = decodeURIComponent((await params).folio);
  const tipo = new URL(req.url).searchParams.get("tipo");
  if (tipo !== "fotos" && tipo !== "videos" && tipo !== "todo") return new Response("tipo debe ser fotos, videos o todo.", { status: 400, headers: sinCache });

  try {
    const repos = getRepos();
    const v = await repos.visitas.detalleVisitaAdm(ctx, folio);
    if (!v) return respuestaNoEncontrada("No encontramos esa visita.");
    const fuentes = await fuentesAdm(ctx);
    const x = datosDe(v, fuentes);
    if (!x) return respuestaNoEncontrada("No encontramos esa visita.");
    const suyo = ctxDeVisita(ctx, v);

    let entradas: EntradaZip[];
    let nombre: string;
    let cambio: string;
    if (tipo === "todo") {
      const acta = v.estado === "completada" ? await pdfActa(ctx, v, fuentes) : null;
      entradas = [
        ...(acta ? [entradaFija(acta.nombre, acta.pdf)] : []),
        ...(await entradasMedia(suyo, v, x.local, "fotos", "Fotos/")),
        ...(await entradasMedia(suyo, v, x.local, "videos", "Videos/")),
      ];
      if (!entradas.length) return respuestaNoEncontrada("La visita no tiene archivos para descargar.");
      nombre = nombreZipMultimedia(x.nombre).replace(/^Multimedia/, acta ? "Acta y multimedia" : "Multimedia");
      cambio = `descargaste ${acta ? "el acta y " : ""}los archivos de la visita <b>${v.folio}</b>`;
    } else {
      entradas = await entradasMedia(suyo, v, x.local, tipo);
      if (!entradas.length) return respuestaNoEncontrada(tipo === "fotos" ? "La visita no tiene fotos." : "La visita no tiene videos.");
      nombre = nombreZipMultimedia(x.nombre).replace(/^Multimedia/, tipo === "fotos" ? "Fotos" : "Videos");
      cambio = `descargaste ${tipo === "fotos" ? "las fotos" : "los videos"} de la visita <b>${v.folio}</b>`;
    }

    const cuerpo = zipEnStreaming(entradas, (err, n) => log.error("api.panel.media", { err, usuarioId: ctx.cuentaId, aviso: `falló ${n}` }));
    await repos.notificaciones.registrarCambio(ctx, cambio, `/panel/visitas?folio=${encodeURIComponent(v.folio)}`).catch(() => {});
    return new Response(cuerpo, {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": dispositionAdjunto(nombre),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    log.error("api.panel.media", { err, usuarioId: ctx.cuentaId });
    return new Response("No se pudo armar el ZIP.", { status: 500, headers: sinCache });
  }
}
