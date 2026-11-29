import { SeccionPendiente } from "@/components/shell/SeccionPendiente";

export const metadata = { title: "Mis sucursales" };

export default function Pagina() {
  return <SeccionPendiente superficie="portal" ruta="/portal/sucursales" titulo="Mis sucursales" fase={3} descripcion="Tus tiendas, su estado y su última visita." />;
}
