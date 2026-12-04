import { accesorioPanel, datosAdmin, principalPanel } from "@/components/panel/cargaPanel";
import { datosMini } from "@/components/panel/tickets/comunAdm";
import { AgendaAdm, type TrabajoNuevo } from "@/components/panel/trabajos/AgendaAdm";
import { normalizarTickets, normalizarTrabajos } from "@/components/portal/datosSeguros";
import { ErrorCarga } from "@/components/portal/EstadosCarga";
import { tkTipo, vigente } from "@/components/portal/tickets/comun";
import { ahoraTickets, getRepos } from "@/lib/datos";
import { contextoPanel } from "@/lib/server/contexto";
import { ErrorDePrueba, esperar, modoPrueba } from "@/lib/server/prueba";

export const metadata = { title: "Trabajos planificados" };

const texto = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

/* Agenda de trabajos de todos los clientes (prototipo: data-view="adm-trabajos").
   ?id= abre un trabajo. ?nuevo=1&cliente=&sucursal=&cot= abre «+ Agendar trabajo»
   prellenado (llega desde Cotizaciones). ?mock=vacio|error|lento (solo demo o desarrollo). */
export default async function Pagina({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await contextoPanel();
  const sp = await searchParams;
  const mock = modoPrueba(sp.mock);
  const repos = getRepos();
  const folio = sp.nuevo === "1" ? texto(sp.cot).toUpperCase() : "";
  const [datos, trabajos, tecnicos, tickets, cotizacion, ahora] = await Promise.all([
    principalPanel("trabajos.datos", ctx, () => datosAdmin(ctx)),
    // API: GET /admin/trabajos
    principalPanel("trabajos", ctx, async () => {
      if (mock === "lento") await esperar(2500);
      if (mock === "error") throw new ErrorDePrueba();
      return mock === "vacio" ? [] : normalizarTrabajos(await repos.trabajos.listarTrabajos(ctx));
    }),
    // API: GET /admin/catalogos/tecnicos
    accesorioPanel("tecnicos", ctx, () => repos.panel.tecnicos(ctx), []),
    // API: GET /admin/tickets  (los vigentes se pueden agendar)
    accesorioPanel("trabajos.tickets", ctx, async () => normalizarTickets(await repos.tickets.listarTickets(ctx)), []),
    // API: GET /admin/cotizaciones  (título e ítems de la que se va a instalar)
    folio ? accesorioPanel("trabajos.cotizacion", ctx, async () => (await repos.cotizaciones.listarCotizaciones(ctx)).find((c) => c.folio === folio) ?? null, null) : Promise.resolve(null),
    ahoraTickets(),
  ]);
  if (!datos || !trabajos) return <ErrorCarga titulo="Trabajos planificados" />;
  const { clientes, tiendas } = datosMini(datos);
  const nuevo: TrabajoNuevo | null =
    sp.nuevo === "1"
      ? {
          cliente: texto(sp.cliente),
          sucursal: texto(sp.sucursal),
          cot: folio,
          titulo: cotizacion?.titulo ?? "",
          tareas: (cotizacion?.items ?? []).map((i) => `${i.cantidad.toLocaleString("es-CL")} × ${i.descripcion}`).join("\n"),
        }
      : null;
  return (
    <AgendaAdm
      trabajos={trabajos}
      clientes={clientes}
      tiendas={tiendas}
      tecnicos={tecnicos}
      tickets={tickets.filter(vigente).map((t) => ({ id: t.id, clienteId: t.clienteId, sucursalId: t.sucursalId, tipo: tkTipo(t.tipos[0] ?? "")[1] }))}
      ahora={ahora}
      abrirInicial={texto(sp.id) || null}
      nuevoInicial={nuevo}
    />
  );
}
