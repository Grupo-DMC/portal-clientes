import { contextoApiCliente } from "@/lib/server/apiCliente";
import { responderArchivo } from "../../../../../visitaArchivos";

// GET /api/portal/visitas/:folio/archivo/:id[?mini=1] — una foto o un video de la
// visita, para verlo en la página. Mismo permiso y alcance que el detalle de la visita.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ folio: string; id: string }> }) {
  const auth = await contextoApiCliente("vis");
  if ("rechazo" in auth) return auth.rechazo;
  return responderArchivo(req, auth.ctx, params);
}
