import { SeccionPendiente } from "@/components/shell/SeccionPendiente";

export const metadata = { title: "Dashboard" };

export default function Pagina() {
  return <SeccionPendiente superficie="portal" ruta="/portal" titulo="Dashboard" fase={2} descripcion="Resumen de tus sucursales, tickets, garantía y visitas." />;
}
