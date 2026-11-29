import { SeccionPendiente } from "@/components/shell/SeccionPendiente";

export const metadata = { title: "Tickets" };

export default function Pagina() {
  return <SeccionPendiente superficie="portal" ruta="/portal/tickets" titulo="Tickets" fase={5} descripcion="Lo que está levantado y el reporte rápido de fallas." />;
}
