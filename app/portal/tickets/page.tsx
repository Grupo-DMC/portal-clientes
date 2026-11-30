import { Tickets } from "@/components/portal/tickets/Tickets";
import { sucursalesMini } from "@/components/portal/servidor";
import { ahoraTickets, getRepos } from "@/lib/datos";
import { contextoPortal } from "@/lib/server/contexto";

export const metadata = { title: "Tickets" };

/* Tickets del cliente (prototipo: data-view="tickets"). La capa de datos entrega
   solo los tickets del cliente y de las sucursales de su alcance. ?nueva=<sucursal>
   abre el reporte rápido con esa tienda (desde Mis sucursales) e ?id= abre un
   ticket (desde Trabajos planificados). */
export default async function Pagina({ searchParams }: { searchParams: Promise<{ nueva?: string; id?: string }> }) {
  const ctx = await contextoPortal("/portal/tickets");
  const repos = getRepos();
  const [sp, sucursales, tickets, contactos, ahora] = await Promise.all([
    searchParams,
    sucursalesMini(ctx),
    // API: GET /portal/tickets
    repos.tickets.listarTickets(ctx),
    repos.tickets.contactosSugeridos(ctx),
    ahoraTickets(),
  ]);
  return (
    <Tickets
      tickets={tickets}
      sucursales={sucursales}
      ahora={ahora}
      contactos={contactos}
      nuevaInicial={typeof sp.nueva === "string" ? sp.nueva : null}
      abrirInicial={typeof sp.id === "string" ? sp.id : null}
      soloLectura={ctx.soloLectura}
    />
  );
}
