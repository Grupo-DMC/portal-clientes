import "server-only";
import sharp from "sharp";
import { FIRMA_VIEWBOX, trazoFirma } from "../reglas/firma";
import { VIDEO_MUESTRA_BASE64 } from "./muestraVideo";

// Archivos de muestra del modo demo: el prototipo no tiene fotos ni videos
// reales, así que la página, el acta en PDF y los ZIP llevan imágenes generadas que
// dicen «Imagen de muestra». Se guardan en memoria (son pocas y livianas).

const cache = new Map<string, Uint8Array>();

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Foto de muestra (JPEG 800×600) con el número, el folio y la sucursal. */
export async function fotoMuestra(folio: string, n: number, sucursal: string): Promise<Uint8Array> {
  const clave = `f:${folio}:${n}`;
  const hecha = cache.get(clave);
  if (hecha) return hecha;
  const tono = [262, 280, 300, 210, 160][n % 5];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${tono},38%,88%)"/><stop offset="1" stop-color="hsl(${tono},30%,74%)"/></linearGradient></defs>
    <rect width="800" height="600" fill="url(#g)"/>
    <g fill="none" stroke="hsl(${tono},25%,45%)" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" transform="translate(340 190) scale(5)">
      <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z" stroke-width="1.6"/><circle cx="12" cy="13" r="3" stroke-width="1.6"/>
    </g>
    <text x="400" y="400" text-anchor="middle" font-family="Arial, sans-serif" font-size="40" font-weight="700" fill="#231a29">Foto ${n}</text>
    <text x="400" y="448" text-anchor="middle" font-family="Arial, sans-serif" font-size="24" fill="#3d3a39">${esc(folio)} · ${esc(sucursal)}</text>
    <text x="400" y="556" text-anchor="middle" font-family="Arial, sans-serif" font-size="20" fill="#5b5560">Imagen de muestra · Datos demo</text>
  </svg>`;
  const bytes = new Uint8Array(await sharp(Buffer.from(svg)).jpeg({ quality: 72 }).toBuffer());
  cache.set(clave, bytes);
  return bytes;
}

/** Firma de muestra como PNG transparente (la misma en la página y en el acta). */
export async function firmaMuestra(folio: string): Promise<Uint8Array> {
  const clave = `s:${folio}`;
  const hecha = cache.get(clave);
  if (hecha) return hecha;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${FIRMA_VIEWBOX}" width="440" height="140"><path d="${trazoFirma(folio)}" fill="none" stroke="#231a29" stroke-width="1.6" stroke-linecap="round"/></svg>`;
  const bytes = new Uint8Array(await sharp(Buffer.from(svg)).png().toBuffer());
  cache.set(clave, bytes);
  return bytes;
}

let video: Uint8Array | null = null;
/** El video que se reproduce en la página en el demo: el mismo para todas las visitas. */
export const videoDemo = (): Uint8Array => (video ??= new Uint8Array(Buffer.from(VIDEO_MUESTRA_BASE64, "base64")));

/** En el demo no hay videos reales: cada video del ZIP es un aviso de texto con su nombre y duración. */
export function videoMuestra(folio: string, nombre: string, duracion: number | null): Uint8Array {
  const dur = duracion == null ? "" : ` (${Math.floor(duracion / 60)}:${String(duracion % 60).padStart(2, "0")})`;
  return new TextEncoder().encode(
    `${nombre}${dur} de la visita ${folio}.\r\n\r\nEste portal está con datos demo: no hay videos reales.\r\nCon los datos reales, aquí va el archivo de video tal como lo subió el técnico.\r\n`,
  );
}
