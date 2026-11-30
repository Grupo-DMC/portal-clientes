import { getRepos, usandoDemo } from "@/lib/datos";
import { leerFotos, leerVideos } from "@/lib/datos/sql/archivos";
import { fotoMuestra, videoMuestra } from "@/lib/datos/demo/muestras";
import { nombreLocal } from "@/lib/datos/reglas/texto";
import { dispositionAdjunto, nombreZipMultimedia } from "@/lib/acta/nombres";
import { log } from "@/lib/log";
import { contextoApiCliente, respuestaNoEncontrada } from "@/lib/server/apiCliente";
import { zipEnStreaming } from "@/lib/zip/stream";

// GET /api/portal/visitas/:folio/media?tipo=fotos|videos — «Descargar todas las
// fotos / todos los videos» (prototipo: GET /portal/visitas/{folio}/media.zip?tipo=).
// Solo el material para el cliente, en streaming (lib/zip/stream.ts). En el
// demo las fotos son imágenes de muestra y cada video es un aviso de texto.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ folio: string }> }) {
  const auth = await contextoApiCliente("vis");
  if ("rechazo" in auth) return auth.rechazo;
  const { ctx } = auth;
  const folio = decodeURIComponent((await params).folio);
  const tipo = new URL(req.url).searchParams.get("tipo");
  if (tipo !== "fotos" && tipo !== "videos") return new Response("tipo debe ser fotos o videos.", { status: 400, headers: { "Cache-Control": "no-store" } });

  const repos = getRepos();
  const v = await repos.visitas.detalleVisita(ctx, folio);
  if (!v) return respuestaNoEncontrada();
  const [s, cliente] = await Promise.all([repos.sucursales.detalleSucursal(ctx, v.sucursalId), repos.clientes.obtenerCliente(ctx)]);
  if (!s || !cliente) return respuestaNoEncontrada();
  const local = nombreLocal(s.nombre, cliente.marcas);
  const lista = v.evidencia.filter((e) => e.tipo === (tipo === "fotos" ? "foto" : "video"));
  if (!lista.length) return respuestaNoEncontrada(tipo === "fotos" ? "La visita no tiene fotos." : "La visita no tiene videos.");

  const demo = usandoDemo();
  const reales = demo ? [] : tipo === "fotos" ? await leerFotos(ctx, v.folio) : await leerVideos(ctx, v.folio);
  if (!demo && !reales.length) return respuestaNoEncontrada(tipo === "fotos" ? "La visita no tiene fotos." : "La visita no tiene videos.");
  const ext = (mime: string) => (mime.includes("png") ? "png" : mime.includes("webp") ? "webp" : mime.includes("quicktime") ? "mov" : mime.startsWith("video/") ? "mp4" : "jpg");
  const dos = (n: number) => String(n).padStart(2, "0");
  const entradas = demo
    ? lista.map((e, i) => ({
        nombre: e.tipo === "foto" ? e.nombre : e.nombre.replace(/.mp4$/, " (sin video en el demo).txt"),
        trozos: async function* () {
          yield e.tipo === "foto" ? await fotoMuestra(v.folio, i + 1, local) : videoMuestra(v.folio, e.nombre, e.duracion);
        },
      }))
    : reales.map((f, i) => ({
        nombre: `${tipo === "fotos" ? "Foto" : "Video"} ${dos(i + 1)}.${ext(f.mime)}`,
        trozos: async function* () {
          yield new Uint8Array(f.bytes);
        },
      }));
  const nombre = nombreZipMultimedia({ folio: v.folio, sucursal: local, cliente: cliente.razonSocial || cliente.nombre }).replace(/^Multimedia/, tipo === "fotos" ? "Fotos" : "Videos");
  const cuerpo = zipEnStreaming(entradas, (err, n) => log.error("api.portal.media", { err, usuarioId: ctx.cuentaId, aviso: `falló ${n}` }));
  await repos.notificaciones.registrarCambio(ctx, `descargaste ${tipo === "fotos" ? "las fotos" : "los videos"} de la visita <b>${v.folio}</b>`, `/portal/visitas/${encodeURIComponent(v.folio)}`).catch(() => {});
  return new Response(cuerpo, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": dispositionAdjunto(nombre),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
