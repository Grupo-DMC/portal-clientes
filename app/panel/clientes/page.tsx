import { SeccionPendiente } from "@/components/shell/SeccionPendiente";

export const metadata = { title: "Clientes" };

export default function Pagina() {
  return <SeccionPendiente superficie="panel" ruta="/panel/clientes" titulo="Clientes" fase={17} descripcion="Los clientes de Grupo DMC y su uso del portal." />;
}
