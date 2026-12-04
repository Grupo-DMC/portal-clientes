"use server";
import { redirect } from "next/navigation";
import { getRepos } from "@/lib/datos";
import type { Contexto, Resultado } from "@/lib/datos/contratos/comun";
import type { Cliente } from "@/lib/datos/contratos/modulos";
import { log } from "@/lib/log";
import { obtenerContexto } from "@/lib/server/contexto";
import { actualizarSesion } from "@/lib/server/session";

// Vista cliente del admin (D5, fase 23): ve el portal de un cliente en solo
// lectura. Toda Server Action de escritura la rechaza en el servidor
// (exigirContexto con escritura). Cada entrada y salida queda en auditoría.
// El cliente se elige en el selector del menú («Ir a la vista cliente») o con
// «Ver su portal» en la ficha; el servidor vuelve a validar que exista, esté
// activo y no sea de prueba.

/** Lo que muestra el selector de cliente: solo clientes activos que no son de prueba. */
export interface ClienteVista {
  id: string;
  nombre: string;
  rut: string;
  sucursales: number;
  logo: string | null;
}

const SESION_TERMINADA = "Tu sesión terminó. Vuelve a ingresar.";
const ID_VALIDO = /^[A-Za-z0-9_-]{1,40}$/;

const esAdminFuera = (ctx: Contexto | null): ctx is Contexto => !!ctx && ctx.tipo === "admin";

/** API: GET /admin/clientes (filtrado a activos y no de prueba). Nunca lanza: sin datos, lista vacía con mensaje. */
export async function clientesParaVista(): Promise<Resultado<ClienteVista[]>> {
  const ctx = await obtenerContexto();
  if (!esAdminFuera(ctx)) return { ok: false, error: SESION_TERMINADA };
  if (ctx.vistaCliente) return { ok: false, error: "Vuelve a la administración para elegir otro cliente." };
  try {
    const lista = await getRepos().panel.listarClientes(ctx);
    const datos = (Array.isArray(lista) ? lista : [])
      .filter((c) => c && c.id && c.estado === "activo" && !c.prueba)
      .map((c) => ({ id: String(c.id), nombre: c.nombre || c.razonSocial || "Cliente sin nombre", rut: c.rut ?? "", sucursales: Number.isFinite(c.sucursales) ? c.sucursales : 0, logo: c.logo ?? null }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
    return { ok: true, datos };
  } catch (err) {
    log.error("clientesParaVista", { usuarioId: ctx.cuentaId, err });
    return { ok: false, error: "No pudimos cargar los clientes. Inténtalo de nuevo." };
  }
}

/** Valida el cliente elegido: existe, está activo y no es de prueba. */
async function validarCliente(ctx: Contexto, clienteId: unknown): Promise<Resultado<Cliente>> {
  const id = String(clienteId ?? "").trim();
  if (!ID_VALIDO.test(id)) return { ok: false, error: "Elige un cliente." };
  let cli: Cliente | null = null;
  try {
    cli = await getRepos().clientes.obtenerCliente({ ...ctx, clienteId: id });
  } catch (err) {
    log.error("entrarVistaCliente.obtenerCliente", { usuarioId: ctx.cuentaId, err });
    return { ok: false, error: "No pudimos abrir el portal de ese cliente. Inténtalo de nuevo." };
  }
  if (!cli) return { ok: false, error: "No encontramos ese cliente." };
  if (cli.estado !== "activo") return { ok: false, error: `${cli.nombre} está inactivo: actívalo para ver su portal.` };
  if (cli.prueba) return { ok: false, error: `${cli.nombre} es un cliente de prueba: no tiene vista cliente.` };
  return { ok: true, datos: cli };
}

async function registrarEntrada(ctx: Contexto, cli: Cliente) {
  await actualizarSesion({ vc: cli.id, rc: false });
  try {
    await getRepos().auditoria.registrar({ cuentaId: ctx.cuentaId, accion: "VISTA_CLIENTE_ENTRAR", entidad: "cliente", entidadId: cli.id, detalle: `Entró a la vista cliente de ${cli.nombre} (sesión ${ctx.sesionId})` });
  } catch (err) {
    // La auditoría no debe impedir ver el portal; queda en el log del servidor.
    log.error("entrarVistaCliente.auditoria", { usuarioId: ctx.cuentaId, err });
  }
}

/**
 * Entra a la vista cliente del cliente elegido (selector del menú). Si el
 * servidor lo rechaza devuelve el motivo para mostrarlo en un aviso; si lo
 * acepta, redirige a /portal (no vuelve).
 */
export async function abrirVistaCliente(clienteId: string): Promise<Resultado> {
  const ctx = await obtenerContexto();
  if (!esAdminFuera(ctx)) return { ok: false, error: SESION_TERMINADA };
  const v = await validarCliente(ctx, clienteId);
  if (!v.ok) return v;
  await registrarEntrada(ctx, v.datos);
  redirect("/portal");
}

/**
 * Variante para <form action> (campo «cliente»), la usa «Ver su portal» de la
 * ficha. Sin JavaScript no hay dónde mostrar el motivo: si se rechaza, vuelve
 * a la ficha del cliente. Con JavaScript, usar abrirVistaCliente (con aviso).
 */
export async function entrarVistaCliente(fd: FormData): Promise<void> {
  const ctx = await obtenerContexto();
  if (!esAdminFuera(ctx)) redirect("/login");
  const id = String(fd.get("cliente") ?? "");
  const v = await validarCliente(ctx, id);
  if (!v.ok) redirect(ID_VALIDO.test(id) ? `/panel/clientes/${encodeURIComponent(id)}` : "/panel/clientes");
  await registrarEntrada(ctx, v.datos);
  redirect("/portal");
}

export async function salirVistaCliente(): Promise<void> {
  const ctx = await obtenerContexto();
  if (!ctx || ctx.tipo !== "admin") redirect("/login");
  if (ctx.vistaCliente && ctx.clienteId) {
    try {
      await getRepos().auditoria.registrar({ cuentaId: ctx.cuentaId, accion: "VISTA_CLIENTE_SALIR", entidad: "cliente", entidadId: ctx.clienteId, detalle: `Salió de la vista cliente (sesión ${ctx.sesionId})` });
    } catch (err) {
      log.error("salirVistaCliente.auditoria", { usuarioId: ctx.cuentaId, err });
    }
  }
  await actualizarSesion({ vc: undefined });
  redirect("/panel");
}
