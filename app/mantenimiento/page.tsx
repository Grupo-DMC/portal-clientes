import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { salir } from "@/app/actions/sesion";
import { mantenimientoDmc } from "@/lib/mantenimiento";
import { obtenerContexto } from "@/lib/server/contexto";

export const metadata: Metadata = { title: "Portal en mantenimiento" };
export const dynamic = "force-dynamic";

/* Pantalla única para las cuentas internas de DMC mientras MAINTENANCE_DMC_USERS=true. */
export default async function MantenimientoPage() {
  const ctx = await obtenerContexto();
  if (!ctx) redirect("/login");
  if (ctx.tipo !== "admin") redirect("/portal");
  if (!mantenimientoDmc()) redirect("/panel");
  return (
    <main className="lg-page">
      <section className="lg-card" aria-labelledby="mantT">
        <div className="lg-brand">
          {/* eslint-disable-next-line @next/next/no-img-element -- logo estático */}
          <img src="/pc/logo-dmc.png" alt="Grupo DMC" width={96} height={34} />
        </div>
        <h1 id="mantT">Portal en mantenimiento</h1>
        <p className="lg-sub">
          Hola, {ctx.nombre.split(" ")[0]}. Estamos preparando el portal para nuestros clientes y por ahora no está disponible para cuentas del equipo DMC. Gracias por tu paciencia.
        </p>
        <form action={salir}>
          <button className="btn-pri" type="submit" style={{ width: "100%" }}>
            Cerrar sesión
          </button>
        </form>
      </section>
    </main>
  );
}
