import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { entrarComo } from "@/app/actions/sesion";
import { getRepos, hoySistema, usandoDemo } from "@/lib/datos";
import { iniciales } from "@/lib/datos/reglas/texto";
import { obtenerContexto } from "@/lib/server/contexto";
import { esEntornoLocal } from "./entorno";
import { FormularioLogin } from "./FormularioLogin";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Ingresar" };

/* Login con el diseño del prototipo (no está en él: ver diferencias de la fase 1).
   En demo no se valida contra la BD y se puede «Entrar como» una cuenta demo. */
export default async function LoginPage() {
  if (await obtenerContexto()) redirect("/");
  const demo = usandoDemo();
  const [cuentas, local, hoy] = await Promise.all([demo ? getRepos().cuentas.listarCuentasDemo() : Promise.resolve([]), esEntornoLocal(), hoySistema()]);

  return (
    <>
      {demo && !local && <div className="lg-aviso" role="note">Entorno de demostración: no usar datos reales</div>}
      <main className="lg-page">
        <section className="lg-card" aria-labelledby="lgT">
          <div className="lg-brand">
            {/* eslint-disable-next-line @next/next/no-img-element -- logo estático */}
            <img src="/pc/logo-dmc.png" alt="Grupo DMC" width={96} height={34} />
            {demo && <span className="lg-tag">Datos demo</span>}
          </div>
          <FormularioLogin demo={demo} />
          {demo && cuentas.length > 0 && (
            <div className="lg-demo">
              <h2>Entrar como</h2>
              <p>Cuentas de demostración. En el modo demo sirve cualquier contraseña.</p>
              <ul>
                {cuentas.map((c) => (
                  <li key={c.id}>
                    <form action={entrarComo}>
                      <input type="hidden" name="cuenta" value={c.id} />
                      <button type="submit">
                        <span className="sb-av">{iniciales(c.nombre).slice(0, 1)}</span>
                        <div>
                          <b>{c.nombre}</b>
                          <small>
                            {c.rolTexto}
                            {c.clienteNombre ? ` de ${c.clienteNombre}` : ""} · {c.alcanceTexto}
                          </small>
                        </div>
                        <code>{c.usuario && c.tipo === "cliente" ? c.usuario : c.correo}</code>
                      </button>
                    </form>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </main>
      <p className="lg-foot" style={{ marginTop: -18, paddingBottom: 24 }}>
        © {hoy.slice(0, 4)} <b>Grupo DMC</b>, Ideas Tecnológicas de Seguridad
      </p>
    </>
  );
}
