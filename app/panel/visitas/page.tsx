import { SeccionPendiente } from "@/components/shell/SeccionPendiente";

export const metadata = { title: "Visitas" };

export default function Pagina() {
  return <SeccionPendiente superficie="panel" ruta="/panel/visitas" titulo="Visitas" fase={12} descripcion="Filtros y descargas de las visitas de todos los clientes." />;
}
