import { SeccionPendiente } from "@/components/shell/SeccionPendiente";

export const metadata = { title: "Sucursales" };

export default function Pagina() {
  return <SeccionPendiente superficie="panel" ruta="/panel/sucursales" titulo="Sucursales" fase={18} descripcion="Las sucursales de todos los clientes." />;
}
