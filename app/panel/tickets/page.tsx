import { SeccionPendiente } from "@/components/shell/SeccionPendiente";

export const metadata = { title: "Tickets" };

export default function Pagina() {
  return <SeccionPendiente superficie="panel" ruta="/panel/tickets" titulo="Tickets" fase={13} descripcion="Tickets de todos los clientes, con las acciones de admin." />;
}
