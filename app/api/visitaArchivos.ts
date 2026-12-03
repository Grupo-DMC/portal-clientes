import "server-only";
import sharp from "sharp";
import { getRepos, usandoDemo } from "@/lib/datos";
import type { Contexto } from "@/lib/datos/contratos/comun";
import type { VisitaDetalle } from "@/lib/datos/contratos/modulos";
import { firmaMuestra, fotoMuestra, videoDemo } from "@/lib/datos/demo/muestras";
import { nombreLocal } from "@/lib/datos/reglas/texto";
import { leerFirmaTienda, leerTramoMedia, type TipoMedia, type TramoMedia } from "@/lib/datos/sql/archivos";
import { inicioDeRango, mimeReproducible, mimeSeguro, parsearRango } from "@/lib/data/portal/archivos";
import { log } from "@/lib/log";
import { respuestaNoEncontrada } from "@/lib/server/apiCliente";
import { datosDe, fuentesAdm } from "./panel/visitas/armarActa";

// Un archivo de una visita (foto, video o firma) para verlo en la página, del portal y
// del panel. Las rutas autorizan a quien pide; aquí la capa de datos vuelve a exigir que
// el archivo sea de ESA visita, que la visita sea de su cliente y su alcance, y que no
// sea material interno. En el demo se entregan las muestras.

const MIB = 1024 * 1024;
/** Videos: la primera consulta (metadatos y comienzo) y las siguientes. */
const PRIMER_TRAMO = MIB;
const TRAMO = 2 * MIB;
/** Tope de una respuesta a «bytes=N-». */
const MAXIMO_ABIERTO = 4 * MIB;
const TOPE_FOTO = 20 * MIB;

/** Solo el navegador de quien pidió lo guarda, y deja de valer si cambia la sesión (Vary). */
const PRIVADO = { "Cache-Control": "private, max-age=3600", Vary: "Cookie", "X-Content-Type-Options": "nosniff" };
const sinCache = { "Cache-Control": "no-store" };

type Leer = (desde: number, largo: number) => Promise<TramoMedia | null>;

const esPanel = (ctx: Contexto) => ctx.tipo === "admin" && !ctx.vistaCliente;

/** Visita del demo (ya acotada a quien pide) con el nombre del local que llevan las fotos de muestra. */
async function visitaDemo(ctx: Contexto, folio: string): Promise<{ v: VisitaDetalle; local: string } | null> {
  const repos = getRepos();
  if (esPanel(ctx)) {
    const v = await repos.visitas.detalleVisitaAdm(ctx, folio);
    const x = v && datosDe(v, await fuentesAdm(ctx));
    return v && x ? { v, local: x.local } : null;
  }
  const v = await repos.visitas.detalleVisita(ctx, folio);
  if (!v) return null;
  const [s, c] = await Promise.all([repos.sucursales.detalleSucursal(ctx, v.sucursalId), repos.clientes.obtenerCliente(ctx)]);
  return s && c ? { v, local: nombreLocal(s.nombre, c.marcas) } : null;
}

/** De dónde sale el archivo `id` (el de la lista de evidencia de la visita). null = no es un id válido. */
async function fuente(ctx: Contexto, folio: string, id: string): Promise<{ tipo: TipoMedia; leer: Leer } | null> {
  if (!usandoDemo()) {
    const m = /^(foto|video):(\d{1,15})$/.exec(id);
    if (!m) return null;
    const tipo = m[1] as TipoMedia;
    return { tipo, leer: (desde, largo) => leerTramoMedia(ctx, folio, tipo, Number(m[2]), desde, largo) };
  }
  const x = await visitaDemo(ctx, folio);
  const e = x?.v.evidencia.find((y) => y.id === id);
  if (!x || !e) return null;
  const n = x.v.evidencia.filter((y) => y.tipo === e.tipo).indexOf(e) + 1;
  const bytes = Buffer.from(e.tipo === "foto" ? await fotoMuestra(x.v.folio, n, x.local) : videoDemo());
  const mime = e.tipo === "foto" ? "image/jpeg" : "video/mp4";
  return { tipo: e.tipo, leer: async (desde, largo) => ({ mime, largo: bytes.length, trozo: bytes.subarray(desde, desde + largo) }) };
}

function imagen(bytes: Uint8Array, mime: string, nombre: string): Response {
  const seguro = mime.startsWith("image/");
  return new Response(new Uint8Array(bytes), {
    headers: {
      ...PRIVADO,
      "Content-Type": seguro ? mime : "application/octet-stream",
      "Content-Length": String(bytes.length),
      "Content-Disposition": `${seguro ? "inline" : "attachment"}; filename="${nombre}"`,
    },
  });
}

async function foto(leer: Leer, id: number | string, mini: boolean): Promise<Response> {
  const f = await leer(0, TOPE_FOTO);
  if (!f || f.trozo.length < f.largo) return respuestaNoEncontrada("No encontramos esa foto.");
  const mime = mimeSeguro(f.mime);
  const nombre = `foto-${id}`;
  if (mini && mime.startsWith("image/")) {
    try {
      const chica = await sharp(f.trozo, { failOn: "error" }).rotate().resize(480, 360, { fit: "cover", withoutEnlargement: true }).jpeg({ quality: 72 }).toBuffer();
      return imagen(chica, "image/jpeg", `${nombre}-mini.jpg`);
    } catch (err) {
      // Si no se puede achicar, va la original.
      log.error("api.visitas.miniatura", { err });
    }
  }
  return imagen(f.trozo, mime, `${nombre}.${mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg"}`);
}

