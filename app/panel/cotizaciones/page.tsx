import { SeccionPendiente } from "@/components/shell/SeccionPendiente";

export const metadata = { title: "Cotizaciones y despachos" };

export default function Pagina() {
  return <SeccionPendiente superficie="panel" ruta="/panel/cotizaciones" titulo="Cotizaciones y despachos" fase={16} descripcion="Solicitudes, cotizaciones y despachos de todos los clientes." />;
}
