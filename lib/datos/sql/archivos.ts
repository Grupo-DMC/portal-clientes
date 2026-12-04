import "server-only";
import sql from "mssql";
import { AMBITO_ADMIN, ambitoCliente, consultar, type Ambito } from "@/lib/data/contexto";
import type { Parametro } from "@/lib/data/sql";
import type { Contexto } from "../contratos/comun";
import { filtroAlcance, filtroCoherencia, idNum, sid } from "./comun";

// Bytes de las fotos, videos y firmas de una visita: para verlos en la página, para el
// acta en PDF y para los ZIP. Solo lo que el cliente puede ver (nunca lo marcado como
// interno), solo de una visita de SU cliente, coherente (su sucursal es de ese mismo cliente:
// VISITA_COHERENTE, comun.ts) y dentro del alcance de la cuenta: otra cosa devuelve vacío.
// El panel (equipo DMC fuera de la vista cliente) no exige la coherencia: corrige esas visitas.

export interface Archivo {
  id: string;
  etiqueta: string | null;
  mime: string;
  bytes: Buffer;
}

async function visitaPropia(ctx: Contexto, folio: string): Promise<{ cli: number; id: number; coherente: string } | null> {
  const cli = idNum(ctx.clienteId);
  if (!cli) return null;
  const params: Parametro[] = [["cliente", sql.BigInt, cli], ["folio", sql.VarChar(16), folio.slice(0, 16)]];
  const alc = filtroAlcance(ctx, "v.sucursal_id", params);
  const [v] = await consultar<{ id: string }>(
    ambitoCliente(cli),
    `SELECT v.id FROM tecnico.visita v WHERE v.cliente_id = @cliente AND v.folio = @folio AND v.activo = 1${filtroCoherencia(ctx)}${alc}`,
    params
  );
  return v ? { cli, id: Number(v.id), coherente: filtroCoherencia(ctx, "vi") } : null;
}

export async function leerFotos(ctx: Contexto, folio: string): Promise<Archivo[]> {
  const v = await visitaPropia(ctx, folio);
  if (!v) return [];
  const f = await consultar<{ id: string; etiqueta: string | null; mime: string; contenido: Buffer }>(
    ambitoCliente(v.cli),
    `SELECT f.id, f.etiqueta, f.mime, f.contenido FROM tecnico.visita_foto f
       JOIN tecnico.visita vi ON vi.id = f.visita_id
      WHERE vi.cliente_id = @cliente AND f.visita_id = @visita${v.coherente} AND f.activo = 1 AND f.interno = 0 AND f.contenido IS NOT NULL
      ORDER BY f.orden, f.id`,
    [["cliente", sql.BigInt, v.cli], ["visita", sql.BigInt, v.id]]
  );
  return f.map((x) => ({ id: sid(x.id), etiqueta: x.etiqueta, mime: x.mime, bytes: x.contenido }));
}

export async function leerVideos(ctx: Contexto, folio: string): Promise<Archivo[]> {
  const v = await visitaPropia(ctx, folio);
  if (!v) return [];
  const f = await consultar<{ id: string; etiqueta: string | null; mime: string; contenido: Buffer }>(
    ambitoCliente(v.cli),
    `SELECT vv.id, vv.etiqueta, vv.mime, vv.contenido FROM tecnico.visita_video vv
       JOIN tecnico.visita vi ON vi.id = vv.visita_id
      WHERE vi.cliente_id = @cliente AND vv.visita_id = @visita${v.coherente} AND vv.activo = 1 AND vv.interno = 0 AND vv.subida_completa = 1 AND vv.contenido IS NOT NULL
      ORDER BY vv.orden, vv.id`,
    [["cliente", sql.BigInt, v.cli], ["visita", sql.BigInt, v.id]]
  );
  return f.map((x) => ({ id: sid(x.id), etiqueta: x.etiqueta, mime: x.mime, bytes: x.contenido }));
}

// ── Un archivo a la vez (Route Handlers de la página y del acta) ─────────────

/**
 * Dónde se busca la visita según quién pide. El panel (equipo DMC sin cliente en el
 * contexto) la busca entre todas; cualquier otro, solo entre las de su cliente, coherentes
 * y de las sucursales de su alcance. null = la sesión no tiene de dónde leer.
 */
