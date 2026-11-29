import { SeccionPendiente } from "@/components/shell/SeccionPendiente";

export const metadata = { title: "Dashboard" };

export default function Pagina() {
  return <SeccionPendiente superficie="panel" ruta="/panel" titulo="Dashboard" fase={11} descripcion="Todos los clientes, datos de DMC_Core." />;
}
