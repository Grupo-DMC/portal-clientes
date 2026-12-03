import { accesorioPanel, datosAdmin, principalPanel } from "@/components/panel/cargaPanel";
import { ProveedorAdmin } from "@/components/panel/comun";
import { Cuentas } from "@/components/panel/cuentas/Cuentas";
import { ErrorCarga } from "@/components/portal/EstadosCarga";
import { getRepos } from "@/lib/datos";
import { contextoPanel } from "@/lib/server/contexto";

export const metadata = { title: "Cuentas del portal" };

/* Cuentas del portal (prototipo: data-view="adm-cuentas").
   ?id= abre una cuenta, ?nueva=<cliente> abre «Nueva cuenta», ?tab=solic las contraseñas pedidas
   y ?tab=roles&rol=<id> la pestaña Roles con ese rol elegido. */
export default async function Pagina({ searchParams }: { searchParams: Promise<{ id?: string; nueva?: string; tab?: string; rol?: string }> }) {
  const ctx = await contextoPanel();
  const r = getRepos();
  const [sp, datos, cuentas, roles, solicitudes] = await Promise.all([
    searchParams,
    principalPanel("cuentas.datos", ctx, () => datosAdmin(ctx)),
    // API: GET /admin/cuentas
    principalPanel("cuentas", ctx, () => r.panel.listarCuentas(ctx)),
    // API: GET /admin/roles
    accesorioPanel("cuentas.roles", ctx, () => r.panel.listarRoles(ctx), []),
    // API: GET /admin/solicitudes-clave
    accesorioPanel("cuentas.solicitudes", ctx, () => r.panel.listarSolicitudes(ctx), []),
  ]);
  if (!datos || !cuentas) return <ErrorCarga titulo="Cuentas del portal" />;
  const inicial = {
    tab: sp.tab === "solic" || sp.tab === "roles" ? sp.tab : "cuentas",
    id: typeof sp.id === "string" && cuentas.some((u) => u.id === sp.id) ? sp.id : null,
    nueva: typeof sp.nueva === "string" ? sp.nueva : null,
    rol: typeof sp.rol === "string" ? sp.rol : null,
  };
  return (
    <ProveedorAdmin datos={datos} cuentas={cuentas}>
      <Cuentas cuentas={cuentas} roles={roles} solicitudes={solicitudes} inicial={inicial} />
    </ProveedorAdmin>
  );
}
