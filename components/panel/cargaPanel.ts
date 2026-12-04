import "server-only";
import { unstable_rethrow } from "next/navigation";
import { cache } from "react";
import type { Contexto } from "@/lib/datos/contratos/comun";
import { log } from "@/lib/log";
import { cargarDatosAdmin } from "./servidor";

// Carga a prueba de fallas de las páginas del panel (maestros). Lo principal
// (clientes, sucursales, malls…) decide: si falla, la página muestra «No
// pudimos cargar los datos» con «Reintentar». Lo accesorio (cuentas, roles,
// solicitudes) cae a su valor por defecto sin romper la pantalla.

/** Lo que usan las pantallas con formularios; memorizado por petición (generateMetadata y la página lo comparten). */
export const datosAdmin = cache((ctx: Contexto) => cargarDatosAdmin(ctx));

/** Lo principal: null si falla (la página pinta el error). Los errores internos de Next (redirect, notFound) siguen su curso. */
export async function principalPanel<T>(nombre: string, ctx: Contexto, fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch (err) {
    unstable_rethrow(err);
    log.error(`carga.panel.${nombre}`, { usuarioId: ctx.cuentaId, err });
    return null;
  }
}

/** Lo accesorio: si falla o llega vacío, queda el valor por defecto. */
export async function accesorioPanel<T>(nombre: string, ctx: Contexto, fn: () => Promise<T>, def: T): Promise<T> {
  try {
    return (await fn()) ?? def;
  } catch (err) {
    unstable_rethrow(err);
    log.warn(`carga.panel.${nombre}`, { usuarioId: ctx.cuentaId, err });
    return def;
  }
}
