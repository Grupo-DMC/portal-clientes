import "server-only";
import type { Contexto } from "../contratos/comun";
import type { PrioridadTicket } from "../contratos/modulos";
import type { TicketsAdmRepo } from "../repos";
import { credencialesOcultas, telDigitos, telFormato } from "../reglas/texto";
import { bien, d, exigirAdmin, fallo, esc, usuarioAdm } from "./adminComun";
import { almacen, type Crudo } from "./almacen";
import { ticketsCrudos } from "./cliente";
import { registrarCambioDemo } from "./notificaciones";

// Escrituras de tickets de la administración en el demo (TICKETS y TK_OTROS;
// prototipo: atNuevo y las acciones del panel). Las lecturas (listarTickets,
// contactosSugeridos) y las conversiones están en cliente.ts (ticketsCrudos,
// ticketDto). Cada acción deja su movimiento.

const PRI: Record<PrioridadTicket, string> = { baja: "Baja", media: "Media", alta: "Alta", critica: "Crítica" };
const NO_ESTA = "No encontramos ese ticket.";
const OTRO_ESTADO = "El ticket cambió de estado: revisa antes de continuar.";
const ELEGIR = "Elige un técnico.";

/** «Ahora» de los tickets: el corte del demo más lo que lleva abierto (prototipo: tkAhora). */
function reloj(): Date {
  const a = almacen();
  return new Date(+a.ahora + Math.max(60e3, Date.now() - +a.creado));
}

const tecnicoDe = (id: string | null | undefined): Crudo | null => (d().TECNICOS_V as Crudo[]).find((t) => t.id === id) ?? null;
const clienteDe = (id: string): Crudo | undefined => (d().CLIENTES_ADM as Crudo[]).find((c) => c.id === id);
const buscar = (id: string): Crudo | undefined => ticketsCrudos().find((t) => t.id === id);
const anotar = (ctx: Contexto, html: string, id: string) => registrarCambioDemo(ctx, html, `/panel/tickets?id=${encodeURIComponent(id)}`);
const mover = (t: Crudo, txt: string, dmc?: string) => (t.mov ??= []).push({ t: reloj(), txt, ...(dmc ? { dmc } : {}) });
const asignado = (t: Crudo, tec: Crudo, cambio: boolean) => `${cambio ? "Cambiamos el técnico: ahora va" : "Asignamos a"} ${tec.n}. Coordinamos la visita con ${t.cont?.n || "la tienda"}.`;

