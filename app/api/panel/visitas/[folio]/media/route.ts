import { dispositionAdjunto, nombreZipMultimedia } from "@/lib/acta/nombres";
import { getRepos, usandoDemo } from "@/lib/datos";
import { fotoMuestra, videoMuestra } from "@/lib/datos/demo/muestras";
import { leerFotos, leerVideos } from "@/lib/datos/sql/archivos";
import { log } from "@/lib/log";
import { contextoApiPanel, respuestaNoEncontrada } from "@/lib/server/apiPanel";
import { zipEnStreaming } from "@/lib/zip/stream";
import { ctxDeVisita, datosDe, fuentesAdm } from "../../armarActa";

// GET /api/panel/visitas/:folio/media?tipo=fotos|videos — fotos o videos de una
// visita en un ZIP, para el panel (la ruta del portal no atiende al admin). Igual
// que el portal: solo el material para el cliente; en el demo, imágenes de
// muestra y cada video es un aviso de texto.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const sinCache = { "Cache-Control": "no-store" };

export async function GET(req: Request, { params }: { params: Promise<{ folio: string }> }) {
  const auth = await contextoApiPanel();
  if ("rechazo" in auth) return auth.rechazo;
  const { ctx } = auth;
  const folio = decodeURIComponent((await params).folio);
  const tipo = new URL(req.url).searchParams.get("tipo");
  if (tipo !== "fotos" && tipo !== "videos") return new Response("tipo debe ser fotos o videos.", { status: 400, headers: sinCache });
  const sinNada = tipo === "fotos" ? "La visita no tiene fotos." : "La visita no tiene videos.";

  try {
    const repos = getRepos();
    const v = await repos.visitas.detalleVisitaAdm(ctx, folio);
    if (!v) return respuestaNoEncontrada("No encontramos esa visita.");
    const x = datosDe(v, await fuentesAdm(ctx));
    if (!x) return respuestaNoEncontrada("No encontramos esa visita.");
    const lista = v.evidencia.filter((e) => e.tipo === (tipo === "fotos" ? "foto" : "video"));
    if (!lista.length) return respuestaNoEncontrada(sinNada);

    const demo = usandoDemo();
    const suyo = ctxDeVisita(ctx, v);
    const reales = demo ? [] : tipo === "fotos" ? await leerFotos(suyo, v.folio) : await leerVideos(suyo, v.folio);
    if (!demo && !reales.length) return respuestaNoEncontrada(sinNada);
    const ext = (mime: string) => (mime.includes("png") ? "png" : mime.includes("webp") ? "webp" : mime.includes("quicktime") ? "mov" : mime.startsWith("video/") ? "mp4" : "jpg");
    const dos = (n: number) => String(n).padStart(2, "0");
    const entradas = demo
      ? lista.map((e, i) => ({
          nombre: e.tipo === "foto" ? e.nombre : e.nombre.replace(/\.mp4$/, " (sin video en el demo).txt"),
          trozos: async function* () {
            yield e.tipo === "foto" ? await fotoMuestra(v.folio, i + 1, x.local) : videoMuestra(v.folio, e.nombre, e.duracion);
          },
        }))
      : reales.map((f, i) => ({
          nombre: `${tipo === "fotos" ? "Foto" : "Video"} ${dos(i + 1)}.${ext(f.mime)}`,
          trozos: async function* () {
            yield new Uint8Array(f.bytes);
          },
        }));
    const nombre = nombreZipMultimedia(x.nombre).replace(/^Multimedia/, tipo === "fotos" ? "Fotos" : "Videos");
    const cuerpo = zipEnStreaming(entradas, (err, n) => log.error("api.panel.media", { err, usuarioId: ctx.cuentaId, aviso: `falló ${n}` }));
    await repos.notificaciones.registrarCambio(ctx, `descargaste ${tipo === "fotos" ? "las fotos" : "los videos"} de la visita <b>${v.folio}</b>`, `/panel/visitas?folio=${encodeURIComponent(v.folio)}`).catch(() => {});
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
