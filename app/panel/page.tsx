import { DashboardAdm } from "@/components/panel/dashboard/DashboardAdm";
import { getRepos, hoySistema } from "@/lib/datos";
import { contextoPanel } from "@/lib/server/contexto";

// La plantilla del layout no se aplica a la página de su mismo segmento: el título va completo.
export const metadata = { title: { absolute: "Dashboard · Portal de clientes · Admin · Grupo DMC" } };

/* Dashboard de la administración (prototipo: data-view="adm-dashboard"). */
export default async function Pagina() {
  const ctx = await contextoPanel();
  // API: GET /admin/dashboard  (todos los clientes, datos de DMC_Core)
  const [d, hoy] = await Promise.all([getRepos().panel.dashboard(ctx), hoySistema()]);
  return <DashboardAdm d={d} hoy={hoy} />;
}
