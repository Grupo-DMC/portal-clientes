// Reglas de cotizaciones y despachos de la administración. Las usan igual los dos
// repos (demo y SQL), las Server Actions y los formularios del panel: sin
// dependencias de servidor.
import type { Despacho, ItemCotizacion } from "../contratos/modulos";
import { FRANJAS_DESPACHO, TRANSPORTES_DESPACHO } from "../contratos/modulos";
import type { DatosAgendaDespacho, DatosCotizacionAdm } from "../repos";
import { aFecha, deTexto, DIA_MS } from "./fechas";
import { rutLimpio, rutValido } from "./rut";

export const DESCUENTO_MAXIMO = 50;
export const MAX_ITEMS = 60;
export const OC_VALIDA = /^[A-Za-z0-9-]{3,20}$/;
export const DIAS_AGENDA_DESPACHO = 120;
export const OBSERVACIONES_COTIZACION = "Pago a 30 días con orden de compra. Garantía de 6 meses en equipos.";
/** Despacho que lleva el técnico el día del trabajo: su fecha sigue a la del trabajo. */
export const TRANSPORTE_TECNICO = "Con el técnico";

type Campos = Record<string, string>;

export function validarCotizacion(x: DatosCotizacionAdm): Campos {
  const c: Campos = {};
  if (!x.clienteId) c.cliente = "Elige el cliente.";
  else if (!x.sucursalId) c.sucursal = "Elige la tienda.";
  if (x.titulo.trim().length < 4) c.titulo = "Escribe de qué es la cotización.";
  if (!x.ejecutivo) c.ejecutivo = "Elige el ejecutivo.";
  if (!x.items.length) c.items = "Agrega al menos un ítem.";
  else if (x.items.length > MAX_ITEMS) c.items = `Máximo ${MAX_ITEMS} ítems por cotización.`;
  else if (x.items.some((i) => !Number.isInteger(i.cantidad) || i.cantidad <= 0 || i.cantidad > 10_000_000)) c.items = "Cada ítem necesita una cantidad mayor a 0.";
  else if (x.items.some((i) => !Number.isFinite(i.descuento) || i.descuento < 0 || i.descuento > DESCUENTO_MAXIMO)) c.items = "El descuento máximo es 50%.";
  if (x.validezDias !== 15 && x.validezDias !== 30) c.validez = "Elige la validez.";
  return c;
}

export const errorOc = (oc: string): string => (oc && !OC_VALIDA.test(oc) ? "Solo letras, números y guion." : "");

/** `hoy` como "AAAA-MM-DD". */
export function validarAgenda(x: DatosAgendaDespacho, hoy: string): Campos {
  const c: Campos = {};
  const real = /^\d{4}-\d{2}-\d{2}$/.test(x.fecha) && aFecha(deTexto(x.fecha)) === x.fecha;
  if (!real) c.fecha = "Elige la fecha.";
  else if (x.fecha < hoy || x.fecha > aFecha(new Date(+deTexto(hoy) + DIAS_AGENDA_DESPACHO * DIA_MS))) c.fecha = `Elige una fecha entre hoy y ${DIAS_AGENDA_DESPACHO} días más.`;
  if (!(FRANJAS_DESPACHO as readonly string[]).includes(x.franja)) c.franja = "Elige la franja.";
  if (!(TRANSPORTES_DESPACHO as readonly string[]).includes(x.transporte)) c.transporte = "Elige el transporte.";
  else if (x.transporte === "Starken" && !/^\d{6,20}$/.test(x.seguimiento)) c.seguimiento = "Escribe el N° de seguimiento de Starken.";
  return c;
}

/** Hora de inicio de la franja («09:00–12:00» → 9). */
export const horaDeFranja = (franja: string) => Number(franja.slice(0, 2));

export function validarEntrega(x: { nombre: string; rut: string }): Campos {
  const c: Campos = {};
  if (x.nombre.trim().length < 3) c.nombre = "Escribe el nombre.";
  if (!rutValido(x.rut)) c.rut = rutLimpio(x.rut).length < 8 ? "Escribe el RUT con su dígito verificador." : "El dígito verificador no corresponde.";
  return c;
}

export const errorNota = (nota: string): string => (nota.trim().length < 6 ? "Cuenta cómo se resolvió." : "");

/** Texto de «quién aprobó» cuando lo registra DMC. */
export const aprobadaPorDmc = (cliente: string, via: string, quien: string) => `${cliente} (por ${via.toLowerCase()}, registró ${quien})`;

/** Entrega que el cliente reportó con problema y DMC aún no resuelve. */
export const problemaAbierto = (x: Pick<Despacho, "estado" | "conforme" | "problema">) => x.estado === "entr" && x.conforme === false && !x.problema?.resuelto;

/** Total con IVA 19 % (mismo redondeo que la tabla de ítems). */
export function totalConIva(items: Pick<ItemCotizacion, "cantidad" | "precio" | "descuento">[]): number {
  const neto = items.reduce((s, i) => s + Math.round(i.cantidad * i.precio * (1 - i.descuento / 100)), 0);
  return neto + Math.round(neto * 0.19);
}
export const pesos = (n: number) => "$" + Math.round(n).toLocaleString("es-CL");
