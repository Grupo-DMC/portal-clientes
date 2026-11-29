import { SeccionPendiente } from "@/components/shell/SeccionPendiente";

export const metadata = { title: "Clientes" };

export default function Pagina() {
  return <SeccionPendiente superficie="panel" ruta="/panel/clientes" titulo="Ficha del cliente" fase={17} descripcion="Sucursales, visitas, problemas y cuentas del portal del cliente." />;
}
