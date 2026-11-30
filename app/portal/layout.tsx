import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { cargarShell } from "@/components/shell/cargarShell";
import { Shell } from "@/components/shell/Shell";
import { obtenerContexto } from "@/lib/server/contexto";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: { template: "%s · Portal de clientes · Grupo DMC", default: "Portal de clientes · Grupo DMC" } };

/* Portal del cliente. La sesión se valida aquí otra vez (proxy.ts es la primera barrera)
   y el menú se arma con los permisos del rol. El admin entra solo en la vista cliente. */
export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const ctx = await obtenerContexto();
  if (!ctx) redirect("/login");
  if (ctx.tipo === "admin" && !ctx.vistaCliente) redirect("/panel");
  const props = await cargarShell(ctx, "cliente");
  return <Shell {...props}>{children}</Shell>;
}
