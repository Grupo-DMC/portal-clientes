import { SeccionPendiente } from "@/components/shell/SeccionPendiente";

export const metadata = { title: "Mi cuenta" };

export default function Pagina() {
  return <SeccionPendiente superficie="panel" ruta="/panel/perfil" titulo="Mi cuenta" fase={21} descripcion="Tus datos, tu contraseña y la seguridad de tu cuenta de administrador." />;
}
