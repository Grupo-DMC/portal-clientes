import { datosAdmin, principalPanel } from "@/components/panel/cargaPanel";
import { ProveedorAdmin } from "@/components/panel/comun";
import { Malls } from "@/components/panel/malls/Malls";
import { ErrorCarga } from "@/components/portal/EstadosCarga";
import { contextoPanel } from "@/lib/server/contexto";

export const metadata = { title: "Malls" };

/* Malls (prototipo: data-view="adm-malls"). ?id= abre el detalle de un mall. */
export default async function Pagina({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const ctx = await contextoPanel();
  const [sp, datos] = await Promise.all([searchParams, principalPanel("malls", ctx, () => datosAdmin(ctx))]);
  if (!datos) return <ErrorCarga titulo="Malls" />;
  const id = typeof sp.id === "string" && datos.malls.some((m) => m.id === sp.id) ? sp.id : null;
  return (
    <ProveedorAdmin datos={datos}>
      <Malls idInicial={id} />
    </ProveedorAdmin>
  );
}
