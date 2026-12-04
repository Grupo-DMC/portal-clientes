"use server";
// Server Actions del panel (bloque A). Tiendas con problemas: guardar estado y tipo (problemas.actualizarProblema) y agendar visita (problemas.agendarVisitaProblema).
import type { EstadoProblema } from "@/lib/datos/contratos/modulos";
import { accion, repos, txt } from "./_accion";

const ESTADOS: readonly string[] = ["abierto", "agendado", "repuesto", "resuelto"] satisfies EstadoProblema[];

// API: PATCH /admin/problemas/{id} {estado, tipo}
export async function guardarProblema(id: string, cambios: { estado?: string; tipo?: string }) {
  const estado = txt(cambios?.estado, 20);
  const tipo = txt(cambios?.tipo, 80);
  return accion((ctx) =>
    repos().problemas.actualizarProblema(ctx, txt(id, 20), {
      ...(ESTADOS.includes(estado) ? { estado: estado as EstadoProblema } : {}),
      ...(tipo ? { tipo } : {}),
    })
  );
}

// API: POST /admin/problemas/{id}/agendar
export async function agendarVisitaDeProblema(id: string) {
  return accion((ctx) => repos().problemas.agendarVisitaProblema(ctx, txt(id, 20)));
}
