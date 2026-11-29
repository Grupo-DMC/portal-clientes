import { SeccionPendiente } from "@/components/shell/SeccionPendiente";

export const metadata = { title: "Credenciales de locales" };

export default function Pagina() {
  return <SeccionPendiente superficie="portal" ruta="/portal/credenciales" titulo="Credenciales de locales" fase={8} descripcion="Las cuentas de tu equipo, por tienda, y sus roles." />;
}
