import { unstable_rethrow } from "next/navigation";
import { DashboardAdm } from "@/components/panel/dashboard/DashboardAdm";
import { ErrorCarga } from "@/components/portal/EstadosCarga";
import { getRepos, hoySistema } from "@/lib/datos";
import { log } from "@/lib/log";
import { contextoPanel } from "@/lib/server/contexto";

// La plantilla del layout no se aplica a la página de su mismo segmento: el título va completo.
export const metadata = { title: { absolute: "Dashboard · Portal de clientes · Admin · Grupo DMC" } };

/* Dashboard de la administración (prototipo: data-view="adm-dashboard").
   Si la fuente de datos falla (o aún no está conectada), «No pudimos cargar los datos» con «Reintentar». */
export default async function Pagina() {
  const ctx = await contextoPanel();
  let carga;
  try {
    // API: GET /admin/dashboard  (todos los clientes, datos de DMC_Core)
    carga = await Promise.all([getRepos().panel.dashboard(ctx), hoySistema()]);
  } catch (err) {
    unstable_rethrow(err);
    log.error("carga.panel.dashboard", { usuarioId: ctx.cuentaId, err });
    return <ErrorCarga titulo="Dashboard" />;
  }
  const [d, hoy] = carga;
  return <DashboardAdm d={d} hoy={hoy} />;
}
