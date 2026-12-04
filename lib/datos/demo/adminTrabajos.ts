import "server-only";
import type { Contexto, PersonaDmc } from "../contratos/comun";
import type { PanelOperacionRepo, TrabajosAdmRepo } from "../repos";
import { aFecha, deTexto, DIA_MS, dmy } from "../reglas/fechas";
import { credencialesOcultas } from "../reglas/texto";
import { bien, d, esc, exigirAdmin, fallo } from "./adminComun";
import { almacen, type Crudo } from "./almacen";
import { ahora, despCrudos, ticketsCrudos, trabajosCrudos } from "./cliente";
import { registrarCambioDemo } from "./notificaciones";

// Agenda de la administración en el demo (TRABAJOS y TP_OTROS; prototipo:
// twNuevo, twOpen y sus acciones) y la lista de técnicos. La lectura
// (listarTrabajos) y las conversiones están en cliente.ts (trabajosCrudos,
// trabajoDto). Cancelar es una baja lógica: el trabajo pasa a TP_CANCEL.

const NO_ESTA = "Ese trabajo ya no está en la agenda.";
const CON_TECNICO = "Con el técnico";

const tecnicoDe = (id: string | null | undefined): Crudo | null => (d().TECNICOS_V as Crudo[]).find((t) => t.id === id) ?? null;
const clienteDe = (id: string): Crudo | undefined => (d().CLIENTES_ADM as Crudo[]).find((c) => c.id === id);
const buscar = (id: string): Crudo | undefined => trabajosCrudos().find((t) => t.id === id);
const anotar = (ctx: Contexto, html: string, id?: string) => registrarCambioDemo(ctx, html, "/panel/trabajos-planificados" + (id ? `?id=${encodeURIComponent(id)}` : ""));
const hoyTxt = () => aFecha(almacen().hoy);
const ultimoDia = () => aFecha(new Date(+almacen().hoy + 180 * DIA_MS));
/** 07:00 a 19:00 cada 30 minutos. */
const horaDeAgenda = (h: string) => h >= "07:00" && h <= "19:00" && /:(00|30)$/.test(h);

/** Folio de la cotización de un trabajo cotizado (la referencia trae «COT-… · aprobada»). */
const folioCot = (x: Crudo): string | null => (x.tipo === "cot" ? String(x.ref ?? "").split(" · ")[0] || null : null);

/** «Va con el técnico»: el despacho pendiente de la cotización (o el que ya iba en el trabajo) toma su fecha. */
function despachoConTecnico(x: Crudo) {
  const folio = folioCot(x);
  for (const p of despCrudos()) {
    const iba = p.trab === x.id && p.transp === CON_TECNICO && (p.estado === "prep" || p.estado === "prog");
    const pendiente = p.estado === "prep" && !p.trab && !!folio && p.cot === folio && p.cli === x.cli;
    if (iba || pendiente) Object.assign(p, { estado: "prog", transp: CON_TECNICO, vent: "Lo lleva el técnico el día del trabajo", fecha: x.ini, trab: x.id, agendado: ahora() });
  }
}

/** El trabajo se cancela: el despacho que iba con el técnico vuelve a preparación. */
function despachoSinTrabajo(x: Crudo) {
  for (const p of despCrudos()) {
    if (p.trab === x.id && p.transp === CON_TECNICO && (p.estado === "prep" || p.estado === "prog")) Object.assign(p, { estado: "prep", transp: "", vent: "", fecha: null, trab: null, agendado: null });
  }
}

