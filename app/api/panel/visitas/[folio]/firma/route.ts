import { contextoApiPanel } from "@/lib/server/apiPanel";
import { responderFirma } from "../../../../visitaArchivos";

// GET /api/panel/visitas/:folio/firma — imagen de la firma de «Recepción conforme».
// Solo equipo DMC.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ folio: string }> }) {
  const auth = await contextoApiPanel();
  if ("rechazo" in auth) return auth.rechazo;
  return responderFirma(auth.ctx, params);
}
