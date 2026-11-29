import { SeccionPendiente } from "@/components/shell/SeccionPendiente";

export const metadata = { title: "Cotizaciones y despachos" };

export default function Pagina() {
  return <SeccionPendiente superficie="portal" ruta="/portal/cotizaciones" titulo="Cotizaciones y despachos" fase={7} descripcion="Las cotizaciones que DMC emite para tu empresa y sus despachos." />;
}
