import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { cargarShell } from "@/components/shell/cargarShell";
import { Shell } from "@/components/shell/Shell";
import { mantenimientoDmc, RUTA_MANTENIMIENTO } from "@/lib/mantenimiento";
import { obtenerContexto } from "@/lib/server/contexto";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: { template: "%s · Portal de clientes · Admin · Grupo DMC", default: "Portal de clientes · Admin · Grupo DMC" } };

/* Administración (equipo DMC). Mismo shell que el portal, con el menú de admin. */
export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const ctx = await obtenerContexto();
  if (!ctx) redirect("/login");
  if (ctx.tipo !== "admin") redirect("/portal");
  if (ctx.vistaCliente) redirect("/portal");
  if (mantenimientoDmc()) redirect(RUTA_MANTENIMIENTO);
  const props = await cargarShell(ctx, "admin");
  return <Shell {...props}>{children}</Shell>;
}
