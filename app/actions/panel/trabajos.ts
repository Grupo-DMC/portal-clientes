"use server";
// Server Actions del panel · Trabajos planificados: agendar, marcar confirmado,
// reprogramar o proponer fecha, y cancelar (trabajos.*).
import { ERR_FECHA, validarTrabajo } from "@/components/panel/trabajos/reglas";
import { hoySistema } from "@/lib/datos";
import type { CambiosTrabajo, DatosTrabajoAdm } from "@/lib/datos/repos";
import { accion, repos, txt } from "./_accion";

const duracion = (v: unknown) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? n : 0;
};

/** API: POST /admin/trabajos {cliente, sucursal, origen, folio, titulo, tareas, inicio, duracion, tecnico, apoyo, estado} */
export async function agendarTrabajo(x: DatosTrabajoAdm) {
  return accion(async (ctx) => {
    const origen = x?.origen === "cot" || x?.origen === "tk" ? x.origen : "plan";
    const tecnico = txt(x?.tecnico, 20);
    const apoyo = txt(x?.apoyo, 20);
    const datos: DatosTrabajoAdm = {
      clienteId: txt(x?.clienteId, 20),
      sucursalId: txt(x?.sucursalId, 20),
      origen,
      ...(origen === "cot" ? { folio: txt(x?.folio, 20).toUpperCase() } : {}),
      ...(origen === "tk" ? { ticketId: txt(x?.ticketId, 20) } : {}),
      titulo: txt(x?.titulo, 80),
      tareas: (Array.isArray(x?.tareas) ? x.tareas : []).map((t) => txt(t, 200)).filter(Boolean).slice(0, 20),
      inicio: txt(x?.inicio, 19),
      duracion: duracion(x?.duracion),
      tecnico,
      apoyo: apoyo && apoyo !== tecnico ? apoyo : null,
      estado: x?.estado === "conf" ? "conf" : "prop",
    };
    const campos = validarTrabajo(datos, await hoySistema());
    if (Object.keys(campos).length) return { ok: false, error: "Revisa los datos marcados.", campos };
    return repos().trabajos.agendarTrabajo(ctx, datos);
  });
}

/** API: POST /admin/trabajos/{id}/confirmado */
export async function marcarConfirmado(id: string) {
  return accion((ctx) => repos().trabajos.marcarConfirmado(ctx, txt(id, 40)));
}

/** API: PATCH /admin/trabajos/{id} {fecha, hora, duracion, tecnico, apoyo, coordinado} */
export async function reprogramarTrabajo(id: string, x: CambiosTrabajo) {
  return accion(async (ctx) => {
    const tecnico = txt(x?.tecnico, 20);
    const apoyo = txt(x?.apoyo, 20);
    const c: CambiosTrabajo = { fecha: txt(x?.fecha, 10), hora: txt(x?.hora, 5), duracion: duracion(x?.duracion), tecnico, apoyo: apoyo && apoyo !== tecnico ? apoyo : null, coordinado: x?.coordinado === true };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(c.fecha)) return { ok: false, error: ERR_FECHA, campos: { fecha: ERR_FECHA } };
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(c.hora)) return { ok: false, error: "Elige la hora.", campos: { hora: "Elige la hora." } };
    // 30 a 480 en el selector; una duración que ya venía fuera de ahí se puede conservar.
    if (c.duracion < 15 || c.duracion > 1440) return { ok: false, error: "Elige la duración.", campos: { duracion: "Elige la duración." } };
    if (!tecnico) return { ok: false, error: "Elige el técnico.", campos: { tecnico: "Elige el técnico." } };
    return repos().trabajos.reprogramarTrabajo(ctx, txt(id, 40), c);
  });
}

/** API: DELETE /admin/trabajos/{id}  (baja lógica) */
export async function cancelarTrabajo(id: string) {
  return accion((ctx) => repos().trabajos.cancelarTrabajo(ctx, txt(id, 40)));
}
