import "server-only";
import { getRepos, hoySistema, usandoDemo } from "@/lib/datos";
import type { Contexto } from "@/lib/datos/contratos/comun";
import { tienePermiso } from "@/lib/datos/reglas/permisos";
import { log } from "@/lib/log";
import { NAV_ADMIN, NAV_CLIENTE } from "@/lib/navegacion";
import type { PropsShell } from "./Shell";

/** Lo que no es esencial para pintar el shell (número de la campana, contadores del menú): si falla, se sigue sin él. */
async function opcional<T>(nombre: string, ctx: Contexto, p: Promise<T>, def: T): Promise<T> {
  try {
    return (await p) ?? def;
  } catch (err) {
    log.warn(`shell.${nombre}`, { usuarioId: ctx.cuentaId, err });
    return def;
  }
}

/** Solo números válidos: un contador que no llegó no se muestra (nunca NaN ni undefined). */
function soloNumeros(o: object | null | undefined): Record<string, number> {
  const r: Record<string, number> = {};
  for (const [k, v] of Object.entries(o ?? {})) if (typeof v === "number" && Number.isFinite(v) && v >= 0) r[k] = v;
  return r;
}

/** Arma lo que necesita el Shell: menú filtrado por permisos (en el servidor), contadores, usuario y cliente. */
export async function cargarShell(ctx: Contexto, modo: "cliente" | "admin"): Promise<Omit<PropsShell, "children">> {
  const repos = getRepos();
  const [info, noLeidas, hoy] = await Promise.all([repos.cuentas.cuentaDeSesion(ctx.cuentaId), opcional("noLeidas", ctx, repos.notificaciones.noLeidas(ctx), 0), hoySistema()]);
  const base = {
    noLeidas: Number.isFinite(noLeidas) ? noLeidas : 0,
    demo: usandoDemo(),
    esAdmin: ctx.tipo === "admin",
    hoy,
    usuario: { nombre: ctx.nombre, rol: info?.cuenta.rolTexto ?? "", foto: null },
  };

  if (modo === "admin") {
    // API: GET /admin/perfil (nombre y foto de la tarjeta)
    const [contadores, perfil] = await Promise.all([opcional("contadoresAdmin", ctx, repos.navegacion.contadoresAdmin(ctx), null), opcional("perfilAdm", ctx, repos.panel.perfil(ctx), null)]);
    return {
      ...base,
      modo,
      grupos: NAV_ADMIN,
      contadores: soloNumeros(contadores),
      cliente: null,
      vistaCliente: null,
      usuario: perfil ? { nombre: perfil.nombre, rol: perfil.rol, foto: perfil.foto } : base.usuario,
    };
  }

  const [cliente, contadores, perfil] = await Promise.all([
    repos.clientes.obtenerCliente(ctx),
    opcional("contadoresCliente", ctx, repos.navegacion.contadoresCliente(ctx), null),
    opcional("perfil", ctx, repos.perfil.obtenerPerfil(ctx), null),
  ]);
  // El menú muestra solo lo que el rol puede ver; las páginas lo vuelven a exigir (contextoPortal).
  const grupos = NAV_CLIENTE.map((g) => ({ ...g, items: g.items.filter((i) => !i.permiso || tienePermiso({ tipo: "cliente", permisos: ctx.permisos }, i.permiso)) })).filter((g) => g.items.length);
  return {
    ...base,
    modo,
    grupos,
    contadores: soloNumeros(contadores),
    cliente: cliente ? { nombre: cliente.nombre, rut: cliente.rut, logo: cliente.logo } : null,
    vistaCliente: ctx.vistaCliente ? (cliente?.nombre ?? "este cliente") : null,
    usuario: ctx.vistaCliente ? { nombre: ctx.nombre, rol: "Administrador", foto: null } : { ...base.usuario, foto: perfil?.foto ?? null },
  };
}
