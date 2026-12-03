import "server-only";
import { usandoDemo } from "@/lib/datos";
import type { Contexto } from "@/lib/datos/contratos/comun";
import type { VisitaDetalle } from "@/lib/datos/contratos/modulos";
import { fotoMuestra, videoMuestra } from "@/lib/datos/demo/muestras";
import { leerFotos, leerVideos } from "@/lib/datos/sql/archivos";
import type { EntradaZip } from "@/lib/zip/stream";

// Entradas de un .zip con las fotos o los videos de una visita, para las descargas
// del portal y del panel («todas las fotos», «todos los videos» y «todo junto»).
// Solo el material para el cliente. En el demo las fotos son imágenes de muestra y
// cada video es un aviso de texto. `ctx` ya debe estar acotado al cliente de la visita.

export type TipoZip = "fotos" | "videos";

const ext = (mime: string) => (mime.includes("png") ? "png" : mime.includes("webp") ? "webp" : mime.includes("quicktime") ? "mov" : mime.startsWith("video/") ? "mp4" : "jpg");
const dos = (n: number) => String(n).padStart(2, "0");

/** Fotos o videos de la visita como entradas del .zip; `carpeta` (p. ej. «Fotos/») va delante del nombre. [] si no hay. */
export async function entradasMedia(ctx: Contexto, v: VisitaDetalle, local: string, tipo: TipoZip, carpeta = ""): Promise<EntradaZip[]> {
  const lista = v.evidencia.filter((e) => e.tipo === (tipo === "fotos" ? "foto" : "video"));
  if (!lista.length) return [];
  if (usandoDemo()) {
    return lista.map((e, i) => ({
      nombre: carpeta + (e.tipo === "foto" ? e.nombre : e.nombre.replace(/\.mp4$/, " (sin video en el demo).txt")),
      trozos: async function* () {
        yield e.tipo === "foto" ? await fotoMuestra(v.folio, i + 1, local) : videoMuestra(v.folio, e.nombre, e.duracion);
      },
    }));
  }
  const reales = tipo === "fotos" ? await leerFotos(ctx, v.folio) : await leerVideos(ctx, v.folio);
  return reales.map((f, i) => ({
    nombre: `${carpeta}${tipo === "fotos" ? "Foto" : "Video"} ${dos(i + 1)}.${ext(f.mime)}`,
    trozos: async function* () {
      yield new Uint8Array(f.bytes);
    },
  }));
}

/** Una entrada con bytes ya en memoria (el acta en PDF). */
export const entradaFija = (nombre: string, bytes: Uint8Array): EntradaZip => ({
  nombre,
  trozos: async function* () {
    yield bytes;
  },
});
