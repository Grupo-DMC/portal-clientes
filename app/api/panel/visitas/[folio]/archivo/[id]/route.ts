import { contextoApiPanel } from "@/lib/server/apiPanel";
import { responderArchivo } from "../../../../../visitaArchivos";

// GET /api/panel/visitas/:folio/archivo/:id[?mini=1] — una foto o un video de la
// visita, para verlo en su panel. Solo equipo DMC; solo el material para el cliente.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ folio: string; id: string }> }) {
  const auth = await contextoApiPanel();
  if ("rechazo" in auth) return auth.rechazo;
  return responderArchivo(req, auth.ctx, params);
}
