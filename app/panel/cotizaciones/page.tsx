import { cargarComercial } from "@/components/portal/cargaSegura";
import { Comercial } from "@/components/portal/comercial/Comercial";
import { ErrorCarga } from "@/components/portal/EstadosCarga";
import { contextoPanel } from "@/lib/server/contexto";
import { modoPrueba } from "@/lib/server/prueba";

export const metadata = { title: "Cotizaciones y despachos" };

/* Cotizaciones, solicitudes y despachos de todos los clientes, en solo lectura
   (indicadores, pestañas, filtros, buscador, filtro por cliente y detalle).
   Crear, recordar, extender o anular cotizaciones y agendar despachos
   (prototipo: adm-cotizaciones) llegan con la fase 16. Mismas garantías que la
   vista cliente ante datos vacíos, incompletos o con error.
   ?folio= abre una cotización · ?mock=vacio|incompleto|error|lento (solo demo o desarrollo). */
export default async function Pagina({ searchParams }: { searchParams: Promise<{ folio?: string; mock?: string }> }) {
  const ctx = await contextoPanel();
  const sp = await searchParams;
  const d = await cargarComercial(ctx, "admin", modoPrueba(sp.mock));
  if (!d.ok) return <ErrorCarga titulo="Cotizaciones y despachos" />;
  const folio = typeof sp.folio === "string" ? sp.folio : null;
  return (
    <Comercial
      key={folio ?? ""}
      admin
      clientes={d.clientes}
      cotizaciones={d.cotizaciones}
      despachos={d.despachos}
      trabajos={d.trabajos}
      sucursales={d.sucursales}
      cliente={d.cliente}
      ejecutivo={d.ejecutivo}
      soloLectura
      abrirInicial={folio}
    />
  );
}
