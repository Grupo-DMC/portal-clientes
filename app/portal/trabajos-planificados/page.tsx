import { SeccionPendiente } from "@/components/shell/SeccionPendiente";

export const metadata = { title: "Trabajos planificados" };

export default function Pagina() {
  return <SeccionPendiente superficie="portal" ruta="/portal/trabajos-planificados" titulo="Trabajos planificados" fase={6} descripcion="Lo que coordinación y tus cotizaciones aprobadas dejaron agendado." />;
}
