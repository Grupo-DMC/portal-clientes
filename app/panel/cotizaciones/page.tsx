import type { ClienteCom, Tienda } from "@/components/panel/comercial/comun";
import { ComercialAdm } from "@/components/panel/comercial/ComercialAdm";
import { accesorioPanel } from "@/components/panel/cargaPanel";
import { cargarComercial } from "@/components/portal/cargaSegura";
import { ErrorCarga } from "@/components/portal/EstadosCarga";
import { ahoraTickets, getRepos } from "@/lib/datos";
import type { CatalogoComercial, ClienteAdm } from "@/lib/datos/contratos/modulos";
import { contextoPanel } from "@/lib/server/contexto";
import { modoPrueba } from "@/lib/server/prueba";

export const metadata = { title: "Cotizaciones y despachos" };

/* Cotizaciones, solicitudes y despachos de todos los clientes (prototipo:
   adm-cotizaciones). ?folio= abre una cotización y ?guia= un despacho ·
   ?mock=vacio|incompleto|error|lento (solo demo o desarrollo). */
export default async function Pagina({ searchParams }: { searchParams: Promise<{ folio?: string; guia?: string; mock?: string }> }) {
  const ctx = await contextoPanel();
  const sp = await searchParams;
  const [d, catalogo, clientesAdm, ahora] = await Promise.all([
    cargarComercial(ctx, "admin", modoPrueba(sp.mock)),
    // API: GET /admin/catalogos/comercial
    accesorioPanel<CatalogoComercial | null>("catalogoComercial", ctx, () => getRepos().panel.catalogoComercial(ctx), null),
    // API: GET /admin/clientes
    accesorioPanel<ClienteAdm[]>("clientes", ctx, () => getRepos().panel.listarClientes(ctx), []),
    ahoraTickets(),
  ]);
  if (!d.ok) return <ErrorCarga titulo="Cotizaciones y despachos" />;

  const clientes: Record<string, ClienteCom> = Object.fromEntries(
    clientesAdm.map((c) => [c.id, { nombre: c.nombre, razonSocial: c.razonSocial, rut: c.rut, cotizable: c.estado === "activo" && !c.prueba }])
  );
  // La lista de la administración trae «Cliente · local»: aquí el cliente ya va aparte.
  const tiendas: Tienda[] = d.sucursales.map((s) => {
    const prefijo = `${clientes[s.clienteId ?? ""]?.nombre ?? "Cliente"} · `;
    return { id: s.id, nombre: s.nombre.startsWith(prefijo) ? s.nombre.slice(prefijo.length) : s.nombre, comuna: s.comuna, activa: s.activa, clienteId: s.clienteId };
  });

  return (
    <ComercialAdm
      cotizaciones={d.cotizaciones}
      despachos={d.despachos}
      trabajos={d.trabajos}
      tiendas={tiendas}
      clientes={clientes}
      catalogo={catalogo}
      ahora={ahora}
      abrirInicial={{ folio: typeof sp.folio === "string" ? sp.folio : null, guia: typeof sp.guia === "string" ? sp.guia : null }}
    />
  );
}
