import { SeccionPendiente } from "@/components/shell/SeccionPendiente";

export const metadata = { title: "Visitas" };

export default function Pagina() {
  return <SeccionPendiente superficie="portal" ruta="/portal/visitas" titulo="Visitas" fase={4} descripcion="Las visitas realizadas, con su acta, fotos y firma." />;
}