function visitaVisible(ctx: Contexto, folio: string): { ambito: Ambito; donde: string; params: Parametro[] } | null {
  const params: Parametro[] = [["folio", sql.VarChar(16), folio.slice(0, 16)]];
  const donde = "v.folio = @folio AND v.activo = 1";
  if (ctx.tipo === "admin" && !ctx.vistaCliente && !ctx.clienteId) return { ambito: AMBITO_ADMIN, donde, params };
  const cli = idNum(ctx.clienteId);
  if (!cli) return null;
  params.push(["cliente", sql.BigInt, cli]);
  const alc = filtroAlcance(ctx, "v.sucursal_id", params);
  return { ambito: ambitoCliente(cli), donde: `${donde} AND v.cliente_id = @cliente${filtroCoherencia(ctx)}${alc}`, params };
}

export type TipoMedia = "foto" | "video";

/** Lo que el cliente puede ver de cada tipo: mismas condiciones que la lista de evidencia (portal.ts). */
const MEDIA: Record<TipoMedia, { tabla: string; visible: string }> = {
  foto: { tabla: "tecnico.visita_foto", visible: "m.activo = 1 AND m.interno = 0" },
  video: { tabla: "tecnico.visita_video", visible: "m.activo = 1 AND m.interno = 0 AND m.subida_completa = 1" },
};

export interface TramoMedia {
  mime: string;
  /** Bytes del archivo completo. */
  largo: number;
  /** Bytes [desde, desde + trozo.length); vacío si se pidió largo 0 o `desde` pasa del final. */
  trozo: Buffer;
}

/**
 * Tipo, largo y un tramo de UNA foto o video, en una sola consulta (la base está lejos).
 * El archivo tiene que ser de esa visita y la visita tiene que ser visible para quien
 * pide: cada tramo lo vuelve a exigir. `desde` en base 0.
 */
export async function leerTramoMedia(ctx: Contexto, folio: string, tipo: TipoMedia, id: number, desde: number, largo: number): Promise<TramoMedia | null> {
  const v = visitaVisible(ctx, folio);
  if (!v || !idNum(id)) return null;
  const m = MEDIA[tipo];
  const [f] = await consultar<{ mime: string; largo: string | number | null; trozo: Buffer | null }>(
    v.ambito,
    `SELECT TOP 1 m.mime, DATALENGTH(m.contenido) AS largo,
            CASE WHEN @largo > 0 THEN SUBSTRING(m.contenido, @desde, @largo) END AS trozo
       FROM ${m.tabla} m
       JOIN tecnico.visita v ON v.id = m.visita_id
      WHERE ${v.donde} AND m.id = @id AND ${m.visible} AND m.contenido IS NOT NULL`,
    // SUBSTRING es base 1.
    [...v.params, ["id", sql.BigInt, id], ["desde", sql.BigInt, desde + 1], ["largo", sql.Int, largo]]
  );
  const total = Number(f?.largo ?? 0);
  return f && total > 0 ? { mime: f.mime, largo: total, trozo: f.trozo ?? Buffer.alloc(0) } : null;
}

export interface FirmaTienda {
  /** "AAAA-MM-DD HH:mm"; null si la fila no guarda cuándo se firmó. */
  firmadoEn: string | null;
  /** null: la firma está registrada pero la base no guarda su imagen (actas antiguas). */
  imagen: { mime: string; bytes: Buffer } | null;
}

/** "AAAA-MM-DD HH:mm" de la base → "DD-MM-AAAA HH:mm" del acta. */
export function fechaFirma(t: string | null | undefined): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}:\d{2})/.exec(t ?? "");
  return m ? `${m[3]}-${m[2]}-${m[1]} ${m[4]}` : null;
}

/**
 * Firma del responsable de la tienda (solo la de rol TIENDA). Es la misma fila de la que
 * salen el nombre y el RUT (la más reciente): nunca se toma la imagen de otra.
 */
export async function leerFirmaTienda(ctx: Contexto, folio: string): Promise<FirmaTienda | null> {
  const v = visitaVisible(ctx, folio);
  if (!v) return null;
  const [f] = await consultar<{ contenido: Buffer | null; firmado: string | null }>(
    v.ambito,
    `SELECT TOP 1 fi.contenido, CONVERT(varchar(16), fi.firmado_en, 120) AS firmado FROM tecnico.visita_firma fi
       JOIN tecnico.visita v ON v.id = fi.visita_id
      WHERE ${v.donde} AND fi.rol = 'TIENDA'
      ORDER BY fi.firmado_en DESC`,
    v.params
  );
  if (!f) return null;
  return { firmadoEn: f.firmado, imagen: f.contenido?.length ? { mime: "image/png", bytes: f.contenido } : null };
}
