// Reglas de los formularios de la agenda de la administración (prototipo:
// twHoras, twDurs, twNuevo y su validación). Las usan la pantalla y las Server
// Actions: los mismos textos en los dos lados.
import type { OrigenTrabajo } from "@/lib/datos/contratos/modulos";
import type { DatosTrabajoAdm } from "@/lib/datos/repos";
import { aFecha, deTexto, DIA_MS, hhmm } from "@/lib/datos/reglas/fechas";

/** 07:00 a 19:00, cada 30 minutos. */
export const HORAS = Array.from({ length: 25 }, (_, i) => hhmm(7 * 60 + i * 30));
export const DURACIONES = [30, 45, 60, 90, 120, 180, 240, 300, 480];
export const DIAS_AGENDA = 180;
export const RE_FOLIO_COT = /^COT-\d{4}-\d{3,5}$/;

/** Título, tareas y duración que propone cada origen. */
export const POR_ORIGEN: Record<OrigenTrabajo, { titulo: string; tareas: string; duracion: number }> = {
  plan: { titulo: "Calibración de antenas", tareas: "Calibración de sensibilidad TX/RX\nPrueba con etiquetas de la tienda\nActa firmada al cierre", duracion: 45 },
  cot: { titulo: "", tareas: "", duracion: 120 },
  tk: { titulo: "Revisión en terreno", tareas: "Diagnóstico en terreno\nReparación si es posible en la visita", duracion: 60 },
};

export const ERR_FECHA = "Elige la fecha.";

/** ¿La fecha (AAAA-MM-DD) cabe en la agenda: desde hoy y hasta 180 días más? */
export const fechaDeAgenda = (fecha: string, hoy: string) => /^\d{4}-\d{2}-\d{2}$/.test(fecha) && fecha >= hoy && fecha <= aFecha(new Date(+deTexto(hoy) + DIAS_AGENDA * DIA_MS));

/** Errores por campo de «+ Agendar trabajo»; objeto vacío = se puede agendar. */
export function validarTrabajo(x: DatosTrabajoAdm, hoy: string): Record<string, string> {
  const e: Record<string, string> = {};
  if (!x.clienteId) e.cliente = "Elige el cliente.";
  else if (!x.sucursalId) e.sucursal = "Elige la tienda.";
  if (x.titulo.trim().length < 4) e.titulo = "Escribe qué trabajo es.";
  if (x.origen === "cot" && !RE_FOLIO_COT.test(x.folio ?? "")) e.folio = "Usa el formato COT-2026-0450.";
  if (x.origen === "tk" && !x.ticketId) e.ticket = "Elige el ticket.";
  if (!x.tecnico) e.tecnico = "Elige el técnico.";
  const [fecha, resto = ""] = x.inicio.split("T");
  if (!fechaDeAgenda(fecha, hoy)) e.fecha = ERR_FECHA;
  if (!HORAS.includes(resto.slice(0, 5))) e.hora = "Elige la hora.";
  if (!(Number.isInteger(x.duracion) && x.duracion >= 30 && x.duracion <= 480)) e.duracion = "Elige la duración.";
  return e;
}
