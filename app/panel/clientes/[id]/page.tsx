import { notFound } from "next/navigation";
import { accesorioPanel, datosAdmin, principalPanel } from "@/components/panel/cargaPanel";
import { FichaCliente } from "@/components/panel/clientes/FichaCliente";
import { ProveedorAdmin } from "@/components/panel/comun";
import { ErrorCarga } from "@/components/portal/EstadosCarga";
import { getRepos } from "@/lib/datos";
import { contextoPanel } from "@/lib/server/contexto";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await contextoPanel();
  // Misma carga que la página (memorizada por petición con cache de React): no se consulta dos veces.
  const datos = await principalPanel("ficha.titulo", ctx, () => datosAdmin(ctx));
  return { title: datos?.clientes.find((x) => x.id === id)?.nombre ?? "Clientes" };
}

/* Ficha de un cliente (prototipo: data-view="adm-cliente", #adm-cliente-c123).
   El menú deja marcado «Clientes». */
export default async function Pagina({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await contextoPanel();
  const r = getRepos();
  const [datos, cuentas, roles, solicitudes] = await Promise.all([
    principalPanel("ficha", ctx, () => datosAdmin(ctx)),
    // API: GET /admin/clientes/{id}/cuentas
    accesorioPanel("ficha.cuentas", ctx, () => r.panel.listarCuentasCliente(ctx, id), []),
    // API: GET /admin/roles
    accesorioPanel("ficha.roles", ctx, () => r.panel.listarRoles(ctx), []),
    // API: GET /admin/solicitudes-clave
    accesorioPanel("ficha.solicitudes", ctx, () => r.panel.listarSolicitudes(ctx), []),
  ]);
  if (!datos) return <ErrorCarga titulo="Cliente" />;
  if (!datos.clientes.some((c) => c.id === id)) notFound();
  const pidieron = new Set(cuentas.map((u) => u.id));
  return (
    <ProveedorAdmin datos={datos} cuentas={cuentas}>
      <FichaCliente id={id} cuentas={cuentas} roles={roles} solicitudes={solicitudes.filter((s) => pidieron.has(s.cuentaId))} />
    </ProveedorAdmin>
  );
}
