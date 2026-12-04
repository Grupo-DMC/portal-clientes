// Piezas comunes de los trabajos planificados (portal del cliente y agenda de
// la administración): tipos por origen y textos de duración, hora y técnico.
// Funciones puras: sirven en el servidor y en el navegador.
import type { Trabajo } from "@/lib/datos/contratos/modulos";
import { deTexto, hhmm } from "@/lib/datos/reglas/fechas";
import { conFecha } from "../datosSeguros";

export const TIPOS: Record<string, { l: string; c: string; o: string }> = {
  plan: { l: "Calibración del plan", c: "#6a4ce2", o: "Plan de calibración" },
  cot: { l: "Trabajo cotizado", c: "#f47230", o: "Cotización aprobada" },
  tk: { l: "Visita por ticket", c: "#257de0", o: "Ticket" },
  real: { l: "Visita realizada", c: "#b9b0c2", o: "Acta" },
};
/** Origen o estado que la pantalla no conoce: etiqueta neutra, nunca un error. */
const TIPO_NEUTRO = { l: "Otro trabajo", c: "#8e8696", o: "Sin dato" };
export const tipoDe = (o: string) => TIPOS[o] ?? TIPO_NEUTRO;
export const ESTADO_NEUTRO: [string, string] = ["off", "Sin dato"];
export const durTxt = (m: number) => (!m ? "Duración sin dato" : m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? " " + (m % 60) + " min" : ""}` : `${m} min`);
export const minDia = (d: Date) => d.getHours() * 60 + d.getMinutes();
export const valido = (x: Trabajo) => conFecha(x.inicio);
export const horaTxt = (x: Trabajo) => {
  if (!valido(x)) return "—";
  const i = deTexto(x.inicio);
  return `${hhmm(minDia(i))}${x.duracion ? "–" + hhmm(minDia(i) + x.duracion) : ""}`;
};
export const tituloDe = (x: Trabajo) => x.titulo || "Trabajo sin título";
export const tecnicoDe = (x: Trabajo) => x.tecnico.nombre || "Técnico sin asignar";
