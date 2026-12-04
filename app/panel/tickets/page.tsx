import { accesorioPanel, datosAdmin, principalPanel } from "@/components/panel/cargaPanel";
import { datosMini } from "@/components/panel/tickets/comunAdm";
import { TicketsAdm } from "@/components/panel/tickets/TicketsAdm";
import { normalizarTickets } from "@/components/portal/datosSeguros";
import { ErrorCarga } from "@/components/portal/EstadosCarga";
import { ahoraTickets, getRepos } from "@/lib/datos";
import { contextoPanel } from "@/lib/server/contexto";
import { ErrorDePrueba, esperar, modoPrueba } from "@/lib/server/prueba";

export const metadata = { title: "Tickets" };

const texto = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

/* Tickets de todos los clientes (prototipo: data-view="adm-tickets").
   ?id= abre un ticket y ?nuevo=1&cliente=&sucursal= el formulario «+ Nuevo ticket».
   ?mock=vacio|error|lento (solo demo o desarrollo). */
export default async function Pagina({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await contextoPanel();
  const sp = await searchParams;
  const mock = modoPrueba(sp.mock);
  const repos = getRepos();
  const [datos, tickets, tecnicos, ahora] = await Promise.all([
    principalPanel("tickets.datos", ctx, () => datosAdmin(ctx)),
    // API: GET /admin/tickets
    principalPanel("tickets", ctx, async () => {
      if (mock === "lento") await esperar(2500);
      if (mock === "error") throw new ErrorDePrueba();
      return mock === "vacio" ? [] : normalizarTickets(await repos.tickets.listarTickets(ctx));
    }),
    // API: GET /admin/catalogos/tecnicos
    accesorioPanel("tecnicos", ctx, () => repos.panel.tecnicos(ctx), []),
    ahoraTickets(),
  ]);
  if (!datos || !tickets) return <ErrorCarga titulo="Tickets" />;
  const { clientes, tiendas } = datosMini(datos);
  return (
    <TicketsAdm
      tickets={tickets}
      clientes={clientes}
      tiendas={tiendas}
      tecnicos={tecnicos}
      ahora={ahora}
      abrirInicial={texto(sp.id) || null}
      nuevoInicial={sp.nuevo === "1" ? { cliente: texto(sp.cliente), sucursal: texto(sp.sucursal) } : null}
    />
  );
}
