import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DetalleVisita } from "@/components/portal/visitas/DetalleVisita";
import { getRepos } from "@/lib/datos";
import { tienePermiso } from "@/lib/datos/reglas/permisos";
import { nombreLocal } from "@/lib/datos/reglas/texto";
import { contextoPortal } from "@/lib/server/contexto";

export async function generateMetadata({ params }: { params: Promise<{ folio: string }> }): Promise<Metadata> {
  const { folio } = await params;
  return { title: "Visita " + decodeURIComponent(folio) };
}

/* Detalle de una visita (prototipo: #visita-V-AAAA-NNNNN). Una visita que no es
   del cliente o de una sucursal fuera del alcance de la cuenta responde 404,
   igual que una que no existe. */
export default async function Pagina({ params }: { params: Promise<{ folio: string }> }) {
  const ctx = await contextoPortal("/portal/visitas");
  const folio = decodeURIComponent((await params).folio);
  const repos = getRepos();
  // API: GET /portal/visitas/{folio}
  const v = await repos.visitas.detalleVisita(ctx, folio);
  if (!v) notFound();
  const [sucursal, cliente, todas] = await Promise.all([
    repos.sucursales.detalleSucursal(ctx, v.sucursalId),
    repos.clientes.obtenerCliente(ctx),
    repos.visitas.listarVisitas(ctx, { estado: "completada" }),
  ]);
  if (!sucursal || !cliente) notFound();

  return (
    <DetalleVisita
      key={v.folio}
      v={v}
      sucursal={sucursal}
      local={nombreLocal(sucursal.nombre, cliente.marcas)}
      cliente={cliente.nombre}
      todas={todas
        .slice()
        .sort((a, b) => b.fecha.localeCompare(a.fecha) || b.inicio - a.inicio)
        .map((x) => x.folio)}
      puedePdf={tienePermiso(ctx, "pdf")}
    />
  );
}
