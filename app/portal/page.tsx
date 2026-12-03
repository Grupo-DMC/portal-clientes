import { Dashboard } from "@/components/portal/dashboard/Dashboard";
import { getRepos, hoySistema } from "@/lib/datos";
import { deTexto, DIA_MS } from "@/lib/datos/reglas/fechas";
import { tienePermiso } from "@/lib/datos/reglas/permisos";
import { contextoPortal } from "@/lib/server/contexto";

export const metadata = { title: "Dashboard" };

/* Dashboard del cliente (prototipo: data-view="dashboard"). Todo se lee en el
   servidor con el contexto de la sesión: la capa de datos ya entrega solo las
   sucursales, visitas y tickets del cliente y del alcance de la cuenta. */
export default async function Pagina() {
  const ctx = await contextoPortal("/portal");
  const repos = getRepos();
  const hoyTxt = await hoySistema();
  const hoy = deTexto(hoyTxt);
  const [cliente, sucursales, visitas, garantia] = await Promise.all([
    repos.clientes.obtenerCliente(ctx),
    repos.sucursales.listarSucursales(ctx),
    // API: GET /portal/visitas?anio=  (solo visitas completadas)
    repos.visitas.listarVisitas(ctx, { estado: "completada" }),
    repos.clientes.obtenerGarantia(ctx),
  ]);

  // Al cliente solo le llega lo que dibuja: las visitas del año en curso y las
  // de los últimos 30 días (el KPI «Mes» puede cruzar el cambio de año).
  const desde = Math.min(+new Date(hoy.getFullYear(), 0, 1), +hoy - 29 * DIA_MS);
  const visitasDash = visitas.filter((v) => +deTexto(v.fecha) >= desde && +deTexto(v.fecha) <= +hoy).map((v) => ({ fecha: v.fecha, sucursalId: v.sucursalId }));

  return (
    <Dashboard
      hoy={hoyTxt}
      // En la vista cliente el admin no es el destinatario del saludo: título neutro con el cliente.
      saludo={ctx.vistaCliente ? `Portal de ${cliente?.nombre ?? "este cliente"}` : `Hola, ${ctx.nombre.split(" ")[0] || ctx.nombre}`}
      cliente={cliente ? { nombre: cliente.nombre, razonSocial: cliente.razonSocial, rut: cliente.rut, logo: cliente.logo, marcas: cliente.marcas } : null}
      sucursales={sucursales.map((s) => ({ id: s.id, nombre: s.nombre, marca: s.marca, comuna: s.comuna, estado: s.estado, tickets: s.ticketsAbiertos, alta: s.ticketsAlta }))}
      visitas={visitasDash}
      garantia={garantia}
      puede={{ sucursales: tienePermiso(ctx, "suc"), tickets: tienePermiso(ctx, "tk") }}
    />
  );
}
