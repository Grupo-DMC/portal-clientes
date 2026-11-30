import { Visitas } from "@/components/portal/visitas/Visitas";
import { getRepos, hoySistema } from "@/lib/datos";
import { contextoPortal } from "@/lib/server/contexto";

export const metadata = { title: "Visitas" };

/* Visitas (prototipo: data-view="visitas"). La capa de datos entrega solo las
   visitas completadas del cliente y de las sucursales de su alcance; los filtros
   (búsqueda, región, comuna, mall, sucursal, técnico, fechas) se aplican en el
   navegador sobre esa lista, como el prototipo. ?sucursal= llega desde Mis sucursales. */
export default async function Pagina({ searchParams }: { searchParams: Promise<{ sucursal?: string }> }) {
  const ctx = await contextoPortal("/portal/visitas");
  const repos = getRepos();
  const [sp, hoy, cliente, sucursales, visitas] = await Promise.all([
    searchParams,
    hoySistema(),
    repos.clientes.obtenerCliente(ctx),
    // API: GET /portal/sucursales  (opciones de los filtros y «Sucursales visitadas»)
    repos.sucursales.listarSucursales(ctx),
    // API: GET /portal/visitas
    repos.visitas.listarVisitas(ctx, { estado: "completada" }),
  ]);

  return (
    <Visitas
      hoy={hoy}
      marcasCliente={cliente?.marcas ?? []}
      sucursales={sucursales}
      visitas={visitas.map((v) => ({
        folio: v.folio,
        fecha: v.fecha,
        sucursalId: v.sucursalId,
        motivo: v.motivo,
        inicio: v.inicio,
        termino: v.termino,
        tecnico: v.tecnico,
        ayudante: v.ayudante,
        problemas: v.problemas.length,
      }))}
      sucursalInicial={typeof sp.sucursal === "string" ? sp.sucursal : null}
    />
  );
}
