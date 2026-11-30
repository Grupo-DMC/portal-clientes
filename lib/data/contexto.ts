import "server-only";
import sql from "mssql";
import { getPool, getPoolPortalEscritura } from "@/lib/db/pool";
import { asegurarSoloLectura, idCliente, type Parametro } from "@/lib/data/sql";
import type { Contexto } from "@/lib/datos/contratos/comun";
import { log } from "@/lib/log";

// ÚNICO punto por el que la implementación SQL de la capa de datos (lib/datos/sql)
// habla con la base. Toda consulta declara su ÁMBITO y el ámbito se fija en la base
// con sp_set_session_context (@read_only = 1) en el MISMO lote que la consulta:
//
//   cliente → cliente_id = el de la sesión. Es lo que lee el Row-Level Security
//             (migraciones 011/012): la base solo entrega las filas de ese cliente.
//   admin   → es_admin = 1. Solo para el equipo DMC con sesión verificada
//             (Contexto.tipo = "admin" y fuera de la vista cliente).
//   login   → modo = 'login'. Solo para buscar la cuenta al iniciar sesión,
//             cuando todavía no se sabe de qué cliente es. Abre únicamente las
//             tablas de cuentas.
//
// El cliente sale SIEMPRE del Contexto (que se arma en el servidor desde la
// cookie firmada y la base): nunca de la URL, el body ni un parámetro del front.
// Además, cada consulta filtra por cliente_id ella misma (defensa en capas).

export type Ambito = { k: "cliente"; clienteId: number } | { k: "admin" } | { k: "login" };

/** Ámbito de una petición: el admin fuera de la vista cliente ve todo; el resto, solo su cliente. */
export function ambitoDe(ctx: Contexto): Ambito {
  if (ctx.tipo === "admin" && !ctx.vistaCliente) return { k: "admin" };
  return { k: "cliente", clienteId: idCliente(ctx.clienteId) };
}

/** Ámbito de cliente a partir de un id ya validado (la sesión). */
export const ambitoCliente = (clienteId: number | string): Ambito => ({ k: "cliente", clienteId: idCliente(clienteId) });
export const AMBITO_LOGIN: Ambito = { k: "login" };
export const AMBITO_ADMIN: Ambito = { k: "admin" };

const PREFIJO: Record<Ambito["k"], string> = {
  cliente: "EXEC sp_set_session_context @key = N'cliente_id', @value = @__cliente_id, @read_only = 1;\n",
  admin: "EXEC sp_set_session_context @key = N'es_admin', @value = 1, @read_only = 1;\n",
  login: "EXEC sp_set_session_context @key = N'modo', @value = N'login', @read_only = 1;\n",
};

function fijar(req: sql.Request, ambito: Ambito): string {
  if (ambito.k === "cliente") req.input("__cliente_id", sql.BigInt, idCliente(ambito.clienteId));
  return PREFIJO[ambito.k];
}

/**
 * Corre el lote y, si SQL Server lo rechaza, deja en el log el texto completo (solo
 * lleva marcadores @param, nunca valores) y la línea del error: sin esto un
 * «Incorrect syntax near…» no dice de qué consulta viene.
 */
export async function correr<T = unknown>(req: sql.Request, texto: string): Promise<sql.IResult<T>> {
  try {
    return await req.query<T>(texto);
  } catch (err) {
    const e = err as { number?: number; lineNumber?: number; code?: string };
    if (e?.code === "EREQUEST") {
      log.error("sql.consulta_rechazada", { numero: e.number, linea: e.lineNumber, lote: texto, err });
    }
    throw err;
  }
}

function parametros(req: sql.Request, params: Parametro[]) {
  for (const [nombre, tipo, valor] of params) {
    if (nombre.startsWith("__")) throw new Error(`El parámetro ${nombre} está reservado.`);
    req.input(nombre, tipo, valor);
  }
}

/** Consulta (solo SELECT / WITH) acotada al ámbito. */
export async function consultar<T>(ambito: Ambito, texto: string, params: Parametro[] = []): Promise<T[]> {
  asegurarSoloLectura(texto);
  const req = (await getPool()).request();
  const prefijo = fijar(req, ambito);
  parametros(req, params);
  const r = await correr<T>(req, prefijo + texto);
  return r.recordset ?? [];
}

export interface Resultado {
  filas: number;
}

/** Ejecutor dentro de una transacción: el ámbito ya quedó fijado al abrirla. */
export interface Tx {
  consultar<T>(texto: string, params?: Parametro[]): Promise<T[]>;
  ejecutar(texto: string, params?: Parametro[]): Promise<Resultado>;
}

/** Una sentencia de escritura acotada al ámbito (texto fijo y parametrizado: nunca se concatena un valor). */
export async function ejecutar(ambito: Ambito, texto: string, params: Parametro[] = []): Promise<Resultado> {
  const req = (await getPoolPortalEscritura()).request();
  const prefijo = fijar(req, ambito);
  parametros(req, params);
  const r = await correr(req, prefijo + texto);
  return { filas: r.rowsAffected.reduce((a, b) => a + b, 0) };
}

/** Escribe y devuelve filas (INSERT … OUTPUT, SELECT tras escribir) acotado al ámbito. */
export async function escribirYLeer<T>(ambito: Ambito, texto: string, params: Parametro[] = []): Promise<T[]> {
  const req = (await getPoolPortalEscritura()).request();
  const prefijo = fijar(req, ambito);
  parametros(req, params);
  const r = await correr<T>(req, prefijo + texto);
  return r.recordset ?? [];
}

/**
 * Varias sentencias en una transacción, todas en el mismo ámbito. El contexto se
 * fija una vez al abrirla (la conexión es la misma hasta el commit).
 */
export async function enTransaccion<T>(ambito: Ambito, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const pool = await getPoolPortalEscritura();
  const t = new sql.Transaction(pool);
  await t.begin();
  try {
    const inicial = new sql.Request(t);
    await correr(inicial, fijar(inicial, ambito).trimEnd());
    const tx: Tx = {
      async consultar<R>(texto: string, params: Parametro[] = []) {
        const req = new sql.Request(t);
        parametros(req, params);
        return (await correr<R>(req, texto)).recordset ?? [];
      },
      async ejecutar(texto: string, params: Parametro[] = []) {
        const req = new sql.Request(t);
        parametros(req, params);
        const r = await correr(req, texto);
        return { filas: r.rowsAffected.reduce((a, b) => a + b, 0) };
      },
    };
    const salida = await fn(tx);
    await t.commit();
    return salida;
  } catch (e) {
    try {
      await t.rollback();
    } catch {
      /* la transacción ya estaba cerrada */
    }
    throw e;
  }
}
