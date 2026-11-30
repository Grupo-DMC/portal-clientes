"use server";
import { redirect } from "next/navigation";
import { getRepos } from "@/lib/datos";
import { obtenerContexto } from "@/lib/server/contexto";
import { actualizarSesion } from "@/lib/server/session";

// Vista cliente del admin (D5): ve el portal de un cliente en solo lectura.
// Toda Server Action de escritura la rechaza en el servidor (exigirContexto
// con escritura). Cada entrada y salida queda en auditoría. La pantalla para
// elegir el cliente llega en la fase 23; mientras, entra al cliente del
// prototipo (Puma).

const PUMA = "c11";

export async function entrarVistaCliente(fd: FormData): Promise<void> {
  const ctx = await obtenerContexto();
  if (!ctx || ctx.tipo !== "admin") redirect("/login");
  const clienteId = String(fd.get("cliente") ?? PUMA);
  const repos = getRepos();
  const cli = await repos.clientes.obtenerCliente({ ...ctx, clienteId });
  if (!cli) redirect("/panel");
  await actualizarSesion({ vc: cli.id, rc: false });
  await repos.auditoria.registrar({ cuentaId: ctx.cuentaId, accion: "VISTA_CLIENTE_ENTRAR", entidad: "cliente", entidadId: cli.id, detalle: `Entró a la vista cliente de ${cli.nombre} (sesión ${ctx.sesionId})` });
  redirect("/portal");
}

export async function salirVistaCliente(): Promise<void> {
  const ctx = await obtenerContexto();
  if (!ctx || ctx.tipo !== "admin") redirect("/login");
  if (ctx.vistaCliente && ctx.clienteId) {
    await getRepos().auditoria.registrar({ cuentaId: ctx.cuentaId, accion: "VISTA_CLIENTE_SALIR", entidad: "cliente", entidadId: ctx.clienteId, detalle: `Salió de la vista cliente (sesión ${ctx.sesionId})` });
  }
  await actualizarSesion({ vc: undefined });
  redirect("/panel");
}
