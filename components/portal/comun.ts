// Piezas compartidas por las secciones de la vista cliente desde la fase 5
// (tickets, trabajos, cotizaciones, credenciales). Funciones puras: sirven en
// el servidor y en el navegador.
import { DIAS_L, DIA_MS, MESES_L } from "@/lib/datos/reglas/fechas";

/** Sucursal tal como la necesitan las listas: nombre del local (sin la marca), comuna, región y mall. */
export interface SucursalMini {
  id: string;
  nombre: string;
  comuna: string;
  region: string;
  mall: string | null;
  activa: boolean;
  /** Solo en la vista de administración (lista de todos los clientes). */
  clienteId?: string;
}

export const MES3 = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const pad = (n: number) => String(n).padStart(2, "0");

/** «Hoy, martes 25 de noviembre» / «Mañana, …» / «Jueves 27 de noviembre» (prototipo: avDia). */
export function avDia(d: Date, hoy: Date): string {
  const dd = Math.round((+new Date(d.getFullYear(), d.getMonth(), d.getDate()) - +hoy) / DIA_MS);
  const base = `${DIAS_L[d.getDay()]} ${d.getDate()} de ${MESES_L[d.getMonth()]}${d.getFullYear() !== hoy.getFullYear() ? " de " + d.getFullYear() : ""}`;
  if (dd === 0) return "Hoy, " + base;
  if (dd === 1) return "Mañana, " + base;
  if (dd === -1) return "Ayer, " + base;
  return base[0].toUpperCase() + base.slice(1);
}

/** «el jueves 27 de noviembre» o «mañana, jueves…» (sin artículo): para completar «prefiere…». */
export function elDia(d: Date, hoy: Date): string {
  const t = avDia(d, hoy).toLowerCase();
  return /^(hoy|mañana|ayer),/.test(t) ? t : "el " + t;
}

/** 25-11-2026 08:45 (prototipo: tkFH). */
export const fechaHora = (d: Date) => `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** $1.234.567 */
export const clp = (n: number) => "$" + Math.round(n).toLocaleString("es-CL");

/** 0 → «0», 1234 → «1.234». */
export const num = (n: number) => n.toLocaleString("es-CL");

/** Días entre «hoy» y una fecha (positivo = futuro). */
export const diasHasta = (d: Date, hoy: Date) => Math.round((+new Date(d.getFullYear(), d.getMonth(), d.getDate()) - +hoy) / DIA_MS);

/** Evento de calendario (.ics) para Google Calendar, Outlook o el celular. */
export interface EventoIcs {
  uid: string;
  inicio: Date;
  minutos: number;
  titulo: string;
  lugar: string;
  descripcion: string;
}

/**
 * Enlaces que abren el evento ya rellenado en Google Calendar o en Outlook
 * (Microsoft 365) en la web, sin descargar ningún archivo. Google recibe la hora
 * como hora de Chile; Outlook la toma en la zona horaria de quien lo abre.
 */
export function enlacesCalendario(x: Omit<EventoIcs, "uid">): { google: string; outlook: string } {
  const fin = new Date(+x.inicio + x.minutos * 60e3);
  const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
  const g = (d: Date) => iso(d).replace(/[-:]/g, "");
  // encodeURIComponent y no URLSearchParams: Outlook muestra como «+» los espacios codificados así.
  const q = (p: Record<string, string>) => Object.entries(p).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
  return {
    google: "https://calendar.google.com/calendar/render?" + q({ action: "TEMPLATE", text: x.titulo, dates: `${g(x.inicio)}/${g(fin)}`, ctz: "America/Santiago", location: x.lugar, details: x.descripcion }),
    outlook: "https://outlook.office.com/calendar/0/deeplink/compose?" + q({ path: "/calendar/action/compose", rru: "addevent", subject: x.titulo, startdt: iso(x.inicio), enddt: iso(fin), location: x.lugar, body: x.descripcion }),
  };
}

export function descargarIcs(eventos: EventoIcs[], archivo: string, sello: Date) {
  const f = (d: Date) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
  const tx = (s: string) => String(s).replace(/[\\;,]/g, (m) => "\\" + m).replace(/\n/g, "\\n");
  const ev = eventos.map((x) =>
    [
      "BEGIN:VEVENT",
      `UID:${x.uid}@grupodmc.cl`,
      `DTSTAMP:${f(sello)}`,
      `DTSTART;TZID=America/Santiago:${f(x.inicio)}`,
      `DTEND;TZID=America/Santiago:${f(new Date(+x.inicio + x.minutos * 60e3))}`,
      `SUMMARY:${tx(x.titulo)}`,
      `LOCATION:${tx(x.lugar)}`,
      `DESCRIPTION:${tx(x.descripcion)}`,
      "END:VEVENT",
    ].join("\r\n")
  );
  const texto = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Grupo DMC//Portal de clientes//ES", "CALSCALE:GREGORIAN", ...ev, "END:VCALENDAR"].join("\r\n");
  descargarTexto(texto, archivo, "text/calendar;charset=utf-8");
}

export function descargarTexto(texto: string, archivo: string, tipo: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([texto], { type: tipo }));
  a.download = archivo;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** «mall-plaza-vespucio» para nombres de archivo. */
export const slug = (t: string) =>
  t
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/** Ícono de enlace externo (↗). */
export const IC_EXT = "M7 17 17 7M8 7h9v9";
