import { MiPerfil } from "@/components/portal/perfil/MiPerfil";
import { getRepos } from "@/lib/datos";
import { contextoPortal } from "@/lib/server/contexto";

export const metadata = { title: "Mi perfil" };

/* Mi perfil (prototipo: data-view="mi-perfil"; se entra desde la tarjeta de la
   cuenta al pie del menú). Sus datos, foto, contraseña, acceso, avisos por correo
   y sesiones abiertas. */
export default async function Pagina() {
  const ctx = await contextoPortal("/portal/perfil");
  const repos = getRepos();
  // API: GET /portal/perfil · GET /auth/sesiones
  const [perfil, cliente, sesiones] = await Promise.all([repos.perfil.obtenerPerfil(ctx), repos.clientes.obtenerCliente(ctx), repos.sesiones.listarSesiones(ctx)]);
  return <MiPerfil perfil={perfil} cliente={{ nombre: cliente?.nombre ?? "", razonSocial: cliente?.razonSocial ?? "" }} sesiones={sesiones} soloLectura={ctx.soloLectura} />;
}
