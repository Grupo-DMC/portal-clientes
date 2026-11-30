import { notFound } from "next/navigation";
import { FichaCliente } from "@/components/panel/clientes/FichaCliente";
import { ProveedorAdmin } from "@/components/panel/comun";
import { cargarDatosAdmin } from "@/components/panel/servidor";
import { getRepos } from "@/lib/datos";
import { contextoPanel } from "@/lib/server/contexto";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await contextoPanel();
  const c = (await getRepos().panel.listarClientes(ctx)).find((x) => x.id === id);
  return { title: c?.nombre ?? "Clientes" };
}

/* Ficha de un cliente (prototipo: data-view="adm-cliente", #adm-cliente-c123).
   El menú deja marcado «Clientes». */
export default async function Pagina({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await contextoPanel();
  const r = getRepos();
  const [datos, cuentas, roles, solicitudes] = await Promise.all([
    cargarDatosAdmin(ctx),
    // API: GET /admin/clientes/{id}/cuentas
    r.panel.listarCuentas(ctx),
    // API: GET /admin/roles
    r.panel.listarRoles(ctx),
    // API: GET /admin/solicitudes-clave
    r.panel.listarSolicitudes(ctx),
  ]);
  if (!datos.clientes.some((c) => c.id === id)) notFound();
  return (
    <ProveedorAdmin datos={datos}>
      <FichaCliente id={id} cuentas={cuentas} roles={roles} solicitudes={solicitudes} />
    </ProveedorAdmin>
  );
}
