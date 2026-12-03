import { datosAdmin, principalPanel } from "@/components/panel/cargaPanel";
import { ProveedorAdmin } from "@/components/panel/comun";
import { Sucursales } from "@/components/panel/sucursales/Sucursales";
import { ErrorCarga } from "@/components/portal/EstadosCarga";
import { contextoPanel } from "@/lib/server/contexto";

export const metadata = { title: "Sucursales" };

/* Sucursales de todos los clientes (prototipo: data-view="adm-sucursales").
   ?id= abre el detalle de una sucursal y ?mall= filtra por mall («Ver sus sucursales»). */
export default async function Pagina({ searchParams }: { searchParams: Promise<{ id?: string; mall?: string }> }) {
  const ctx = await contextoPanel();
  const [sp, datos] = await Promise.all([searchParams, principalPanel("sucursales", ctx, () => datosAdmin(ctx))]);
  if (!datos) return <ErrorCarga titulo="Sucursales" />;
  const id = typeof sp.id === "string" && datos.sucursales.some((s) => s.id === sp.id) ? sp.id : null;
  const mall = typeof sp.mall === "string" && datos.malls.some((m) => m.id === sp.mall) ? sp.mall : null;
  return (
    <ProveedorAdmin datos={datos} sucursalInicial={id}>
      <Sucursales mallInicial={mall} />
    </ProveedorAdmin>
  );
}
