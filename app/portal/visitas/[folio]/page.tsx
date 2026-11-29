import type { Metadata } from "next";
import { SeccionPendiente } from "@/components/shell/SeccionPendiente";

export async function generateMetadata({ params }: { params: Promise<{ folio: string }> }): Promise<Metadata> {
  const { folio } = await params;
  return { title: "Visita " + decodeURIComponent(folio) };
}

export default async function Pagina({ params }: { params: Promise<{ folio: string }> }) {
  const { folio } = await params;
  return <SeccionPendiente superficie="portal" ruta="/portal/visitas" titulo={"Visita " + decodeURIComponent(folio)} fase={4} descripcion="Detalle de la visita: trabajo realizado, evidencia y recepción conforme." />;
}
