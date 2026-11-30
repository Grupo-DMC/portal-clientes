import "server-only";
import { getRepos } from "@/lib/datos";
import type { Contexto } from "@/lib/datos/contratos/comun";
import { nombreLocal } from "@/lib/datos/reglas/texto";
import type { SucursalMini } from "./comun";

/** Sucursales del alcance de la cuenta con el nombre del local (sin la marca), para las listas de la vista cliente. */
export async function sucursalesMini(ctx: Contexto): Promise<SucursalMini[]> {
  const repos = getRepos();
  // API: GET /portal/sucursales
  const [cliente, sucursales] = await Promise.all([repos.clientes.obtenerCliente(ctx), repos.sucursales.listarSucursales(ctx)]);
  const marcas = cliente?.marcas ?? [];
  return sucursales.map((s) => ({ id: s.id, nombre: nombreLocal(s.nombre, marcas), comuna: s.comuna, region: s.region, mall: s.mall, activa: s.estado !== "inactiva" }));
}
