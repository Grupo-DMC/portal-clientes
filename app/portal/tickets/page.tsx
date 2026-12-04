import { cargarTickets } from "@/components/portal/cargaSegura";
import { ErrorCarga } from "@/components/portal/EstadosCarga";
import { Tickets } from "@/components/portal/tickets/Tickets";
import { contextoPortal } from "@/lib/server/contexto";
import { modoPrueba } from "@/lib/server/prueba";

export const metadata = { title: "Tickets" };

/* Tickets del cliente (prototipo: data-view="tickets"). La capa de datos entrega
   solo los tickets del cliente y de las sucursales de su alcance. ?nueva=<sucursal>
   abre el reporte rápido con esa tienda (desde Mis sucursales) e ?id= abre un
   ticket (desde Trabajos planificados, la campana o «Mis cambios»).
   Datos vacíos o incompletos no rompen la pantalla (cargaSegura + datosSeguros);
   si la API falla, «No pudimos cargar los datos» con «Reintentar».
   ?mock=vacio|incompleto|error|lento para probarlo (solo demo o desarrollo). */
export default async function Pagina({ searchParams }: { searchParams: Promise<{ nueva?: string; id?: string; mock?: string }> }) {
  const ctx = await contextoPortal("/portal/tickets");
  const sp = await searchParams;
  const d = await cargarTickets(ctx, modoPrueba(sp.mock));
  if (!d.ok) return <ErrorCarga titulo="Tickets" />;
  return (
    <Tickets
      tickets={d.tickets}
      sucursales={d.sucursales}
      ahora={d.ahora}
      contactos={d.contactos}
      nuevaInicial={typeof sp.nueva === "string" ? sp.nueva : null}
      abrirInicial={typeof sp.id === "string" ? sp.id : null}
      soloLectura={ctx.soloLectura}
    />
  );
}
