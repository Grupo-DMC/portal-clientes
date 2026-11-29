import { SeccionPendiente } from "@/components/shell/SeccionPendiente";

export const metadata = { title: "Trabajos planificados" };

export default function Pagina() {
  return <SeccionPendiente superficie="panel" ruta="/panel/trabajos-planificados" titulo="Trabajos planificados" fase={14} descripcion="La agenda de todos los clientes." />;
}
