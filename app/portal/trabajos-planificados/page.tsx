import { cargarTrabajos } from "@/components/portal/cargaSegura";
import { ErrorCarga } from "@/components/portal/EstadosCarga";
import { Trabajos } from "@/components/portal/trabajos/Trabajos";
import { contextoPortal } from "@/lib/server/contexto";
import { modoPrueba } from "@/lib/server/prueba";

export const metadata = { title: "Trabajos planificados" };

/* Trabajos planificados (prototipo: data-view="trabajos"). La capa de datos
   entrega los trabajos del cliente y de las sucursales de su alcance (sistema de
   coordinación + cotizaciones aprobadas) y las visitas realizadas que el
   calendario muestra en los días pasados. ?id= abre un trabajo.
   Datos vacíos o incompletos no rompen la pantalla (cargaSegura + datosSeguros);
   si la API falla, «No pudimos cargar los datos» con «Reintentar».
   ?mock=vacio|incompleto|error|lento para probarlo (solo demo o desarrollo). */
export default async function Pagina({ searchParams }: { searchParams: Promise<{ id?: string; mock?: string }> }) {
  const ctx = await contextoPortal("/portal/trabajos-planificados");
  const sp = await searchParams;
  const d = await cargarTrabajos(ctx, "cliente", modoPrueba(sp.mock));
  if (!d.ok) return <ErrorCarga titulo="Trabajos planificados" />;
  const id = typeof sp.id === "string" ? sp.id : null;
  return (
    <Trabajos
      key={id ?? ""}
      trabajos={d.trabajos}
      visitas={d.visitas}
      sucursales={d.sucursales}
      ahora={d.ahora}
      cliente={d.cliente || "cliente"}
      soloLectura={ctx.soloLectura}
      abrirInicial={id}
    />
  );
}
