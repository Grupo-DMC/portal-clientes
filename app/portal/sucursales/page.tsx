import { MisSucursales } from "@/components/portal/sucursales/MisSucursales";
import { getRepos, hoySistema } from "@/lib/datos";
import { tienePermiso } from "@/lib/datos/reglas/permisos";
import { contextoPortal } from "@/lib/server/contexto";

export const metadata = { title: "Mis sucursales" };

/* Mis sucursales (prototipo: data-view="mis-sucursales"). La capa de datos ya
   entrega solo las sucursales y visitas del cliente y del alcance de la cuenta.
   ?k= llega desde el dashboard (KPI activo) e ?id= abre el detalle de una sucursal. */
export default async function Pagina({ searchParams }: { searchParams: Promise<{ k?: string; id?: string }> }) {
  const ctx = await contextoPortal("/portal/sucursales");
  const repos = getRepos();
  const [sp, hoy, cliente, sucursales, visitas, garantia] = await Promise.all([
    searchParams,
    hoySistema(),
    repos.clientes.obtenerCliente(ctx),
    // API: GET /portal/sucursales
    repos.sucursales.listarSucursales(ctx),
    // API: GET /portal/visitas?sucursal=  (historial del detalle; solo completadas)
    tienePermiso(ctx, "vis") ? repos.visitas.listarVisitas(ctx, { estado: "completada" }) : Promise.resolve([]),
    repos.clientes.obtenerGarantia(ctx),
  ]);

  return (
    <MisSucursales
      hoy={hoy}
      marcasCliente={cliente?.marcas ?? []}
      sucursales={sucursales}
      visitas={visitas.map((v) => ({ folio: v.folio, fecha: v.fecha, sucursalId: v.sucursalId, motivo: v.motivo, tecnico: v.tecnico.nombre }))}
      conGarantia={!!garantia}
      puede={{ visitas: tienePermiso(ctx, "vis"), tickets: tienePermiso(ctx, "tk") }}
      kInicial={typeof sp.k === "string" ? sp.k : ""}
      idInicial={typeof sp.id === "string" ? sp.id : null}
      soloLectura={ctx.soloLectura}
    />
  );
}
