"use server";
import { FRANJAS_DESPACHO, TRANSPORTES_DESPACHO, VIAS_APROBACION, type FranjaDespacho, type TransporteDespacho, type ViaAprobacion } from "@/lib/datos/contratos/modulos";
import type { DatosAgendaDespacho, DatosCotizacionAdm } from "@/lib/datos/repos";
import { accion, repos, txt } from "./_accion";

// Server Actions de «Cotizaciones y despachos» de la administración. Aquí se
// limpia lo que llega del navegador; la capa de datos valida (reglas/comercial.ts),
// comprueba el estado y deja la línea en «Mis cambios».

const num = (v: unknown) => (typeof v === "number" ? v : Number(txt(v, 12) || NaN));
const folioDe = (v: unknown) => txt(v, 20);

function datosCotizacion(x: DatosCotizacionAdm): DatosCotizacionAdm {
  return {
    clienteId: txt(x.clienteId, 20),
    sucursalId: txt(x.sucursalId, 20),
    ...(x.solicitudId ? { solicitudId: folioDe(x.solicitudId) } : {}),
    titulo: txt(x.titulo, 80),
    ejecutivo: txt(x.ejecutivo, 160),
    items: (Array.isArray(x.items) ? x.items : []).slice(0, 61).map((i) => ({ codigo: txt(i?.codigo, 21), cantidad: num(i?.cantidad), descuento: num(i?.descuento) })),
    validezDias: x.validezDias === 30 ? 30 : 15,
    observaciones: txt(x.observaciones, 400),
  };
}

/** API: POST /admin/cotizaciones {cliente, sucursal, titulo, ejecutivo, items, validez, observaciones, solicitud} */
export async function crearCotizacion(x: DatosCotizacionAdm) {
  return accion((ctx) => repos().cotizaciones.crearCotizacion(ctx, datosCotizacion(x)));
}
/** API: DELETE /admin/cotizaciones/solicitudes/{folio} */
export async function descartarSolicitud(folio: string) {
  return accion((ctx) => repos().cotizaciones.descartarSolicitud(ctx, folioDe(folio)));
}
/** API: POST /admin/cotizaciones/{folio}/recordar */
export async function recordarCotizacion(folio: string) {
  return accion((ctx) => repos().cotizaciones.recordarCotizacion(ctx, folioDe(folio)));
}
/** API: POST /admin/cotizaciones/{folio}/extender */
export async function extenderValidez(folio: string) {
  return accion((ctx) => repos().cotizaciones.extenderValidez(ctx, folioDe(folio)));
}
/** API: POST /admin/cotizaciones/{folio}/reactivar */
export async function reactivarCotizacion(folio: string) {
  return accion((ctx) => repos().cotizaciones.reactivarCotizacion(ctx, folioDe(folio)));
}
/** API: POST /admin/cotizaciones/{folio}/anular */
export async function anularCotizacion(folio: string) {
  return accion((ctx) => repos().cotizaciones.anularCotizacion(ctx, folioDe(folio)));
}
/** API: POST /admin/cotizaciones/{folio}/aprobar {via, oc} */
export async function registrarAprobacion(folio: string, x: { via: ViaAprobacion; oc: string }) {
  return accion(async (ctx) => {
    if (!VIAS_APROBACION.includes(x.via)) return { ok: false, error: "Elige cómo aprobó." };
    return repos().cotizaciones.registrarAprobacion(ctx, folioDe(folio), { via: x.via, oc: txt(x.oc, 21) });
  });
}

/** API: PATCH /admin/despachos/{guia} {fecha, franja, transporte, seguimiento} */
export async function agendarDespacho(guia: string, x: DatosAgendaDespacho) {
  return accion((ctx) =>
    repos().despachos.agendarDespacho(ctx, folioDe(guia), {
      fecha: txt(x.fecha, 10),
      franja: (FRANJAS_DESPACHO as readonly string[]).includes(x.franja) ? x.franja : ("" as FranjaDespacho),
      transporte: (TRANSPORTES_DESPACHO as readonly string[]).includes(x.transporte) ? x.transporte : ("" as TransporteDespacho),
      seguimiento: txt(x.seguimiento, 21),
    })
  );
}
/** API: POST /admin/despachos/{guia}/en-ruta */
export async function marcarEnRuta(guia: string) {
  return accion((ctx) => repos().despachos.marcarEnRuta(ctx, folioDe(guia)));
}
/** API: POST /admin/despachos/{guia}/entregado {nombre, rut} */
export async function registrarEntrega(guia: string, x: { nombre: string; rut: string }) {
  return accion((ctx) => repos().despachos.registrarEntrega(ctx, folioDe(guia), { nombre: txt(x.nombre, 60), rut: txt(x.rut, 14) }));
}
/** API: POST /admin/despachos/{guia}/resolver {nota} */
export async function resolverProblemaDespacho(guia: string, nota: string) {
  return accion((ctx) => repos().despachos.resolverProblemaDespacho(ctx, folioDe(guia), txt(nota, 400)));
}
