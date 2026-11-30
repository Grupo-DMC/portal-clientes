import { MiCuentaAdm } from "@/components/panel/perfil/MiCuentaAdm";
import { getRepos } from "@/lib/datos";
import { contextoPanel } from "@/lib/server/contexto";

export const metadata = { title: "Mi cuenta" };

/* Mi cuenta del admin (prototipo: data-view="adm-perfil"; se entra desde la tarjeta del usuario). */
export default async function Pagina() {
  const ctx = await contextoPanel();
  const r = getRepos();
  // API: GET /admin/perfil · GET /auth/sesiones
  const [p, sesiones] = await Promise.all([r.panel.perfil(ctx), r.sesiones.listarSesiones(ctx)]);
  return <MiCuentaAdm p={p} sesiones={sesiones} />;
}
