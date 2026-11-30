import { ProveedorAdmin } from "@/components/panel/comun";
import { Cuentas } from "@/components/panel/cuentas/Cuentas";
import { cargarDatosAdmin } from "@/components/panel/servidor";
import { getRepos } from "@/lib/datos";
import { contextoPanel } from "@/lib/server/contexto";

export const metadata = { title: "Cuentas del portal" };

/* Cuentas del portal (prototipo: data-view="adm-cuentas").
   ?id= abre una cuenta, ?nueva=<cliente> abre «Nueva cuenta» y ?tab=solic las contraseñas pedidas. */
export default async function Pagina({ searchParams }: { searchParams: Promise<{ id?: string; nueva?: string; tab?: string }> }) {
  const ctx = await contextoPanel();
  const r = getRepos();
  const [sp, datos, cuentas, roles, solicitudes] = await Promise.all([
    searchParams,
    cargarDatosAdmin(ctx),
    // API: GET /admin/cuentas
    r.panel.listarCuentas(ctx),
    // API: GET /admin/roles
    r.panel.listarRoles(ctx),
    // API: GET /admin/solicitudes-clave
    r.panel.listarSolicitudes(ctx),
  ]);
  const inicial = {
    tab: sp.tab === "solic" || sp.tab === "roles" ? sp.tab : "cuentas",
    id: typeof sp.id === "string" && cuentas.some((u) => u.id === sp.id) ? sp.id : null,
    nueva: typeof sp.nueva === "string" ? sp.nueva : null,
  };
  return (
    <ProveedorAdmin datos={datos}>
      <Cuentas cuentas={cuentas} roles={roles} solicitudes={solicitudes} inicial={inicial} />
    </ProveedorAdmin>
  );
}
