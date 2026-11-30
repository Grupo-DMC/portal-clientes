import "server-only";
import { getRepos, hoySistema } from "@/lib/datos";
import type { Contexto } from "@/lib/datos/contratos/comun";
import type { DatosAdmin } from "./comun";

/** Lo que necesitan las pantallas del admin con formularios: clientes, sucursales, malls, comunas y regiones. */
export async function cargarDatosAdmin(ctx: Contexto): Promise<DatosAdmin> {
  const r = getRepos();
  const [hoy, clientes, sucursales, malls, comunas, regiones] = await Promise.all([
    hoySistema(),
    // API: GET /admin/clientes
    r.panel.listarClientes(ctx),
    // API: GET /admin/sucursales  (con problemas abiertos, visitas del año y garantía)
    r.panel.listarSucursales(ctx),
    // API: GET /admin/malls
    r.malls.listarMalls(ctx),
    // API: GET /admin/catalogos/comunas
    r.panel.comunas(ctx),
    // API: GET /admin/catalogos/regiones
    r.panel.regiones(ctx),
  ]);
  return { hoy, clientes, sucursales, malls, comunas, regiones };
}
