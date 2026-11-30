import { redirect } from "next/navigation";
import { inicioCliente } from "@/lib/datos/reglas/permisos";
import { inicioEquipo } from "@/lib/mantenimiento";
import { obtenerContexto } from "@/lib/server/contexto";

export const dynamic = "force-dynamic";

/* Entrada única: envía a cada quien a su sitio según la sesión. */
export default async function Inicio() {
  const ctx = await obtenerContexto();
  if (!ctx) redirect("/login");
  if (ctx.tipo === "admin") redirect(ctx.vistaCliente ? "/portal" : inicioEquipo());
  redirect(inicioCliente(ctx.permisos));
}
