// Tickets, trabajos planificados, cotizaciones y despachos tal como lleguen de la API,
// revisados campo por campo antes de pintarlos. Mientras producción entregue
// datos vacíos o incompletos, nada de esto puede tumbar la pantalla:
//   - un array que no es array (null, undefined, un objeto) → [];
//   - un registro que no es objeto → se descarta;
//   - un texto que falta → "" (la pantalla muestra «—» o «Sin dato»);
//   - una fecha inválida → "" (va al final de la lista y no entra al calendario);
//   - un número que falta o no es finito → 0;
//   - un estado u origen desconocido → se conserva tal cual: la pantalla lo
//     muestra con una etiqueta neutra.
// Funciones puras: sirven en el servidor y en el navegador.
import type { Cotizacion, Despacho, ItemCotizacion, Ticket, Trabajo } from "@/lib/datos/contratos/modulos";

type O = Record<string, unknown>;
const obj = (v: unknown): O | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as O) : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const txt = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" && Number.isFinite(v) ? String(v) : "");
const n0 = (v: unknown): number => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : 0;
};
const textos = (v: unknown) => arr(v).map(txt).filter(Boolean);

const RE_FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;
const RE_FECHA_HORA = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

/** "AAAA-MM-DD" válida o "". */
export function fechaSegura(v: unknown): string {
  const s = txt(v).slice(0, 10);
  const m = RE_FECHA.exec(s);
  if (!m) return "";
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return d.getFullYear() === +m[1] && d.getMonth() === +m[2] - 1 && d.getDate() === +m[3] ? s : "";
}

/** "AAAA-MM-DDTHH:mm:ss" válida o "" (acepta también "AAAA-MM-DD", como 00:00). */
export function fechaHoraSegura(v: unknown): string {
  const s = txt(v);
  const m = RE_FECHA_HORA.exec(s.slice(0, 19));
  if (!m) return fechaSegura(s) ? `${s.slice(0, 10)}T00:00:00` : "";
  if (!fechaSegura(s.slice(0, 10)) || +m[4] > 23 || +m[5] > 59 || +(m[6] ?? 0) > 59) return "";
  return `${s.slice(0, 16)}:${m[6] ?? "00"}`;
}

/** ¿Tiene fecha válida? (lo que no, va al final y fuera del calendario). */
export const conFecha = (s: string | null | undefined) => !!s && !!fechaHoraSegura(s);

const persona = (v: unknown) => {
  const o = obj(v);
  if (!o) return null;
  const nombre = txt(o.nombre);
  return nombre ? { id: txt(o.id), nombre } : null;
};

export function normalizarTrabajos(v: unknown): Trabajo[] {
  const vistos = new Set<string>();
  return arr(v).flatMap((x, i) => {
    const o = obj(x);
    if (!o) return [];
    let id = txt(o.id) || `sin-id-${i}`;
    if (vistos.has(id)) id = `${id}#${i}`;
    vistos.add(id);
    const ped = obj(o.pedido);
    return [
      {
        id,
        clienteId: txt(o.clienteId),
        sucursalId: txt(o.sucursalId),
        origen: txt(o.origen) as Trabajo["origen"],
        referencia: txt(o.referencia),
        titulo: txt(o.titulo),
        tareas: textos(o.tareas),
        inicio: fechaHoraSegura(o.inicio),
        duracion: Math.max(0, Math.round(n0(o.duracion))),
        tecnico: persona(o.tecnico) ?? { id: "", nombre: "" },
        apoyo: persona(o.apoyo),
        estado: txt(o.estado) as Trabajo["estado"],
        pedido: ped ? { fecha: fechaSegura(ped.fecha), motivo: txt(ped.motivo) } : null,
        ticketId: txt(o.ticketId) || null,
      },
    ];
  });
}

const item = (v: unknown): ItemCotizacion | null => {
  const o = obj(v);
  if (!o) return null;
  return { codigo: txt(o.codigo), descripcion: txt(o.descripcion), cantidad: Math.max(0, n0(o.cantidad)), precio: Math.max(0, n0(o.precio)), descuento: Math.min(100, Math.max(0, n0(o.descuento))), servicio: o.servicio === true };
};
const items = (v: unknown) => arr(v).map(item).filter((x): x is ItemCotizacion => !!x);

/** Prefijo del folio interno de una cotización que llegó sin folio (para abrirla); la pantalla muestra «Sin folio». */
export const SIN_FOLIO = "sin-folio-";
export const folioVisible = (f: string) => (!f || f.startsWith(SIN_FOLIO) ? "Sin folio" : f);
export const tieneFolio = (f: string) => !!f && !f.startsWith(SIN_FOLIO);

