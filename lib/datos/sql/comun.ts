import "server-only";
import sql from "mssql";
import type { Parametro } from "@/lib/data/sql";
import { num } from "@/lib/data/sql";
import { log } from "@/lib/log";
import type { Contexto, Resultado } from "../contratos/comun";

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

/** Mensaje de lo que todavía no tiene fuente en la base real. */
export const SIN_FUENTE = (que: string) => `${que} todavía no está conectado a la base de datos real.`;

/** Escritura sin fuente real: se responde con este fallo, nunca se lanza. */
export const NO_CONECTADA = "Esta función todavía no está conectada a la base de datos.";

/**
 * Repo cuyos métodos no mencionados responden SIN lanzar y sin inventar datos:
 *   - lecturas de listas («listar…»): lista vacía,
 *   - todo lo demás (escrituras): Resultado de fallo con NO_CONECTADA.
 * Las lecturas que no devuelven listas se escriben explícitas en cada repo.
 */
export function conPendientes<T extends object>(nombre: string, base: Partial<T>): T {
  return new Proxy(base as T, {
    get(t, p, r) {
      if (p in t) return Reflect.get(t, p, r);
      if (typeof p === "symbol" || p === "then") return undefined;
      const metodo = `${nombre}.${p}`;
      if (p.startsWith("listar")) return async () => [];
      return async () => {
        log.info("sql.sin_fuente", { metodo });
        return fallo(NO_CONECTADA);
      };
    },
  });
}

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
