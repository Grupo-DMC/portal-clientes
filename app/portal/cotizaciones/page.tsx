import { cargarComercial } from "@/components/portal/cargaSegura";
import { Comercial } from "@/components/portal/comercial/Comercial";
import { ErrorCarga } from "@/components/portal/EstadosCarga";
import { contextoPortal } from "@/lib/server/contexto";
import { modoPrueba } from "@/lib/server/prueba";

export const metadata = { title: "Cotizaciones y despachos" };

/* Cotizaciones y despachos (prototipo: data-view="cotizaciones"). La capa de
   datos entrega solo las cotizaciones, despachos y trabajos del cliente y de
   las sucursales de su alcance. ?folio= abre una cotización (p. ej. desde la campana).
   Datos vacíos o incompletos no rompen la pantalla; si la API falla, «No pudimos
   cargar los datos» con «Reintentar». ?mock=vacio|incompleto|error|lento (solo demo o desarrollo). */
export default async function Pagina({ searchParams }: { searchParams: Promise<{ folio?: string; mock?: string }> }) {
  const ctx = await contextoPortal("/portal/cotizaciones");
  const sp = await searchParams;
  const d = await cargarComercial(ctx, "cliente", modoPrueba(sp.mock));
  if (!d.ok) return <ErrorCarga titulo="Cotizaciones y despachos" />;
  const folio = typeof sp.folio === "string" ? sp.folio : null;
  return (
    <Comercial
      key={folio ?? ""}
      cotizaciones={d.cotizaciones}
      despachos={d.despachos}
      trabajos={d.trabajos}
      sucursales={d.sucursales}
      cliente={d.cliente}
      ejecutivo={d.ejecutivo}
      soloLectura={ctx.soloLectura}
      abrirInicial={folio}
    />
  );
}