export function reposAdminTicketsDemo(): { tickets: TicketsAdmRepo } {
  return {
    tickets: {
      async crearTicketParaCliente(ctx, x) {
        exigirAdmin(ctx);
        const c = clienteDe(x.clienteId);
        if (!c || c.estado !== "activo" || c.prueba) return fallo("Elige un cliente activo.", { cliente: "Elige el cliente." });
        const s = (d().SUC_ADM as Crudo[]).find((y) => y.id === x.sucursal && y.cli === c.id && y.estado !== "inactiva");
        if (!s) return fallo("Elige una tienda de ese cliente.", { sucursal: "Elige la tienda." });
        const tec = x.tecnico ? tecnicoDe(x.tecnico) : null;
        if (x.tecnico && !tec) return fallo(ELEGIR, { tecnico: ELEGIR });
        const n = Math.max(0, ...ticketsCrudos().map((t) => Number(String(t.id).slice(-4)) || 0)) + 1;
        const ah = reloj();
        const cont = { n: x.contacto, tel: telFormato(telDigitos(x.telefono)) };
        const t: Crudo = {
          id: `TKT-${ah.getFullYear()}-${String(n).padStart(4, "0")}`,
          cli: c.id,
          sa: s.id,
          suc: s.ref ?? null,
          eq: { mod: "Por confirmar", ubi: "El técnico identifica el equipo", serie: "—" },
          tipos: x.tipos,
          pri: x.prioridad,
          estado: tec ? "asignado" : "ingresado",
          creado: ah,
          tec,
          cont,
          desc: credencialesOcultas(x.descripcion),
          por: `Grupo DMC (${usuarioAdm()})`,
          adj: x.adjuntos,
          mov: [{ t: ah, txt: `Ingresado por Grupo DMC (${usuarioAdm()}) a pedido de ${cont.n}` }],
        };
        if (tec) t.mov.push({ t: ah, txt: `Asignado a ${tec.n}`, dmc: asignado(t, tec, false) });
        (c.id === d().PUMA_ID ? d().TICKETS : d().TK_OTROS).push(t);
        anotar(ctx, `creaste el ticket <b>${esc(t.id)}</b> para ${esc(c.nombre)}`, t.id);
        return bien({ id: t.id as string });
      },
      async cambiarPrioridad(ctx, id, prioridad) {
        exigirAdmin(ctx);
        const t = buscar(id);
        if (!t) return fallo(NO_ESTA);
        if (t.pri === prioridad) return bien(null);
        mover(t, `Prioridad cambiada de ${PRI[t.pri as PrioridadTicket] ?? "Sin prioridad"} a ${PRI[prioridad]}`);
        t.pri = prioridad;
        return bien(null);
      },
      async asignarTecnico(ctx, id, tecnicoId) {
        exigirAdmin(ctx);
        const t = buscar(id);
        if (!t) return fallo(NO_ESTA);
        if (t.estado !== "ingresado" && t.estado !== "asignado") return fallo(OTRO_ESTADO);
        const tec = tecnicoDe(tecnicoId);
        if (!tec) return fallo(ELEGIR, { tecnico: ELEGIR });
        if (t.tec?.id === tec.id) return fallo(`Ya está asignado a ${tec.n}`);
        const cambio = !!t.tec;
        t.tec = tec;
        t.estado = "asignado";
        mover(t, `${cambio ? "Reasignado" : "Asignado"} a ${tec.n}`, asignado(t, tec, cambio));
        anotar(ctx, `asignaste <b>${esc(id)}</b> a ${esc(tec.n)}`, id);
        return bien(null);
      },
      async marcarEnTienda(ctx, id) {
        exigirAdmin(ctx);
        const t = buscar(id);
        if (!t) return fallo(NO_ESTA);
        if (t.estado !== "asignado") return fallo(OTRO_ESTADO);
        t.estado = "visita";
        mover(t, "Técnico en tienda");
        return bien(null);
      },
      async resolverTicket(ctx, id, solucion) {
        exigirAdmin(ctx);
        const t = buscar(id);
        if (!t) return fallo(NO_ESTA);
        if (t.estado !== "visita") return fallo(OTRO_ESTADO);
        t.estado = "resuelto";
        t.res = reloj();
        t.sol = credencialesOcultas(solucion);
        mover(t, "Marcado como resuelto");
        anotar(ctx, `resolviste <b>${esc(id)}</b>`, id);
        return bien(null);
      },
      async cerrarTicket(ctx, id) {
        exigirAdmin(ctx);
        const t = buscar(id);
        if (!t) return fallo(NO_ESTA);
        if (t.estado !== "resuelto") return fallo(OTRO_ESTADO);
        t.estado = "cerrado";
        mover(t, `Cerrado por Grupo DMC (${usuarioAdm()})`);
        return bien(null);
      },
      async reabrirTicket(ctx, id) {
        exigirAdmin(ctx);
        const t = buscar(id);
        if (!t) return fallo(NO_ESTA);
        if (t.estado !== "resuelto" && t.estado !== "cerrado") return fallo(OTRO_ESTADO);
        t.estado = t.tec ? "visita" : "ingresado";
        t.res = null;
        t.sol = null;
        mover(t, `Reabierto por Grupo DMC (${usuarioAdm()})`);
        anotar(ctx, `reabriste <b>${esc(id)}</b>`, id);
        return bien(null);
      },
      async enviarMensajeTicket(ctx, id, texto) {
        exigirAdmin(ctx);
        const t = buscar(id);
        if (!t) return fallo(NO_ESTA);
        if (t.estado === "cerrado") return fallo("Está cerrado: reábrelo para escribirle al cliente.");
        mover(t, "Mensaje de Coordinación DMC", credencialesOcultas(texto));
        return bien(null);
      },
    },
  };
}
