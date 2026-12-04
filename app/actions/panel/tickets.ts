"use server";
// Server Actions del panel · Tickets (tickets.*): crear a nombre de un cliente,
// prioridad, asignar, técnico en tienda, resolver, cerrar, reabrir, mensaje al
// cliente y los contactos sugeridos del cliente elegido en «+ Nuevo ticket».
import { TK_PRI, TK_TIPOS } from "@/components/portal/tickets/comun";
import { ERR_MENSAJE, ERR_SOLUCION, ERR_TECNICO, MIN_MENSAJE, MIN_SOLUCION, validarTicketAdm } from "@/components/panel/tickets/reglas";
import type { PrioridadTicket } from "@/lib/datos/contratos/modulos";
import type { DatosTicketAdm } from "@/lib/datos/repos";
import { telDigitos } from "@/lib/datos/reglas/texto";
import { log } from "@/lib/log";
import { exigirContexto } from "@/lib/server/contexto";
import { accion, repos, txt } from "./_accion";

const esPrioridad = (p: unknown): p is PrioridadTicket => TK_PRI.some(([k]) => k === p);
const folio = (id: unknown) => txt(id, 20);
const falta = (campo: string, texto: string) => ({ ok: false as const, error: texto, campos: { [campo]: texto } });

/** API: POST /admin/tickets {cliente, sucursal, tipos, prioridad, descripcion, contacto, telefono, tecnico} */
export async function crearTicket(x: DatosTicketAdm) {
  return accion(async (ctx) => {
    const datos: DatosTicketAdm = {
      clienteId: txt(x?.clienteId, 20),
      sucursal: txt(x?.sucursal, 20),
      tipos: [...new Set((Array.isArray(x?.tipos) ? x.tipos : []).filter((t) => TK_TIPOS.some(([k]) => k === t)))],
      prioridad: esPrioridad(x?.prioridad) ? x.prioridad : "media",
      descripcion: txt(x?.descripcion, 600),
      contacto: txt(x?.contacto, 80).replace(/\s+/g, " "),
      telefono: telDigitos(txt(x?.telefono, 30)),
      adjuntos: 0,
      tecnico: txt(x?.tecnico, 20) || null,
    };
    const campos = validarTicketAdm(datos);
    if (Object.keys(campos).length) return { ok: false, error: "Revisa los datos marcados.", campos };
    return repos().tickets.crearTicketParaCliente(ctx, datos);
  });
}

/** API: PATCH /admin/tickets/{id} {prioridad} */
export async function cambiarPrioridad(id: string, prioridad: string) {
  return accion(async (ctx) => (esPrioridad(prioridad) ? repos().tickets.cambiarPrioridad(ctx, folio(id), prioridad) : { ok: false, error: "Elige una prioridad." }));
}

/** API: POST /admin/tickets/{id}/asignar {tecnico} */
export async function asignarTecnico(id: string, tecnicoId: string) {
  return accion(async (ctx) => (txt(tecnicoId, 20) ? repos().tickets.asignarTecnico(ctx, folio(id), txt(tecnicoId, 20)) : falta("tecnico", ERR_TECNICO)));
}

/** API: POST /admin/tickets/{id}/en-tienda */
export async function marcarEnTienda(id: string) {
  return accion((ctx) => repos().tickets.marcarEnTienda(ctx, folio(id)));
}

/** API: POST /admin/tickets/{id}/resolver {solucion} */
export async function resolverTicket(id: string, solucion: string) {
  return accion(async (ctx) => {
    const s = txt(solucion, 400);
    return s.length >= MIN_SOLUCION ? repos().tickets.resolverTicket(ctx, folio(id), s) : falta("solucion", ERR_SOLUCION);
  });
}

/** API: POST /admin/tickets/{id}/cerrar */
export async function cerrarTicket(id: string) {
  return accion((ctx) => repos().tickets.cerrarTicket(ctx, folio(id)));
}

/** API: POST /admin/tickets/{id}/reabrir */
export async function reabrirTicket(id: string) {
  return accion((ctx) => repos().tickets.reabrirTicket(ctx, folio(id)));
}

/** API: POST /admin/tickets/{id}/mensajes {texto} */
export async function enviarMensajeTicket(id: string, texto: string) {
  return accion(async (ctx) => {
    const m = txt(texto, 300);
    return m.length >= MIN_MENSAJE ? repos().tickets.enviarMensajeTicket(ctx, folio(id), m) : falta("mensaje", ERR_MENSAJE);
  });
}

/** API: GET /admin/clientes/{id}/contactos  (solo lee: si falla, no hay sugerencias) */
export async function contactosDeCliente(clienteId: string): Promise<Record<string, { nombre: string; telefono: string }>> {
  const ctx = await exigirContexto({ tipo: "admin" });
  try {
    return await repos().tickets.contactosSugeridos(ctx, txt(clienteId, 20));
  } catch (err) {
    log.warn("accion.panel.contactos", { usuarioId: ctx.cuentaId, err });
    return {};
  }
}
