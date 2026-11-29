import type { Metadata } from "next";
import Link from "next/link";
import { getRepos, usandoDemo } from "@/lib/datos";
import { esEntornoLocal } from "../entorno";
import { FormularioRestablecer } from "./FormularioRestablecer";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Crear contraseña nueva" };

/* Paso final de «¿Olvidaste tu contraseña?»: el enlace sirve una sola vez. */
export default async function RestablecerPage({ searchParams }: { searchParams: Promise<{ t?: string }> }) {
  const { t = "" } = await searchParams;
  const [vigente, local] = await Promise.all([t ? getRepos().cuentas.tokenVigente(t) : Promise.resolve(false), esEntornoLocal()]);
  return (
    <>
      {usandoDemo() && !local && <div className="lg-aviso" role="note">Entorno de demostración: no usar datos reales</div>}
      <main className="lg-page">
        <section className="lg-card" aria-labelledby="lgT">
          <div className="lg-brand">
            {/* eslint-disable-next-line @next/next/no-img-element -- logo estático */}
            <img src="/pc/logo-dmc.png" alt="Grupo DMC" width={96} height={34} />
          </div>
          {vigente ? (
            <FormularioRestablecer token={t} />
          ) : (
            <>
              <h1 id="lgT">Este enlace ya no sirve</h1>
              <p className="lg-sub">Los enlaces para crear una contraseña nueva se usan una sola vez y vencen en 1 hora. Pide uno nuevo desde el ingreso.</p>
              <Link className="btn-pri" href="/login" style={{ display: "block", textAlign: "center", textDecoration: "none" }}>
                Volver a ingresar
              </Link>
            </>
          )}
        </section>
      </main>
    </>
  );
}