/** Video con soporte de Range, leído de la base a tramos (nunca entero en memoria). */
async function video(req: Request, leer: Leer): Promise<Response> {
  const cabecera = req.headers.get("range");
  const cerrado = /^bytes=(\d+)-(\d*)$/.exec(cabecera?.trim() ?? "");
  const sufijo = /^bytes=-\d+$/.test(cabecera?.trim() ?? "");
  const desde = inicioDeRango(cabecera);
  const pedido = cerrado?.[2] ? Number(cerrado[2]) - desde + 1 : PRIMER_TRAMO;
  // Con «bytes=-N» no se sabe dónde empieza hasta conocer el largo: primero solo metadatos.
  const primero = await leer(desde, sufijo ? 0 : Math.max(0, Math.min(PRIMER_TRAMO, pedido)));
  if (!primero) return respuestaNoEncontrada("No encontramos ese video.");
  const total = primero.largo;
  const rango = parsearRango(cabecera, total);
  if (rango === "invalido") return new Response(null, { status: 416, headers: { ...sinCache, "Content-Range": `bytes */${total}` } });
  const ini = rango ? rango[0] : 0;
  let fin = rango ? rango[1] : total - 1;
  // «bytes=N-» (así piden video Chrome y Firefox): se entrega un pedazo y el navegador pide
  // el siguiente; así ninguna conexión queda tomada mientras el video está en pausa.
  if (cerrado && !cerrado[2]) fin = Math.min(fin, ini + MAXIMO_ABIERTO - 1);

  let pos = ini;
  let pendiente: Buffer | null = desde === ini && primero.trozo.length ? primero.trozo.subarray(0, fin - ini + 1) : null;
  // Al saltar en el video el navegador corta la respuesta: lo que se estaba leyendo se descarta.
  let cortado = false;
  const cuerpo = new ReadableStream<Uint8Array>({
    cancel() {
      cortado = true;
    },
    async pull(c) {
      try {
        const trozo = pendiente ?? (await leer(pos, Math.min(TRAMO, fin - pos + 1)))?.trozo;
        pendiente = null;
        if (cortado) return;
        if (!trozo?.length) throw new Error("El video dejó de estar disponible mientras se enviaba.");
        pos += trozo.length;
        c.enqueue(new Uint8Array(trozo));
        if (pos > fin) c.close();
      } catch (err) {
        if (cortado) return;
        log.error("api.visitas.video", { err });
        c.error(err);
      }
    },
  });
  // Los .mov de iPhone se declaran video/mp4 para que el navegador los reproduzca.
  const mime = mimeReproducible(primero.mime);
  return new Response(cuerpo, {
    status: rango ? 206 : 200,
    headers: {
      ...PRIVADO,
      "Content-Type": mime,
      "Content-Length": String(fin - ini + 1),
      "Accept-Ranges": "bytes",
      "Content-Disposition": mime.startsWith("video/") ? "inline" : "attachment",
      ...(rango ? { "Content-Range": `bytes ${ini}-${fin}/${total}` } : {}),
    },
  });
}

/** Foto (con «?mini=1», su miniatura) o video de una visita. */
export async function responderArchivo(req: Request, ctx: Contexto, params: Promise<{ folio: string; id: string }>): Promise<Response> {
  try {
    const p = await params;
    const id = decodeURIComponent(p.id);
    const f = await fuente(ctx, decodeURIComponent(p.folio), id);
    if (!f) return respuestaNoEncontrada("No encontramos ese archivo.");
    if (f.tipo === "video") return await video(req, f.leer);
    return await foto(f.leer, id.replace(/[^A-Za-z0-9-]+/g, "-"), new URL(req.url).searchParams.get("mini") === "1");
  } catch (err) {
    log.error("api.visitas.archivo", { err, usuarioId: ctx.cuentaId });
    return new Response("No se pudo cargar el archivo.", { status: 500, headers: sinCache });
  }
}

/** Imagen de la firma de quien recibió en la tienda. Sin imagen guardada: 404 (nunca un trazo inventado). */
export async function responderFirma(ctx: Contexto, params: Promise<{ folio: string }>): Promise<Response> {
  try {
    const folio = decodeURIComponent((await params).folio);
    let bytes: Uint8Array | null = null;
    if (usandoDemo()) {
      const x = await visitaDemo(ctx, folio);
      if (x?.v.firma) bytes = await firmaMuestra(x.v.folio);
    } else {
      bytes = (await leerFirmaTienda(ctx, folio))?.imagen?.bytes ?? null;
    }
    // Las firmas se guardan como PNG; otra cosa no se sirve como imagen.
    if (!bytes || bytes[0] !== 0x89 || bytes[1] !== 0x50) return respuestaNoEncontrada("Esta visita no tiene imagen de la firma.");
    return imagen(bytes, "image/png", "firma.png");
  } catch (err) {
    log.error("api.visitas.firma", { err, usuarioId: ctx.cuentaId });
    return new Response("No se pudo cargar la firma.", { status: 500, headers: sinCache });
  }
}
