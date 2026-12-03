// Piezas propias de «Cotizaciones y despachos» de la administración: sus
// etiquetas de estado, el seguimiento que ve DMC y los datos de cada cliente.
// Lo compartido con el portal está en components/portal/comercial/comun.tsx.
import type { SucursalMini } from "@/components/portal/comun";
import { estC, estD, paso, type ClienteDocumento, type EventoDespacho } from "@/components/portal/comercial/comun";
import type { Cotizacion, Despacho } from "@/lib/datos/contratos/modulos";
import { problemaAbierto, TRANSPORTE_TECNICO } from "@/lib/datos/reglas/comercial";
import { deTexto, DIA_MS, dmy } from "@/lib/datos/reglas/fechas";

export interface ClienteCom extends ClienteDocumento {
  /** Activo y que no es de prueba: se le puede hacer una cotización nueva. */
  cotizable: boolean;
}

/** Tienda de una cotización o un despacho, con el nombre del local (sin el cliente delante). */
export type Tienda = Pick<SucursalMini, "id" | "nombre" | "comuna" | "activa" | "clienteId">;

export const estadoCot = (c: Cotizacion): [string, string] => (c.estado === "pend" ? ["amb", "Espera al cliente"] : estC(c.estado));

export const estadoDesp = (x: Despacho): [string, string] => (problemaAbierto(x) ? ["open", "Con problema"] : x.estado === "prep" ? ["amb", "Por agendar"] : estD(x.estado));

/** Seguimiento que ve DMC, en orden cronológico. */
export function eventosAdmin(x: Despacho, c: Cotizacion | undefined): EventoDespacho[] {
  const ap = c?.aprobacion ? deTexto(c.aprobacion.fecha) : null;
  const fecha = x.fecha ? deTexto(x.fecha) : null;
  const tecnico = x.transporte === TRANSPORTE_TECNICO;
  const ev: EventoDespacho[] = [];
  if (ap) ev.push(["Cotización aprobada", ap, `${x.cotizacion} · por ${c!.aprobacion!.por}`]);
  if (ap && paso(x) >= 1) ev.push(["Preparando en bodega", new Date(+ap + DIA_MS), "Coordinación arma el pedido"]);
  const agendado = x.agendado ? deTexto(x.agendado) : ap ? new Date(+ap + 2 * DIA_MS) : null;
  if (paso(x) >= 2 && fecha && agendado) ev.push([tecnico ? "Va con el técnico" : "Entrega agendada", agendado, tecnico ? `Lo lleva al trabajo del ${dmy(fecha)}` : `Para el ${dmy(fecha)} entre ${x.franja.replace("–", " y ")}`]);
  if (paso(x) >= 3 && fecha) ev.push(["Salió de bodega", x.salio ? deTexto(x.salio) : new Date(+fecha - 3 * 3600e3), `${x.transporte}${x.seguimiento ? " · seguimiento " + x.seguimiento : ""}`]);
  if (x.estado === "entr" && fecha && x.recibio) ev.push(["Entregado", fecha, `Recibió ${x.recibio.nombre} · RUT ${x.recibio.rut}`]);
  if (x.conforme === true && x.confirmado) ev.push(["Cliente confirmó la recepción", deTexto(x.confirmado), "Todo conforme"]);
  if (x.problema?.resuelto) ev.push(["Problema resuelto", deTexto(x.problema.resuelto), x.problema.nota]);
  return ev;
}
