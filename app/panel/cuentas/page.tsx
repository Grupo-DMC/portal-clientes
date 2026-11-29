import { SeccionPendiente } from "@/components/shell/SeccionPendiente";

export const metadata = { title: "Cuentas del portal" };

export default function Pagina() {
  return <SeccionPendiente superficie="panel" ruta="/panel/cuentas" titulo="Cuentas del portal" fase={20} descripcion="Cuentas, contraseñas pedidas y roles del portal." />;
}
