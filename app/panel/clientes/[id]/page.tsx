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
    // API: GET /admin/clientes/{id}/cuentas  (hoy el repositorio solo lista todas: se filtran en la ficha)
    accesorioPanel("ficha.cuentas", ctx, () => r.panel.listarCuentas(ctx), []),
    // API: GET /admin/roles
    accesorioPanel("ficha.roles", ctx, () => r.panel.listarRoles(ctx), []),
    // API: GET /admin/solicitudes-clave
    accesorioPanel("ficha.solicitudes", ctx, () => r.panel.listarSolicitudes(ctx), []),
  ]);
  if (!datos) return <ErrorCarga titulo="Cliente" />;
  if (!datos.clientes.some((c) => c.id === id)) notFound();
  // Solo las cuentas de este cliente viajan al navegador.
  const suyas = cuentas.filter((u) => u.clienteId === id);
  const pidieron = new Set(suyas.map((u) => u.id));
  return (
    <ProveedorAdmin datos={datos} cuentas={suyas}>
      <FichaCliente id={id} cuentas={suyas} roles={roles} solicitudes={solicitudes.filter((s) => pidieron.has(s.cuentaId))} />
    </ProveedorAdmin>
  );
}
