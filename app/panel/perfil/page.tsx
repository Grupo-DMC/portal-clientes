import { accesorioPanel, principalPanel } from "@/components/panel/cargaPanel";
import { MiCuentaAdm } from "@/components/panel/perfil/MiCuentaAdm";
import { ErrorCarga } from "@/components/portal/EstadosCarga";
import { getRepos, hoySistema } from "@/lib/datos";
import { contextoPanel } from "@/lib/server/contexto";

export const metadata = { title: "Mi cuenta" };

/* Mi cuenta del admin (prototipo: data-view="adm-perfil"; se entra desde la tarjeta del usuario). */
export default async function Pagina() {
  const ctx = await contextoPanel();
  const r = getRepos();
  // API: GET /admin/perfil · GET /auth/sesiones
  const [p, sesiones, hoy] = await Promise.all([
    principalPanel("perfil", ctx, () => r.panel.perfil(ctx)),
    accesorioPanel("perfil.sesiones", ctx, () => r.sesiones.listarSesiones(ctx), []),
    hoySistema(),
  ]);
  if (!p) return <ErrorCarga titulo="Mi cuenta" />;
  return <MiCuentaAdm p={p} sesiones={sesiones} hoy={hoy} />;
}