export function reposAdminTrabajosDemo(): { trabajos: TrabajosAdmRepo; panel: Pick<PanelOperacionRepo, "tecnicos"> } {
  return {
    trabajos: {
      async agendarTrabajo(ctx, x) {
        exigirAdmin(ctx);
        const c = clienteDe(x.clienteId);
        if (!c || c.estado !== "activo" || c.prueba) return fallo("Elige un cliente activo.", { cliente: "Elige el cliente." });
        const s = (d().SUC_ADM as Crudo[]).find((y) => y.id === x.sucursalId && y.cli === c.id && y.estado !== "inactiva");
        if (!s) return fallo("Elige una tienda de ese cliente.", { sucursal: "Elige la tienda." });
        const tec = tecnicoDe(x.tecnico);
        if (!tec) return fallo("Elige el técnico.", { tecnico: "Elige el técnico." });
        const ay = x.apoyo && x.apoyo !== x.tecnico ? tecnicoDe(x.apoyo) : null;
        const ticket = x.origen === "tk" ? ticketsCrudos().find((t) => t.id === x.ticketId && t.sa === s.id && ["ingresado", "asignado", "visita"].includes(t.estado)) : undefined;
        if (x.origen === "tk" && !ticket) return fallo("Ese ticket ya no está abierto en esta tienda.", { ticket: "Elige el ticket." });
        const [fecha, hora = ""] = x.inicio.split("T");
        if (fecha < hoyTxt() || fecha > ultimoDia()) return fallo("Elige la fecha.", { fecha: "Elige una fecha desde hoy." });
        if (!horaDeAgenda(hora.slice(0, 5))) return fallo("Elige la hora.", { hora: "Elige la hora." });
        const titulo = credencialesOcultas(x.titulo);
        const n: Crudo = {
          id: "tw" + Date.now().toString(36),
          tipo: x.origen,
          cli: c.id,
          sa: s.id,
          suc: s.ref ?? null,
          ini: deTexto(x.inicio),
          dur: x.duracion,
          tec,
          ay,
          estado: x.estado,
          titulo,
          det: x.tareas.length ? x.tareas.map(credencialesOcultas) : [titulo],
          ref: ticket ? ticket.id : x.origen === "cot" ? `${x.folio} · aprobada` : `Plan mensual ${c.nombre}`,
          ...(ticket ? { tkObj: { $ticket: ticket.id } } : {}),
        };
        (c.id === d().PUMA_ID ? d().TRABAJOS : d().TP_OTROS).push(n);
        if (ticket) (ticket.mov ??= []).push({ t: ahora(), txt: `Visita agendada para el ${dmy(n.ini)}` });
        if (n.tipo === "cot") despachoConTecnico(n);
        anotar(ctx, `agendaste <b>${esc(titulo)}</b> para ${esc(c.nombre)} el ${dmy(n.ini)}`, n.id);
        return bien({ id: n.id as string });
      },
      async marcarConfirmado(ctx, id) {
        exigirAdmin(ctx);
        const x = buscar(id);
        if (!x) return fallo(NO_ESTA);
        if (x.estado === "conf") return fallo("Ese trabajo ya está confirmado.");
        if (x.estado === "repr") return fallo("El cliente pidió otra fecha: propón una antes de confirmar.");
        x.estado = "conf";
        return bien(null);
      },
      async reprogramarTrabajo(ctx, id, c) {
        exigirAdmin(ctx);
        const x = buscar(id);
        if (!x) return fallo(NO_ESTA);
        const tec = tecnicoDe(c.tecnico) ?? (x.tec?.id === c.tecnico ? x.tec : null);
        if (!tec) return fallo("Elige el técnico.", { tecnico: "Elige el técnico." });
        const ay = c.apoyo && c.apoyo !== c.tecnico ? tecnicoDe(c.apoyo) : null;
        const ini = deTexto(`${c.fecha}T${c.hora}:00`);
        const cambioF = +ini !== +x.ini;
        if (!cambioF && tec.id === x.tec?.id && (ay?.id ?? null) === (x.ay?.id ?? null) && c.duracion === x.dur && c.coordinado === (x.estado === "conf")) return bien({ aviso: "Sin cambios" });
        const antes = aFecha(x.ini);
        const horaAntes = `${String((x.ini as Date).getHours()).padStart(2, "0")}:${String((x.ini as Date).getMinutes()).padStart(2, "0")}`;
        if (c.fecha !== antes && (c.fecha < hoyTxt() || c.fecha > ultimoDia())) return fallo("Elige una fecha desde hoy.", { fecha: "Elige una fecha desde hoy y hasta 180 días más." });
        if (c.hora !== horaAntes && !horaDeAgenda(c.hora)) return fallo("Elige la hora.", { hora: "Elige una hora entre 07:00 y 19:00." });
        const eraRepr = x.estado === "repr";
        Object.assign(x, { ini, tec, ay, dur: c.duracion, estado: c.coordinado ? "conf" : cambioF || eraRepr ? "prop" : x.estado });
        delete x.pedido;
        if (cambioF) despachoConTecnico(x);
        const cli = clienteDe(x.cli)?.nombre ?? "el cliente";
        if (cambioF || eraRepr) anotar(ctx, `${eraRepr ? "propusiste otra fecha para" : "reprogramaste"} <b>${esc(x.titulo)}</b> (${esc(cli)}) para el ${dmy(ini)}`, x.id);
        const aviso = x.estado === "conf" && (cambioF || eraRepr) ? "Trabajo reprogramado" : eraRepr ? "Fecha propuesta al cliente" : cambioF ? "Nueva fecha propuesta al cliente" : "Cambios guardados";
        return bien({ aviso });
      },
      async cancelarTrabajo(ctx, id) {
        exigirAdmin(ctx);
        const x = buscar(id);
        if (!x) return fallo(NO_ESTA);
        const lista = ((d().TRABAJOS as Crudo[]).includes(x) ? d().TRABAJOS : d().TP_OTROS) as Crudo[];
        lista.splice(lista.indexOf(x), 1);
        ((d().TP_CANCEL ??= []) as Crudo[]).push(x);
        despachoSinTrabajo(x);
        anotar(ctx, `cancelaste <b>${esc(x.titulo)}</b> de ${esc(clienteDe(x.cli)?.nombre ?? "un cliente")}`);
        return bien(null);
      },
    },
    panel: {
      async tecnicos(ctx) {
        exigirAdmin(ctx);
        return (d().TECNICOS_V as Crudo[])
          .map((t): PersonaDmc => ({ id: t.id, nombre: t.n }))
          .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
      },
    },
  };
}
