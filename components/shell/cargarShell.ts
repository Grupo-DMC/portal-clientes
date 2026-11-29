import "server-only";
import { getRepos, hoySistema, usandoDemo } from "@/lib/datos";
import type { Contexto } from "@/lib/datos/contratos/comun";
import { tienePermiso } from "@/lib/datos/reglas/permisos";
import { NAV_ADMIN, NAV_CLIENTE } from "@/lib/navegacion";
import type { PropsShell } from "./Shell";

/** Arma lo que necesita el Shell: menú filtrado por permisos (en el servidor), contadores, usuario y cliente. */
export async function cargarShell(ctx: Contexto, modo: "cliente" | "admin"): Promise<Omit<PropsShell, "children">> {
  const repos = getRepos();
  const [info, noLeidas, hoy] = await Promise.all([repos.cuentas.cuentaDeSesion(ctx.cuentaId), repos.notificaciones.noLeidas(ctx), hoySistema()]);
  const base = {
    noLeidas,
    demo: usandoDemo(),
    esAdmin: ctx.tipo === "admin",
    hoy,
    usuario: { nombre: ctx.nombre, rol: info?.cuenta.rolTexto ?? "", foto: null },
  };

  if (modo === "admin") {
    const contadores = await repos.navegacion.contadoresAdmin(ctx);
    return { ...base, modo, grupos: NAV_ADMIN, contadores: { ...contadores }, cliente: null, vistaCliente: null };
  }

  const [cliente, contadores] = await Promise.all([repos.clientes.obtenerCliente(ctx), repos.navegacion.contadoresCliente(ctx)]);
  // El menú muestra solo lo que el rol puede ver; las páginas lo vuelven a exigir (contextoPortal).
  const grupos = NAV_CLIENTE.map((g) => ({ ...g, items: g.items.filter((i) => !i.permiso || tienePermiso({ tipo: "cliente", permisos: ctx.permisos }, i.permiso)) })).filter((g) => g.items.length);
  return {
    ...base,
    modo,
    grupos,
    contadores: { ...contadores },
    cliente: cliente ? { nombre: cliente.nombre, rut: cliente.rut, logo: cliente.logo } : null,
    vistaCliente: ctx.vistaCliente ? (cliente?.nombre ?? "este cliente") : null,
    usuario: ctx.vistaCliente ? { nombre: ctx.nombre, rol: "Administrador", foto: null } : base.usuario,
  };
}
