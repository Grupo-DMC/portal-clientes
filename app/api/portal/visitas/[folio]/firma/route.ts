import { contextoApiCliente } from "@/lib/server/apiCliente";
import { responderFirma } from "../../../../visitaArchivos";

// GET /api/portal/visitas/:folio/firma — imagen de la firma de «Recepción conforme».
// Mismo permiso y alcance que el detalle de la visita.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ folio: string }> }) {
  const auth = await contextoApiCliente("vis");
  if ("rechazo" in auth) return auth.rechazo;
  return responderFirma(auth.ctx, params);
}
