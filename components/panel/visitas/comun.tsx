import type { Visita } from "@/lib/datos/contratos/modulos";
import { DIAS_L, deTexto, DIA_MS, hhmm, MESES_L } from "@/lib/datos/reglas/fechas";

// Textos de la lista y del panel de visitas de la administración (prototipo:
// AV_EST, avLleg y avDia). Un inicio en 0 significa «sin hora».

export const AV_EST: Record<Visita["estado"], [string, string]> = {
  programada: ["prog", "Programada"],
  "en curso": ["cur", "En curso"],
  completada: ["ok", "Completada"],
  cancelada: ["off", "Cancelada"],
};

export const Pill = ({ estado }: { estado: Visita["estado"] }) => <span className={"pb-st " + AV_EST[estado][0]}>{AV_EST[estado][1]}</span>;

const nada = (t: string) => <span className="ms-none">{t}</span>;

export function llegada(v: Visita): React.ReactNode {
  if (v.estado === "cancelada") return nada("Cancelada");
  if (v.estado === "en curso") return v.inicio ? `Desde ${hhmm(v.inicio)}` : "En curso";
  if (v.estado === "programada") return v.inicio ? hhmm(v.inicio) : nada("Todo el día");
  return v.inicio ? `${hhmm(v.inicio)} a ${hhmm(v.termino)}` : nada("Sin hora");
}

/** «Hoy, miércoles 25 de noviembre», «Ayer, …» o el día con mayúscula inicial. */
export function tituloDia(fecha: string, hoy: string): string {
  const f = deTexto(fecha);
  const h = deTexto(hoy);
  const dd = Math.round((+f - +h) / DIA_MS);
  const base = `${DIAS_L[f.getDay()]} ${f.getDate()} de ${MESES_L[f.getMonth()]}${f.getFullYear() !== h.getFullYear() ? ` de ${f.getFullYear()}` : ""}`;
  return dd === 0 ? `Hoy, ${base}` : dd === 1 ? `Mañana, ${base}` : dd === -1 ? `Ayer, ${base}` : base[0].toUpperCase() + base.slice(1);
}
