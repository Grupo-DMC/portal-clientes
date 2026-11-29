import { SeccionPendiente } from "@/components/shell/SeccionPendiente";

export const metadata = { title: "Malls" };

export default function Pagina() {
  return <SeccionPendiente superficie="panel" ruta="/panel/malls" titulo="Malls" fase={19} descripcion="Los malls y las sucursales que tienen." />;
}
