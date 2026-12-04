import { datosAdmin, principalPanel } from "@/components/panel/cargaPanel";
import { ProveedorAdmin } from "@/components/panel/comun";
import { VisitasAdm } from "@/components/panel/visitas/VisitasAdm";
import { ErrorCarga } from "@/components/portal/EstadosCarga";
import { getRepos } from "@/lib/datos";
import { contextoPanel } from "@/lib/server/contexto";

export const metadata = { title: "Visitas" };

/* Visitas de todos los clientes (prototipo: data-view="adm-visitas"). La pantalla
   filtra y pagina; ?folio= (o ?id=), ?sucursal= y ?mall= los lee en el navegador. */
export default async function Pagina() {
  const ctx = await contextoPanel();
  // API: GET /admin/visitas
  const datos = await principalPanel("visitas", ctx, () => Promise.all([datosAdmin(ctx), getRepos().visitas.listarVisitasAdm(ctx)]));
  if (!datos) return <ErrorCarga titulo="Visitas" />;
  const [admin, visitas] = datos;
  return (
    <ProveedorAdmin datos={admin}>
      <VisitasAdm visitas={visitas} />
    </ProveedorAdmin>
  );
}
