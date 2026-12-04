import "server-only";
import { getRepos, hoySistema } from "@/lib/datos";
import type { Contexto } from "@/lib/datos/contratos/comun";
import { log } from "@/lib/log";
import type { DatosAdmin } from "./comun";

/** Lo accesorio: si falla, queda el valor por defecto y la pantalla sigue (patrón de components/portal/cargaSegura.ts). */
async function accesorio<T>(nombre: string, ctx: Contexto, fn: () => Promise<T>, def: T): Promise<T> {
  try {
    return (await fn()) ?? def;
  } catch (err) {
    log.warn(`carga.admin.${nombre}`, { usuarioId: ctx.cuentaId, err });
    return def;
  }
}

/**
 * Lo que necesitan las pantallas del admin con formularios: clientes, sucursales, malls, comunas y regiones.
 * Lo principal (clientes y sucursales, que usan todas) decide: si falla, la página muestra
 * «No pudimos cargar los datos» (app/panel/error.tsx). Malls, comunas y regiones son
 * accesorios: si fallan, quedan vacíos y la pantalla sigue.
 */
export async function cargarDatosAdmin(ctx: Contexto): Promise<DatosAdmin> {
  const r = getRepos();
  const [hoy, clientes, sucursales, malls, comunas, regiones] = await Promise.all([
    hoySistema(),
    // API: GET /admin/clientes
    r.panel.listarClientes(ctx).then((x) => x ?? []),
    // API: GET /admin/sucursales  (con problemas abiertos, visitas del año y garantía)
    r.panel.listarSucursales(ctx).then((x) => x ?? []),
    // API: GET /admin/malls
    accesorio("malls", ctx, () => r.malls.listarMalls(ctx), []),
    // API: GET /admin/catalogos/comunas
    accesorio("comunas", ctx, () => r.panel.comunas(ctx), {}),
    // API: GET /admin/catalogos/regiones
    accesorio("regiones", ctx, () => r.panel.regiones(ctx), []),
  ]);
  return { hoy, clientes, sucursales, malls, comunas, regiones };
}
