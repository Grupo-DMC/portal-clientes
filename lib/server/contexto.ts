import "server-only";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { getRepos } from "@/lib/datos";
import { PERMISOS, type Contexto, type Permiso } from "@/lib/datos/contratos/comun";
import { SinPermiso, SoloLectura } from "@/lib/datos/errores";
import { inicioCliente, permisoDeRuta, tienePermiso } from "@/lib/datos/reglas/permisos";
import { getSession } from "@/lib/server/session";

// El Contexto se arma SIEMPRE aquí, desde la cookie firmada y los datos del
// servidor: quién es, su rol, sus permisos, su cliente y las sucursales de su
// alcance. Nada de eso viene del navegador. Una sesión revocada (cerrar
// sesión, cambio de contraseña) o una cuenta suspendida deja de valer en la
// siguiente petición.

/** Contexto de la petición, o null si no hay sesión válida. Memorizado por petición. */
export const obtenerContexto = cache(async (): Promise<Contexto | null> => {
  const ses = await getSession();
  if (!ses?.d || !ses.s) return null;
  const repos = getRepos();
  if (!(await repos.sesiones.sesionVigente(ses.s))) return null;
  const info = await repos.cuentas.cuentaDeSesion(ses.d);
  if (!info || info.estado !== "activa") return null;
  const { cuenta } = info;

  if (cuenta.tipo === "admin") {
    const vista = Boolean(ses.vc);
    return {
      tipo: "admin",
      cuentaId: cuenta.id,
      nombre: cuenta.nombre,
      correo: cuenta.correo,
      rolPanel: "ADMIN",
      clienteId: ses.vc,
      // En la vista cliente el admin ve el portal como su administrador: todos los permisos, todas las tiendas, sin escribir.
      permisos: vista ? PERMISOS : [],
      sucursales: null,
      vistaCliente: vista,
      soloLectura: vista,
      rutCompleto: !vista && Boolean(ses.rc),
      sesionId: ses.s,
    };
  }

  const ids = info.clienteId && info.alcance ? await repos.cuentas.sucursalesDeAlcance(info.clienteId, info.alcance) : null;
  return {
    tipo: "cliente",
    cuentaId: cuenta.id,
    nombre: cuenta.nombre,
    correo: cuenta.correo,
    clienteId: info.clienteId ?? undefined,
    rolId: info.rolId ?? undefined,
    permisos: info.permisos.filter((p): p is Permiso => (PERMISOS as readonly string[]).includes(p)),
    sucursales: ids ? new Set(ids) : null,
    vistaCliente: false,
    soloLectura: false,
    rutCompleto: false,
    sesionId: ses.s,
  };
});

/** Para las páginas del portal cliente: exige sesión de cliente (o vista cliente) y el permiso de la ruta. */
export async function contextoPortal(ruta: string): Promise<Contexto> {
  const ctx = await obtenerContexto();
  if (!ctx) redirect("/login");
  if (ctx.tipo === "admin" && !ctx.vistaCliente) redirect("/panel");
  const p = permisoDeRuta(ruta);
  if (p && !tienePermiso({ tipo: "cliente", permisos: ctx.permisos }, p)) {
    // Una ruta que su rol no ve: a la primera que sí ve (o 404 si ya es esa).
    const inicio = inicioCliente(ctx.permisos);
    if (inicio !== ruta) redirect(inicio);
    notFound();
  }
  return ctx;
}

/** Para las páginas del panel: exige sesión del equipo DMC (fuera de la vista cliente). */
export async function contextoPanel(): Promise<Contexto> {
  const ctx = await obtenerContexto();
  if (!ctx) redirect("/login");
  if (ctx.tipo !== "admin") redirect("/portal");
  if (ctx.vistaCliente) redirect("/portal");
  return ctx;
}

/**
 * Puerta de cada Server Action. Lanza SinPermiso o SoloLectura; quien llama lo
 * traduce a un Resultado con mensaje.
 */
export async function exigirContexto(opciones: { tipo?: "admin" | "cliente"; permiso?: Permiso; escritura?: boolean } = {}): Promise<Contexto> {
  const ctx = await obtenerContexto();
  if (!ctx) throw new SinPermiso("Tu sesión terminó. Vuelve a ingresar.");
  if (opciones.escritura && ctx.soloLectura) throw new SoloLectura();
  if (opciones.tipo === "admin" && (ctx.tipo !== "admin" || ctx.vistaCliente)) throw new SinPermiso();
  if (opciones.tipo === "cliente" && ctx.tipo !== "cliente" && !ctx.vistaCliente) throw new SinPermiso();
  if (opciones.permiso && !(ctx.tipo === "admin" && !ctx.vistaCliente) && !ctx.permisos.includes(opciones.permiso)) throw new SinPermiso();
  return ctx;
}