export function normalizarCotizaciones(v: unknown): Cotizacion[] {
  const vistos = new Set<string>();
  return arr(v).flatMap((x, i) => {
    const o = obj(x);
    if (!o) return [];
    let folio = txt(o.folio) || `${SIN_FOLIO}${i}`;
    if (vistos.has(folio)) folio = `${SIN_FOLIO}${i}`;
    vistos.add(folio);
    const ej = obj(o.ejecutivo);
    const ap = obj(o.aprobacion);
    const re = obj(o.rechazo);
    const an = obj(o.anulacion);
    const so = obj(o.solicitud);
    const apF = ap ? fechaHoraSegura(ap.fecha) : "";
    const reF = re ? fechaHoraSegura(re.fecha) : "";
    const anF = an ? fechaHoraSegura(an.fecha) : "";
    return [
      {
        folio,
        clienteId: txt(o.clienteId),
        sucursalId: txt(o.sucursalId) || null,
        titulo: txt(o.titulo),
        emitida: fechaHoraSegura(o.emitida) || null,
        vence: fechaSegura(o.vence) || null,
        ejecutivo: { nombre: txt(ej?.nombre), correo: txt(ej?.correo) },
        estado: txt(o.estado) as Cotizacion["estado"],
        items: items(o.items),
        observaciones: txt(o.observaciones),
        aprobacion: ap && apF ? { fecha: apF, por: txt(ap.por), oc: txt(ap.oc), horario: txt(ap.horario) } : null,
        rechazo: re && reF ? { fecha: reF, motivo: txt(re.motivo), comentario: txt(re.comentario) } : null,
        anulacion: an && anF ? { fecha: anF, por: txt(an.por) } : null,
        recordado: fechaHoraSegura(o.recordado) || null,
        solicitud: so ? { que: textos(so.que), detalle: txt(so.detalle), cuando: txt(so.cuando), por: txt(so.por) } : null,
      },
    ];
  });
}

export function normalizarDespachos(v: unknown): Despacho[] {
  const vistos = new Set<string>();
  return arr(v).flatMap((x, i) => {
    const o = obj(x);
    if (!o) return [];
    let id = txt(o.id) || `${SIN_FOLIO}d${i}`;
    if (vistos.has(id)) id = `${SIN_FOLIO}d${i}`;
    vistos.add(id);
    const rec = obj(o.recibio);
    const pr = obj(o.problema);
    return [
      {
        id,
        cotizacion: txt(o.cotizacion),
        clienteId: txt(o.clienteId),
        sucursalId: txt(o.sucursalId) || null,
        estado: txt(o.estado) as Despacho["estado"],
        fecha: fechaHoraSegura(o.fecha) || null,
        agendado: fechaHoraSegura(o.agendado) || null,
        salio: fechaHoraSegura(o.salio) || null,
        confirmado: fechaHoraSegura(o.confirmado) || null,
        franja: txt(o.franja),
        transporte: txt(o.transporte),
        seguimiento: txt(o.seguimiento),
        recibio: rec && txt(rec.nombre) ? { nombre: txt(rec.nombre), rut: txt(rec.rut) || "—" } : null,
        conforme: o.conforme === true ? true : o.conforme === false ? false : null,
        problema: pr ? { tipo: txt(pr.tipo) || "Problema", detalle: txt(pr.detalle), resuelto: fechaHoraSegura(pr.resuelto) || null, nota: txt(pr.nota) } : null,
        items: items(o.items),
        trabajoId: txt(o.trabajoId) || null,
      },
    ];
  });
}

/** Tickets: sin equipo (o con todos sus campos vacíos) → null («Por confirmar»); sin técnico → null; estado o prioridad desconocidos se conservan. */
export function normalizarTickets(v: unknown): Ticket[] {
  const vistos = new Set<string>();
  return arr(v).flatMap((x, i) => {
    const o = obj(x);
    if (!o) return [];
    let id = txt(o.id) || `${SIN_FOLIO}t${i}`;
    if (vistos.has(id)) id = `${SIN_FOLIO}t${i}`;
    vistos.add(id);
    const eq = obj(o.equipo);
    const co = obj(o.contacto);
    const equipo = { modelo: txt(eq?.modelo), ubicacion: txt(eq?.ubicacion), serie: txt(eq?.serie) };
    const movimientos = arr(o.movimientos).flatMap((m) => {
      const mo = obj(m);
      if (!mo) return [];
      const texto = txt(mo.texto);
      const fecha = fechaHoraSegura(mo.fecha);
      if (!texto && !fecha) return [];
      const dmc = txt(mo.mensajeDmc);
      return [{ fecha, texto: texto || "Movimiento", ...(dmc ? { mensajeDmc: dmc } : {}) }];
    });
    return [
      {
        id,
        clienteId: txt(o.clienteId),
        sucursalId: txt(o.sucursalId),
        equipo: equipo.modelo || equipo.ubicacion || equipo.serie ? equipo : null,
        tipos: textos(o.tipos),
        prioridad: txt(o.prioridad) as Ticket["prioridad"],
        estado: txt(o.estado) as Ticket["estado"],
        creado: fechaHoraSegura(o.creado),
        resuelto: fechaHoraSegura(o.resuelto) || null,
        tecnico: persona(o.tecnico),
        contacto: { nombre: txt(co?.nombre), telefono: txt(co?.telefono) },
        descripcion: txt(o.descripcion),
        solucion: txt(o.solucion) || null,
        porNombre: txt(o.porNombre),
        adjuntos: Math.max(0, Math.floor(n0(o.adjuntos))),
        movimientos,
      },
    ];
  });
}
