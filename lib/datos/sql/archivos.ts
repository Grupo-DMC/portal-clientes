import "server-only";
import sql from "mssql";
import { ambitoCliente, consultar } from "@/lib/data/contexto";
import type { Parametro } from "@/lib/data/sql";
import type { Contexto } from "../contratos/comun";
import { filtroAlcance, idNum, sid } from "./comun";

// Bytes de las fotos, videos y firmas de una visita del cliente, para el acta en PDF y
// los ZIP. Solo lo que el cliente puede ver (nunca lo marcado como interno), solo de una
// visita de SU cliente y dentro del alcance de la cuenta: otra cosa devuelve vacío.

export interface Archivo {
  id: string;
  etiqueta: string | null;
  mime: string;
  bytes: Buffer;
}

async function visitaPropia(ctx: Contexto, folio: string): Promise<{ cli: number; id: number } | null> {
  const cli = idNum(ctx.clienteId);
  if (!cli) return null;
  const params: Parametro[] = [["cliente", sql.BigInt, cli], ["folio", sql.VarChar(16), folio.slice(0, 16)]];
  const alc = filtroAlcance(ctx, "v.sucursal_id", params);
  const [v] = await consultar<{ id: string }>(ambitoCliente(cli), `SELECT v.id FROM tecnico.visita v WHERE v.cliente_id = @cliente AND v.folio = @folio AND v.activo = 1${alc}`, params);
  return v ? { cli, id: Number(v.id) } : null;
}

export async function leerFotos(ctx: Contexto, folio: string): Promise<Archivo[]> {
  const v = await visitaPropia(ctx, folio);
  if (!v) return [];
  const f = await consultar<{ id: string; etiqueta: string | null; mime: string; contenido: Buffer }>(
    ambitoCliente(v.cli),
    `SELECT f.id, f.etiqueta, f.mime, f.contenido FROM tecnico.visita_foto f
       JOIN tecnico.visita vi ON vi.id = f.visita_id
      WHERE vi.cliente_id = @cliente AND f.visita_id = @visita AND f.activo = 1 AND f.interno = 0 AND f.contenido IS NOT NULL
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
      WHERE vi.cliente_id = @cliente AND vv.visita_id = @visita AND vv.activo = 1 AND vv.interno = 0 AND vv.subida_completa = 1
      ORDER BY vv.orden, vv.id`,
    [["cliente", sql.BigInt, v.cli], ["visita", sql.BigInt, v.id]]
  );
  return f.map((x) => ({ id: sid(x.id), etiqueta: x.etiqueta, mime: x.mime, bytes: x.contenido }));
}

/** Imagen de la firma del responsable de la tienda (solo la de rol TIENDA). */
export async function leerFirmaTienda(ctx: Contexto, folio: string): Promise<{ mime: string; bytes: Buffer; firmadoEn: string } | null> {
  const v = await visitaPropia(ctx, folio);
  if (!v) return null;
  const [f] = await consultar<{ contenido: Buffer | null; firmado: string }>(
    ambitoCliente(v.cli),
    `SELECT TOP 1 fi.contenido, CONVERT(varchar(16), fi.firmado_en, 120) AS firmado FROM tecnico.visita_firma fi
       JOIN tecnico.visita vi ON vi.id = fi.visita_id
      WHERE vi.cliente_id = @cliente AND fi.visita_id = @visita AND fi.rol = 'TIENDA' AND fi.contenido IS NOT NULL
      ORDER BY fi.firmado_en DESC`,
    [["cliente", sql.BigInt, v.cli], ["visita", sql.BigInt, v.id]]
  );
  return f?.contenido ? { mime: "image/png", bytes: f.contenido, firmadoEn: f.firmado } : null;
}
