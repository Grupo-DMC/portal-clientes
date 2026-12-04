import { accesorioPanel, datosAdmin, principalPanel } from "@/components/panel/cargaPanel";
import { ProveedorAdmin } from "@/components/panel/comun";
import { ProblemasAdm } from "@/components/panel/problemas/ProblemasAdm";
import { ErrorCarga } from "@/components/portal/EstadosCarga";
import { getRepos } from "@/lib/datos";
import { contextoPanel } from "@/lib/server/contexto";

export const metadata = { title: "Tiendas con problemas" };

/* Tiendas con problemas (prototipo: data-view="adm-problemas"). ?id= (problema),
   ?folio= (visita), ?sucursal= y ?mall= los lee la pantalla en el navegador. */
export default async function Pagina() {
  const ctx = await contextoPanel();
  const repos = getRepos();
  // API: GET /admin/problemas · GET /admin/catalogos/problemas
  const [datos, tipos] = await Promise.all([
    principalPanel("problemas", ctx, () => Promise.all([datosAdmin(ctx), repos.problemas.listarProblemas(ctx)])),
    accesorioPanel("tiposProblema", ctx, () => repos.problemas.listarTiposProblema(ctx), []),
  ]);
  if (!datos) return <ErrorCarga titulo="Tiendas con problemas" />;
  const [admin, problemas] = datos;
  return (
    <ProveedorAdmin datos={admin}>
      <ProblemasAdm problemas={problemas} tipos={tipos} />
    </ProveedorAdmin>
  );
}
