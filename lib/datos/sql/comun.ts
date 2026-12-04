import "server-only";
import sql from "mssql";
import type { Parametro } from "@/lib/data/sql";
import { num } from "@/lib/data/sql";
import type { Contexto, Resultado } from "../contratos/comun";
import { SinPermiso } from "../errores";

// Piezas comunes de la implementación SQL de la capa de datos (lib/datos/sql).

/** Los ids que ve la UI son texto; en la base son bigint (llegan como string desde tedious). */
export const sid = (v: unknown): string => String(v);

/** id numérico válido para un parámetro, o null si el texto no es un entero positivo (nunca se consulta con basura). */
export function idNum(v: unknown): number | null {
  const t = String(v ?? "").trim();
  if (!/^\d{1,15}$/.test(t)) return null;
  const n = Number(t);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export const fallo = (error: string, campos?: Record<string, string>): Resultado<never> => ({ ok: false, error, ...(campos ? { campos } : {}) });
export const bien = <T>(datos: T): Resultado<T> => ({ ok: true, datos });

/** Las lecturas y escrituras de la administración: solo el equipo DMC fuera de la vista cliente. */
export function soloAdmin(ctx: Contexto): void {
  if (ctx.tipo !== "admin" || ctx.vistaCliente) throw new SinPermiso();
}

/** Mensaje de lo que todavía no tiene fuente en la base real. */
export const SIN_FUENTE = (que: string) => `${que} todavía no está conectado a la base de datos real.`;

/** Escritura sin fuente real: se responde con este fallo, nunca se lanza. */
export const NO_CONECTADA = "Esta función todavía no está conectada a la base de datos.";

/**
 * Filtro por las sucursales del alcance de la cuenta (ctx.sucursales; null = todas las del cliente).
 * Devuelve el fragmento SQL y agrega el parámetro JSON. Con alcance vacío no deja pasar nada.
 */
export function filtroAlcance(ctx: Contexto, columna: string, params: Parametro[]): string {
  if (!ctx.sucursales) return "";
  const ids = [...ctx.sucursales].map(idNum).filter((n): n is number => n !== null);
  if (!ids.length) return " AND 1 = 0";
  if (!params.some((p) => p[0] === "alcance")) params.push(["alcance", sql.NVarChar(sql.MAX), JSON.stringify(ids)]);
  return ` AND ${columna} IN (SELECT CAST([value] AS bigint) FROM OPENJSON(@alcance))`;
}

/**
 * Coherencia de una visita: su sucursal es del MISMO cliente que la visita. Condición SQL
 * (sin AND delante) sobre el alias `v` de tecnico.visita, o de cualquier fila que tenga
 * sucursal_id y cliente_id (p. ej. portal.notificacion).
 *
 * La base admite una visita con cliente_id de un cliente y sucursal_id de otro (dato mal
 * cargado en terreno). El cliente nunca debe ver esa visita ni lo que cuelga de ella
 * (trabajos, problemas, fotos, videos, firma, acta, avisos): saldría «corrupta» (sin local
 * ni comuna) y mostraría una sucursal ajena. Responde como si no existiera. El panel de
 * administración NO la filtra: el equipo DMC tiene que verla para corregirla.
 */
export const VISITA_COHERENTE = (v = "v") =>
  `EXISTS (SELECT 1 FROM clientes.sucursal sx WHERE sx.id = ${v}.sucursal_id AND sx.cliente_id = ${v}.cliente_id)`;

/**
 * ` AND <VISITA_COHERENTE>` para lo que lee el cliente (y la vista cliente); vacío para el
 * panel (equipo DMC fuera de la vista cliente). Para lecturas que comparten ambos.
 */
export const filtroCoherencia = (ctx: Contexto, v = "v"): string => (ctx.tipo === "admin" && !ctx.vistaCliente ? "" : ` AND ${VISITA_COHERENTE(v)}`);

/** Fecha 'YYYY-MM-DD' en SQL. */
export const F = (col: string) => `CONVERT(varchar(10), ${col}, 23)`;
/** Fecha y hora 'YYYY-MM-DDTHH:mm:ss' en SQL. */
export const FH = (col: string) => `CONVERT(varchar(19), ${col}, 126)`;
/** Minutos desde medianoche de una columna time o datetime. */
export const MIN = (col: string) => `(DATEPART(hour, ${col}) * 60 + DATEPART(minute, ${col}))`;

export { num };

/** Error de la base → mensaje para la persona, sin detalles internos. */
export function mensajeBd(): string {
  return "No pudimos completar la operación. Inténtalo de nuevo en un momento.";
}
