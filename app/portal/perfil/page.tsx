import { SeccionPendiente } from "@/components/shell/SeccionPendiente";

export const metadata = { title: "Mi perfil" };

export default function Pagina() {
  return <SeccionPendiente superficie="portal" ruta="/portal/perfil" titulo="Mi perfil" fase={9} descripcion="Tus datos, tu contraseña y los avisos que recibes del portal." />;
}
