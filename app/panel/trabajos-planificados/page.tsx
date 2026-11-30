import { cargarTrabajos } from "@/components/portal/cargaSegura";
import { ErrorCarga } from "@/components/portal/EstadosCarga";
import { Trabajos } from "@/components/portal/trabajos/Trabajos";
import { getRepos } from "@/lib/datos";
import { contextoPanel } from "@/lib/server/contexto";
import { modoPrueba } from "@/lib/server/prueba";

export const metadata = { title: "Trabajos planificados" };

/* Trabajos planificados de todos los clientes, en solo lectura (calendario,
   lista, filtros por tipo, cliente y tienda, .ics). Agendar, reprogramar y
   cancelar (prototipo: adm-trabajos) llegan con la fase 14. Mismas garantías
   que la vista cliente ante datos vacíos, incompletos o con error.
   ?id= abre un trabajo · ?mock=vacio|incompleto|error|lento (solo demo o desarrollo). */
export default async function Pagina({ searchParams }: { searchParams: Promise<{ id?: string; mock?: string }> }) {
  const ctx = await contextoPanel();
  const sp = await searchParams;
  const [d, clientes] = await Promise.all([
    cargarTrabajos(ctx, "admin", modoPrueba(sp.mock)),
    // API: GET /admin/clientes (filtro por cliente)
    getRepos().panel.listarClientes(ctx).catch(() => []),
  ]);
  if (!d.ok) return <ErrorCarga titulo="Trabajos planificados" />;
  const id = typeof sp.id === "string" ? sp.id : null;
  return (
    <Trabajos
      key={id ?? ""}
      admin
      clientes={clientes.map((c) => ({ id: c.id, nombre: c.nombre })).sort((a, b) => a.nombre.localeCompare(b.nombre, "es"))}
      trabajos={d.trabajos}
      visitas={[]}
      sucursales={d.sucursales}
      ahora={d.ahora}
      cliente="dmc"
      soloLectura
      abrirInicial={id}
    />
  );
}
