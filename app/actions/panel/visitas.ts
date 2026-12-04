"use server";
// Server Actions del panel (bloque A). Visitas: «Mostrar RUT completo» (visitas.rutFirmaCompleto, que queda en la auditoría).
import { accion, repos, txt } from "./_accion";

// API: POST /admin/visitas/{folio}/firma/rut
export async function verRutFirma(folio: string) {
  return accion((ctx) => repos().visitas.rutFirmaCompleto(ctx, txt(folio, 20)));
}
