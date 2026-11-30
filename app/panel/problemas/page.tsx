import { SeccionPendiente } from "@/components/shell/SeccionPendiente";

export const metadata = { title: "Tiendas con problemas" };

export default function Pagina() {
  return <SeccionPendiente superficie="panel" ruta="/panel/problemas" titulo="Tiendas con problemas" fase={15} descripcion="Los problemas que dejan los técnicos y siguen sin cerrar." />;
}
