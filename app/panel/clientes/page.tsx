import { accesorioPanel, datosAdmin, principalPanel } from "@/components/panel/cargaPanel";
import { Clientes } from "@/components/panel/clientes/Clientes";
import { ProveedorAdmin } from "@/components/panel/comun";
import { ErrorCarga } from "@/components/portal/EstadosCarga";
import { getRepos } from "@/lib/datos";
import { contextoPanel } from "@/lib/server/contexto";

export const metadata = { title: "Clientes" };

/* Clientes (prototipo: data-view="adm-clientes"). */
export default async function Pagina() {
  const ctx = await contextoPanel();
  const [datos, cuentas] = await Promise.all([
    principalPanel("clientes", ctx, () => datosAdmin(ctx)),
    // API: GET /admin/cuentas  (solo para el aviso de «¿Desactivar?»: cuántas cuentas no suspendidas quedan sin entrar)
    accesorioPanel("clientes.cuentas", ctx, () => getRepos().panel.listarCuentas(ctx), undefined),
  ]);
  if (!datos) return <ErrorCarga titulo="Clientes" />;
  return (
    <ProveedorAdmin datos={datos} cuentas={cuentas}>
      <Clientes />
    </ProveedorAdmin>
  );
}
