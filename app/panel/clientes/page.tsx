import { Clientes } from "@/components/panel/clientes/Clientes";
import { ProveedorAdmin } from "@/components/panel/comun";
import { cargarDatosAdmin } from "@/components/panel/servidor";
import { contextoPanel } from "@/lib/server/contexto";

export const metadata = { title: "Clientes" };

/* Clientes (prototipo: data-view="adm-clientes"). */
export default async function Pagina() {
  const ctx = await contextoPanel();
  const datos = await cargarDatosAdmin(ctx);
  return (
    <ProveedorAdmin datos={datos}>
      <Clientes />
    </ProveedorAdmin>
  );
}
