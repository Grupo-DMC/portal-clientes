import "server-only";
import type { Contexto, Resultado } from "../contratos/comun";
import { SinPermiso } from "../errores";
import { almacen } from "./almacen";

// Piezas comunes de los archivos demo de la operación del panel (adminVisitas,
// adminProblemas, adminTickets, adminTrabajos, adminComercial). «Mis cambios» se
// anota con registrarCambioDemo (./notificaciones).

export const d = () => almacen().d;

export function exigirAdmin(ctx: Contexto): void {
  if (ctx.tipo !== "admin" || ctx.vistaCliente) throw new SinPermiso();
}

export const bien = <T>(datos: T): Resultado<T> => ({ ok: true, datos });
export const fallo = (error: string, campos?: Record<string, string>): Resultado<never> => ({ ok: false, error, ...(campos ? { campos } : {}) });

/** Stub de una escritura que todavía no se implementa. */
export const PENDIENTE = "Esta función está pendiente.";

/** Escapa texto para el html de «Mis cambios» (<b> es el único marcado). */
export const esc = (t: string) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Usuario del equipo que firma movimientos y bitácoras del demo. */
export const usuarioAdm = (): string => d().USUARIO_ADM.usuario ?? "hperalta";
