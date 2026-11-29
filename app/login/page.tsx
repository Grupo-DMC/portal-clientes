import { redirect } from "next/navigation";
import Login, { type CuentaEntrarComo } from "@/components/login/Login";
import { getRepos, usandoDemo } from "@/lib/datos";
import { obtenerContexto } from "@/lib/server/contexto";
import { esEntornoLocal } from "./entorno";

export const metadata = { title: "Ingresar" };
export const dynamic = "force-dynamic";

/* Login existente del sistema (diseño sin cambios). En demo no se valida la
   contraseña contra la BD y aparece «Entrar como» con las cuentas demo. */
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const sp = await searchParams;
  if (await obtenerContexto()) redirect("/");

  const demo = usandoDemo();
  const [cuentas, local] = await Promise.all([demo ? getRepos().cuentas.listarCuentasDemo() : Promise.resolve([]), esEntornoLocal()]);
  const entrarComo: CuentaEntrarComo[] = cuentas.map((c) => ({
    id: c.id,
    nombre: c.nombre,
    detalle: `${c.rolTexto}${c.clienteNombre ? ` de ${c.clienteNombre}` : ""} · ${c.alcanceTexto}`,
    acceso: c.usuario && c.tipo === "cliente" ? c.usuario : c.correo,
  }));

  return <Login loggedOut={sp.salio === "1"} avisoDemo={demo && !local} cuentasDemo={entrarComo} />;
}
