import { Credenciales } from "@/components/portal/credenciales/Credenciales";
import { sucursalesMini } from "@/components/portal/servidor";
import { getRepos } from "@/lib/datos";
import { tienePermiso } from "@/lib/datos/reglas/permisos";
import { normalizar } from "@/lib/datos/reglas/texto";
import { contextoPortal } from "@/lib/server/contexto";

export const metadata = { title: "Credenciales de locales" };

/* Credenciales de locales (prototipo: data-view="credenciales"): las cuentas de
   la empresa del cliente, por tienda y por cuenta, y los roles con sus permisos.
   Verla exige «cred»; crear y editar cuentas, «usr»; cambiar el tipo de una
   cuenta, además «rol» (y nunca en la vista cliente del admin). La capa de datos entrega solo las tiendas del alcance y
   las cuentas que ven alguna de ellas. */
export default async function Pagina() {
  const ctx = await contextoPortal("/portal/credenciales");
  const repos = getRepos();
  const [tiendas, cuentas, roles, cliente] = await Promise.all([
    sucursalesMini(ctx),
    // API: GET /portal/cuentas
    repos.cuentas.listarCuentas(ctx),
    // API: GET /portal/roles
    repos.cuentas.listarRoles(ctx),
    repos.clientes.obtenerCliente(ctx),
  ]);
  const nombre = cliente?.nombre ?? "";
  return (
    <Credenciales
      cuentas={cuentas}
      roles={roles}
      tiendas={tiendas}
      yoId={ctx.cuentaId}
      cliente={nombre}
      marca={normalizar(nombre).replace(/[^a-z0-9]+/g, "") || "local"}
      puedeEditar={!ctx.soloLectura && tienePermiso({ tipo: "cliente", permisos: ctx.permisos }, "usr")}
      puedeRol={!ctx.soloLectura && tienePermiso({ tipo: "cliente", permisos: ctx.permisos }, "rol")}
    />
  );
}
