import "server-only";
import { randomInt } from "node:crypto";
import type { Contexto, Permiso } from "../contratos/comun";
import type { Cotizacion, CuentaPortal, Despacho, ItemCotizacion, Perfil, RolPortal, SesionAbierta, Ticket, Trabajo } from "../contratos/modulos";
import { SinPermiso } from "../errores";
import type { CambiosCuenta, DatosCuenta, DatosTicket, Repos } from "../repos";
import { aFecha, aFechaHora, DIA_MS } from "../reglas/fechas";
import { correoValido, credencialesOcultas, evaluarClave, telDigitos, telFormato } from "../reglas/texto";
import { almacen, type Crudo } from "./almacen";

// Implementación demo de lo que usa la vista cliente desde la fase 5: tickets,
// trabajos planificados, cotizaciones y despachos, cuentas de su empresa
// (Credenciales de locales), Mi perfil y sus sesiones. Mismas reglas que el
// resto de la capa: todo se filtra por cliente y alcance de la cuenta, las
// credenciales escritas se ocultan y nada se borra salvo las cuentas que el
// administrador del cliente elimina (como el prototipo).

const d = () => almacen().d;
const ok = { ok: true as const, datos: null };
const fallo = (error: string, campos?: Record<string, string>) => ({ ok: false as const, error, campos });

// ── Filtros por contexto ────────────────────────────────────────────────────
const enSuAlcance = (ctx: Contexto, sa: string | null | undefined) => !ctx.sucursales || (sa != null && ctx.sucursales.has(sa));
const visible = (ctx: Contexto, x: Crudo) => x.cli === ctx.clienteId && enSuAlcance(ctx, x.sa);
/** Listas de trabajos, cotizaciones y despachos: el admin (fuera de la vista cliente) ve las de todos los clientes. */
const visibleLista = (ctx: Contexto, x: Crudo) => (ctx.tipo === "admin" && !ctx.vistaCliente) || visible(ctx, x);
const region = (s: Crudo) => d().REGION[s.comuna] ?? "—";
/** Sucursales del cliente en el alcance de la cuenta (ids del admin). */
const sucursalesDe = (ctx: Contexto): Crudo[] => (d().SUC_ADM as Crudo[]).filter((s) => s.cli === ctx.clienteId && enSuAlcance(ctx, s.id));
const sucursalActiva = (ctx: Contexto, sa: string) => sucursalesDe(ctx).find((s) => s.id === sa && s.estado !== "inactiva");

/** «Ahora» del demo: el día de DEMO_HOY con la hora real (prototipo: AHORA). */
function ahora(): Date {
  const h = almacen().hoy;
  const n = new Date();
  return new Date(h.getFullYear(), h.getMonth(), h.getDate(), n.getHours(), n.getMinutes(), n.getSeconds());
}

/** Sesiones de ejemplo de otros dispositivos: las del prototipo para el cliente (SESIONES) y para el admin (AP_SES). */
const ejemplos = (ctx: Contexto): Crudo[] => (ctx.tipo === "cliente" ? d().SESIONES : ctx.vistaCliente ? [] : (d().AP_SES ?? []));

const persona = (p: Crudo | null | undefined) => (p ? { id: p.id ?? "", nombre: p.n ?? "" } : null);

// ── Tickets ─────────────────────────────────────────────────────────────────
const ticketsCrudos = (): Crudo[] => [...d().TICKETS, ...d().TK_OTROS];

function ticketDto(t: Crudo): Ticket {
  return {
    id: t.id,
    clienteId: t.cli,
    sucursalId: t.sa,
    equipo: t.eq ? { modelo: t.eq.mod, ubicacion: t.eq.ubi, serie: t.eq.serie } : null,
    tipos: t.tipos ?? [],
    prioridad: t.pri,
    estado: t.estado,
    creado: aFechaHora(t.creado),
    resuelto: t.res ? aFechaHora(t.res) : null,
    tecnico: persona(t.tec),
    contacto: { nombre: t.cont?.n ?? "", telefono: t.cont?.tel ?? "" },
    descripcion: credencialesOcultas(t.desc ?? ""),
    solucion: t.sol ?? null,
    porNombre: t.por ?? "",
    adjuntos: t.adj ?? 0,
    movimientos: (t.mov ?? []).map((m: Crudo) => ({ fecha: aFechaHora(m.t), texto: m.txt, ...(m.dmc ? { mensajeDmc: m.dmc } : {}) })),
  };
}

// ── Trabajos ────────────────────────────────────────────────────────────────
const trabajosCrudos = (): Crudo[] => [...d().TRABAJOS, ...d().TP_OTROS];

function trabajoDto(x: Crudo): Trabajo {
  const ticket = x.tkObj?.$ticket ?? (x.tipo === "tk" ? x.ref : null);
  return {
    id: x.id,
    clienteId: x.cli,
    sucursalId: x.sa,
    origen: x.tipo,
    referencia: x.ref ?? "",
    titulo: x.titulo,
    tareas: x.det ?? [],
    inicio: aFechaHora(x.ini),
    duracion: x.dur ?? 0,
    tecnico: persona(x.tec) ?? { id: "", nombre: "" },
    apoyo: persona(x.ay),
    estado: x.estado,
    // TP_OTROS trae el pedido como texto plano (solo el motivo).
    pedido: x.pedido && typeof x.pedido === "object" ? { fecha: x.pedido.fecha ?? "", motivo: x.pedido.motivo ?? "" } : typeof x.pedido === "string" && x.pedido.trim() ? { fecha: "", motivo: x.pedido.trim() } : null,
    ticketId: ticket,
  };
}

// ── Cotizaciones y despachos ────────────────────────────────────────────────
const cotizCrudas = (): Crudo[] => [...d().COTIZ, ...d().AQ_COT];
const despCrudos = (): Crudo[] => [...d().DESP, ...d().AQ_DESP];

const itemDto = (i: Crudo): ItemCotizacion => ({ codigo: i.cod, descripcion: i.desc, cantidad: i.cant, precio: i.precio, descuento: i.dsc ?? 0, servicio: !!i.serv });

function cotizacionDto(c: Crudo): Cotizacion {
  return {
    folio: c.folio,
    clienteId: c.cli,
    sucursalId: c.sa ?? null,
    titulo: c.titulo,
    emitida: c.emit ? aFechaHora(c.emit) : null,
    vence: c.vence ? aFecha(c.vence) : null,
    ejecutivo: { nombre: c.ejec?.n ?? "", correo: c.ejec?.correo ?? "" },
    estado: c.estado,
    items: (c.items ?? []).map(itemDto),
    observaciones: c.obs ?? "",
    aprobacion: c.aprob ? { fecha: aFechaHora(c.aprob.fecha), por: c.aprob.por ?? "", oc: c.aprob.oc ?? "", horario: c.aprob.horario ?? "" } : null,
    rechazo: c.rech ? { fecha: aFechaHora(c.rech.fecha), motivo: c.rech.motivo ?? "", comentario: c.rech.com ?? "" } : null,
    anulacion: c.anul ? { fecha: aFechaHora(c.anul.fecha) } : null,
    solicitud: c.estado === "sol" ? { que: c.que ?? [], detalle: credencialesOcultas(c.det ?? ""), cuando: c.cuando ?? "", por: c.por ?? "" } : null,
  };
}

function despachoDto(x: Crudo): Despacho {
  return {
    id: x.id,
    cotizacion: x.cot,
    clienteId: x.cli,
    sucursalId: x.sa ?? null,
    estado: x.estado,
    fecha: x.fecha ? aFechaHora(x.fecha) : null,
    franja: x.vent ?? "",
    transporte: x.transp ?? "",
    seguimiento: x.seg ?? "",
    // El RUT de quien recibió llega enmascarado desde los datos (tercero).
    recibio: x.recibio ? { nombre: x.recibio.n, rut: x.recibio.rut } : null,
    conforme: x.conforme ?? null,
    problema: x.prob ? { tipo: x.prob.tipo, detalle: credencialesOcultas(x.prob.det ?? ""), resuelto: x.prob.res ? aFechaHora(x.prob.res) : null, nota: x.prob.nota ?? "" } : null,
    items: (x.items ?? []).map(itemDto),
    trabajoId: x.trab ?? null,
  };
}

// ── Cuentas de la empresa del cliente ───────────────────────────────────────
const rolCrudo = (id: string): Crudo | undefined => d().ROLES_P.find((r: Crudo) => r.id === id);
const permisosRol = (cli: string, rolId: string): Permiso[] => {
  const ajuste = d().PERM_CLI[`${cli}:${rolId}`];
  return Array.isArray(ajuste) ? ajuste : (rolCrudo(rolId)?.perms ?? []);
};
const veTienda = (u: Crudo, s: Crudo) => !u.alcance || u.alcance.t === "todo" || (u.alcance.t === "regiones" ? u.alcance.v.includes(region(s)) : u.alcance.v.includes(s.id));

/** Cuentas del cliente que la cuenta puede ver: todas si ve todas las tiendas; si no, las que ven alguna de sus tiendas. */
function cuentasVisibles(ctx: Contexto): Crudo[] {
  const todas = (d().CUENTAS_P as Crudo[]).filter((u) => u.cli === ctx.clienteId);
  if (!ctx.sucursales) return todas;
  const mias = sucursalesDe(ctx);
  return todas.filter((u) => mias.some((s) => veTienda(u, s)));
}

function cuentaDto(u: Crudo): CuentaPortal {
  return {
    id: u.id,
    clienteId: u.cli,
    nombre: u.nombre,
    correo: u.correo,
    usuario: u.usuario ?? null,
    telefono: u.tel ?? "",
    rolId: u.rol,
    alcance: u.alcance ?? { t: "todo", v: [] },
    estado: u.estado,
    creadaPorDmc: !!u.por?.dmc,
    creadaPor: u.por?.n ?? "",
    creada: aFecha(u.creada),
    ultimoIngreso: u.ult ? aFecha(u.ult) : null,
    bitacora: (u.bit ?? []).map((b: Crudo) => ({ fecha: aFecha(b.f), texto: b.txt })),
  };
}

/** Contraseña temporal de 12 caracteres con mayúscula, minúscula, número y símbolo (prototipo: clavePro). */
function claveTemporal(): string {
  const A = "ABCDEFGHJKLMNPQRSTUVWXYZ", a = "abcdefghijkmnpqrstuvwxyz", n = "23456789", s = "#$%&*+?!", todo = A + a + n + s;
  const r = (m: string) => m[randomInt(m.length)];
  const c = [r(A), r(a), r(n), r(s)];
  while (c.length < 12) c.push(r(todo));
  for (let i = c.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [c[i], c[j]] = [c[j], c[i]];
  }
  return c.join("");
}

const usuarioOk = (s: string) => /^[a-z0-9][a-z0-9._-]{3,39}$/.test(s);

interface Aux {
  /** Rol y alcance como texto (Tu acceso). */
  rolYAlcance(cuentaId: string): { rol: string; alcance: string } | null;
}

/** Repos de la vista cliente (fases 5 a 9). Se mezclan con los de reposDemo(). */
export function reposClienteDemo(aux: Aux): Pick<Repos, "tickets" | "trabajos" | "cotizaciones" | "despachos"> & {
  cuentas: Pick<Repos["cuentas"], "listarCuentas" | "listarRoles" | "crearCuenta" | "actualizarCuenta" | "enviarEnlaceClave" | "generarClaveTemporal" | "suspenderCuenta" | "reactivarCuenta" | "eliminarCuenta">;
  perfil: Repos["perfil"];
  sesiones: Pick<Repos["sesiones"], "listarSesiones" | "cerrarSesion" | "cerrarOtrasSesiones">;
} {
  const cuentaPropia = (ctx: Contexto, id: string) => {
    const u = cuentasVisibles(ctx).find((x) => x.id === id);
    if (!u) return { u: null, error: "No encontramos esa cuenta." };
    if (u.id === ctx.cuentaId) return { u: null, error: "Tu propia cuenta se cambia en Mi perfil." };
    return { u, error: "" };
  };
  const bitYo = (ctx: Contexto, u: Crudo, txt: string) => u.bit.push({ f: almacen().hoy, txt: `${ctx.nombre} ${txt}` });
  /** La tienda ya tiene una cuenta de ese tipo (una por tienda para local y jefe de tienda). */
  const ocupada = (ctx: Contexto, rol: string, sa: string, menos?: Crudo) =>
    (rol === "r-local" || rol === "r-tienda") && (d().CUENTAS_P as Crudo[]).find((x) => x !== menos && x.cli === ctx.clienteId && x.rol === rol && x.alcance?.t === "sucursales" && x.alcance.v.includes(sa));

  return {
    tickets: {
      async listarTickets(ctx) {
        return ticketsCrudos().filter((t) => visible(ctx, t)).map(ticketDto);
      },
      async contactosSugeridos(ctx) {
        const r: Record<string, { nombre: string; telefono: string }> = {};
        for (const u of d().CUENTAS_P as Crudo[]) {
          if (u.cli !== ctx.clienteId || u.rol !== "r-tienda" || u.estado !== "activa" || u.alcance?.t !== "sucursales") continue;
          for (const sa of u.alcance.v) if (enSuAlcance(ctx, sa) && !r[sa]) r[sa] = { nombre: u.nombre, telefono: u.tel ?? "" };
        }
        return r;
      },
      async crearTicket(ctx, x: DatosTicket) {
        const s = sucursalActiva(ctx, x.sucursal);
        if (!s) return fallo("Elige una tienda de tu alcance.", { sucursal: "Elige la tienda." });
        const n = Math.max(...ticketsCrudos().map((t) => Number(String(t.id).slice(-4)) || 0)) + 1;
        const creado = new Date(+almacen().ahora + 60e3);
        const t = {
          id: `TKT-2026-${String(n).padStart(4, "0")}`,
          cli: ctx.clienteId,
          sa: s.id,
          suc: s.ref ?? null,
          eq: { mod: "Por confirmar", ubi: "El técnico identifica el equipo", serie: "—" },
          tipos: x.tipos,
          pri: x.prioridad,
          estado: "ingresado",
          creado,
          tec: null,
          cont: { n: x.contacto, tel: telFormato(x.telefono) },
          desc: credencialesOcultas(x.descripcion),
          por: ctx.nombre,
          adj: x.adjuntos,
          mov: [{ t: creado, txt: `Ingresado por ${ctx.nombre} desde el portal` }],
        };
        (ctx.clienteId === d().PUMA_ID ? d().TICKETS : d().TK_OTROS).push(t);
        return { ok: true, datos: { id: t.id } };
      },
      confirmarSolucion: async () => fallo("Confírmalo en el sistema de tickets."),
      sigueFallando: async () => fallo("Reábrelo en el sistema de tickets."),
      crearTicketParaCliente: async () => { throw new SinPermiso(); },
      cambiarPrioridad: async () => { throw new SinPermiso(); },
      asignarTecnico: async () => { throw new SinPermiso(); },
      marcarEnTienda: async () => { throw new SinPermiso(); },
      resolverTicket: async () => { throw new SinPermiso(); },
      cerrarTicket: async () => { throw new SinPermiso(); },
      reabrirTicket: async () => { throw new SinPermiso(); },
      enviarMensajeTicket: async () => { throw new SinPermiso(); },
    },

    trabajos: {
      async listarTrabajos(ctx, rango = {}) {
        return trabajosCrudos()
          .filter((x) => visibleLista(ctx, x) && (!rango.desde || aFecha(x.ini) >= rango.desde) && (!rango.hasta || aFecha(x.ini) <= rango.hasta))
          .sort((a, b) => +a.ini - +b.ini)
          .map(trabajoDto);
      },
      async confirmarTrabajo(ctx, id) {
        const x = trabajosCrudos().find((t) => t.id === id && visible(ctx, t));
        if (!x) return fallo("No encontramos ese trabajo.");
        if (x.estado !== "prop") return fallo("Este trabajo ya no espera tu confirmación.");
        x.estado = "conf";
        return ok;
      },
      async pedirOtraFecha(ctx, id, pedido) {
        const x = trabajosCrudos().find((t) => t.id === id && visible(ctx, t));
        if (!x) return fallo("No encontramos ese trabajo.");
        if (x.ini < almacen().hoy) return fallo("Ese trabajo ya pasó.");
        x.estado = "repr";
        x.pedido = { fecha: pedido.fecha, motivo: credencialesOcultas(pedido.motivo) };
        return ok;
      },
      agendarTrabajo: async () => { throw new SinPermiso(); },
      marcarConfirmado: async () => { throw new SinPermiso(); },
      reprogramarTrabajo: async () => { throw new SinPermiso(); },
      cancelarTrabajo: async () => { throw new SinPermiso(); },
    },

    cotizaciones: {
      async listarCotizaciones(ctx) {
        return cotizCrudas().filter((c) => visibleLista(ctx, c)).map(cotizacionDto);
      },
      async pedirCotizacion(ctx, x) {
        const s = sucursalActiva(ctx, x.sucursal);
        if (!s) return fallo("Elige una tienda de tu alcance.", { sucursal: "Elige la tienda." });
        const lista = ctx.clienteId === d().PUMA_ID ? d().COTIZ : d().AQ_COT;
        const n = cotizCrudas().filter((c) => c.estado === "sol").length + 14;
        const sol = { folio: "SOL-2026-00" + n, estado: "sol", emit: ahora(), cli: ctx.clienteId, sa: s.id, suc: s.ref ?? null, titulo: x.que.join(", "), que: x.que, det: credencialesOcultas(x.detalle), cuando: x.cuando, ejec: d().QD_EJEC, por: ctx.nombre, items: [] };
        lista.push(sol);
        return { ok: true, datos: { id: sol.folio } };
      },
      async aprobarCotizacion(ctx, folio, x) {
        const c = cotizCrudas().find((z) => z.folio === folio && visible(ctx, z));
        if (!c) return fallo("No encontramos esa cotización.");
        if (c.estado !== "pend") return fallo("Esta cotización ya no espera tu respuesta.");
        c.estado = "aprob";
        c.aprob = { fecha: ahora(), por: ctx.nombre, oc: x.oc, horario: x.horario };
        const productos = (c.items as Crudo[]).filter((i) => !i.serv);
        if (productos.length) {
          const lista = ctx.clienteId === d().PUMA_ID ? d().DESP : d().AQ_DESP;
          lista.push({ id: "GD-0" + (18467 + despCrudos().length), cot: c.folio, cli: c.cli, sa: c.sa, suc: c.suc ?? null, items: productos, estado: "prep", transp: "", conforme: null });
        }
        return ok;
      },
      async rechazarCotizacion(ctx, folio, x) {
        const c = cotizCrudas().find((z) => z.folio === folio && visible(ctx, z));
        if (!c) return fallo("No encontramos esa cotización.");
        if (c.estado !== "pend") return fallo("Esta cotización ya no espera tu respuesta.");
        c.estado = "rech";
        c.rech = { fecha: ahora(), motivo: x.motivo, com: credencialesOcultas(x.comentario) };
        return ok;
      },
      async preguntarCotizacion(ctx, folio) {
        const c = cotizCrudas().find((z) => z.folio === folio && visible(ctx, z));
        if (!c) return fallo("No encontramos esa cotización.");
        // El correo al ejecutivo sale en la etapa de datos; en el demo solo se acepta.
        return ok;
      },
      crearCotizacion: async () => { throw new SinPermiso(); },
      descartarSolicitud: async () => { throw new SinPermiso(); },
      recordarCotizacion: async () => { throw new SinPermiso(); },
      extenderValidez: async () => { throw new SinPermiso(); },
      reactivarCotizacion: async () => { throw new SinPermiso(); },
      anularCotizacion: async () => { throw new SinPermiso(); },
      registrarAprobacion: async () => { throw new SinPermiso(); },
    },

    despachos: {
      async listarDespachos(ctx) {
        return despCrudos().filter((x) => visibleLista(ctx, x)).map(despachoDto);
      },
      async confirmarRecepcion(ctx, guia) {
        const x = despCrudos().find((z) => z.id === guia && visible(ctx, z));
        if (!x) return fallo("No encontramos ese despacho.");
        if (x.estado !== "entr" || x.conforme !== null) return fallo("Este despacho no espera tu confirmación.");
        x.conforme = true;
        return ok;
      },
      async reportarProblemaDespacho(ctx, guia, p) {
        const x = despCrudos().find((z) => z.id === guia && visible(ctx, z));
        if (!x) return fallo("No encontramos ese despacho.");
        if (x.estado !== "entr" || x.conforme !== null) return fallo("Este despacho no espera tu confirmación.");
        x.conforme = false;
        x.prob = { tipo: p.tipo, det: credencialesOcultas(p.detalle) };
        return ok;
      },
      agendarDespacho: async () => { throw new SinPermiso(); },
      marcarEnRuta: async () => { throw new SinPermiso(); },
      registrarEntrega: async () => { throw new SinPermiso(); },
      resolverProblemaDespacho: async () => { throw new SinPermiso(); },
    },

    cuentas: {
      async listarCuentas(ctx) {
        return cuentasVisibles(ctx).map(cuentaDto);
      },
      async listarRoles(ctx) {
        const cli = ctx.clienteId ?? "";
        return (d().ROLES_P as Crudo[])
          .filter((r) => !r.cli || r.cli === cli)
          .map((r): RolPortal => ({ id: r.id, nombre: r.nombre, descripcion: r.desc ?? "", alcance: r.alc ?? "libre", permisos: permisosRol(cli, r.id), base: !r.cli }));
      },
      async crearCuenta(ctx, x: DatosCuenta) {
        const r = rolCrudo(x.rol);
        if (!r || x.rol === "r-adm" || (r.cli && r.cli !== ctx.clienteId)) return fallo("Elige un tipo de cuenta válido.");
        const alc = r.alc ?? "libre";
        const campos: Record<string, string> = {};
        const loc = x.rol === "r-local";
        let alcance: CuentaPortal["alcance"] = { t: "todo", v: [] };
        if (alc === "una") {
          const s = x.tienda ? sucursalActiva(ctx, x.tienda) : null;
          if (!s) campos.tienda = "Elige la tienda.";
          else {
            const otra = ocupada(ctx, x.rol, s.id);
            if (otra) campos.tienda = `Esa tienda ya tiene ${loc ? "cuenta de local" : "jefe de tienda"}: ${otra.usuario || otra.nombre}.`;
            alcance = { t: "sucursales", v: [s.id] };
          }
        } else if (alc !== "todo") {
          const regs = (x.regiones ?? []).filter((g) => sucursalesDe(ctx).some((s) => region(s) === g));
          if (!regs.length) campos.regiones = "Marca al menos una región.";
          alcance = { t: "regiones", v: regs };
        } else if (ctx.sucursales) return fallo("Solo un administrador con todas las tiendas crea cuentas con todas las tiendas.");
        const usuario = (x.usuario ?? "").trim().toLowerCase();
        const nombre = (x.nombre ?? "").trim().replace(/\s+/g, " ");
        const correo = x.correo.trim().toLowerCase();
        const tel = telDigitos(x.telefono ?? "");
        if (loc && !usuarioOk(usuario)) campos.usuario = "Usa de 4 a 40 letras, números, punto o guion, sin espacios.";
        else if (loc && (d().CUENTAS_P as Crudo[]).some((u) => u.usuario === usuario)) campos.usuario = "Ese usuario ya existe.";
        if (!loc && nombre.length < 3) campos.nombre = "Escribe nombre y apellido.";
        if (!correoValido(correo)) campos.correo = "Revisa el formato del correo.";
        else if ((d().CUENTAS_P as Crudo[]).some((u) => u.correo === correo) || d().USUARIO_ADM.correo.toLowerCase() === correo) campos.correo = "Ese correo ya tiene una cuenta en el portal.";
        if (tel && tel.length !== 9) campos.telefono = "Debe tener 9 dígitos.";
        if (Object.keys(campos).length) return fallo("Revisa los datos marcados.", campos);
        const hoy = almacen().hoy;
        const tmp = x.entrega === "tmp";
        const clave = tmp ? claveTemporal() : undefined;
        const id = "u" + ((d().CUENTAS_P as Crudo[]).reduce((m, u) => Math.max(m, Number(String(u.id).slice(1)) || 0), 0) + 1);
        const u = {
          id,
          cli: ctx.clienteId,
          nombre: loc ? "Local " + (sucursalesDe(ctx).find((s) => s.id === alcance.v[0])?.nombre ?? usuario) : nombre,
          ...(loc ? { usuario } : {}),
          correo,
          tel: tel ? telFormato(tel) : "",
          rol: x.rol,
          alcance,
          estado: tmp ? "activa" : "invitada",
          por: { n: ctx.nombre, dmc: false },
          creada: hoy,
          ult: null,
          bit: [{ f: hoy, txt: `Cuenta creada por ${ctx.nombre}${tmp ? " con contraseña temporal" : "; invitación enviada"}` }],
        };
        d().CUENTAS_P.push(u);
        if (clave) almacen().clavesCambiadas.add(id); // solo marca: el texto de la clave nunca se guarda
        return { ok: true, datos: { id, ...(clave ? { claveTemporal: clave } : {}) } };
      },
      async actualizarCuenta(ctx, id, cambios: CambiosCuenta) {
        const { u, error } = cuentaPropia(ctx, id);
        if (!u) return fallo(error);
        if ("rol" in cambios) {
          const r = rolCrudo(cambios.rol);
          if (!r || cambios.rol === "r-adm" || (r.cli && r.cli !== ctx.clienteId)) return fallo("Elige un tipo de cuenta válido.");
          if (cambios.rol === u.rol) return { ok: true, datos: {} };
          const alc = r.alc ?? "libre";
          u.rol = cambios.rol;
          bitYo(ctx, u, `cambió el tipo a ${r.nombre}`);
          // Si el alcance actual no calza con el nuevo tipo, se pide elegirlo de nuevo.
          const unaOk = u.alcance.t === "sucursales" && u.alcance.v.length === 1 && !ocupada(ctx, u.rol, u.alcance.v[0], u);
          if (alc === "todo") u.alcance = { t: "todo", v: [] };
          else if ((alc === "una" && !unaOk) || (alc === "varias" && u.alcance.t === "todo")) return { ok: true, datos: { aviso: alc === "una" ? "Ahora elige su tienda" : "Ahora elige sus tiendas" } };
          return { ok: true, datos: { aviso: "Tipo de cuenta actualizado" } };
        }
        if ("alcance" in cambios) {
          const a = cambios.alcance;
          const mias = sucursalesDe(ctx);
          const alc = rolCrudo(u.rol)?.alc ?? "libre";
          if (alc === "todo") return fallo("Este tipo de cuenta ve todas las tiendas.");
          if (a.t === "todo" && (alc !== "libre" || ctx.sucursales)) return fallo("Elige regiones o tiendas.");
          const v = a.t === "regiones" ? a.v.filter((g) => mias.some((s) => region(s) === g)) : a.t === "sucursales" ? a.v.filter((sa) => mias.some((s) => s.id === sa)) : [];
          if (a.t !== "todo" && !v.length) return fallo(a.t === "regiones" ? "Marca al menos una región." : "Marca al menos una tienda.");
          if (alc === "una") {
            if (a.t !== "sucursales" || v.length !== 1) return fallo("Elige la tienda.");
            const otra = ocupada(ctx, u.rol, v[0], u);
            if (otra) return fallo(`Esa tienda ya tiene ${u.rol === "r-local" ? "cuenta de local" : "jefe de tienda"}: ${otra.usuario || otra.nombre}.`);
          }
          // Sin cambios no hay Historial ni aviso (prototipo: compara antes de guardar).
          const mismo = (x: string[], y: string[]) => x.length === y.length && [...x].sort().join("|") === [...y].sort().join("|");
          if (u.alcance.t === a.t && mismo(u.alcance.v ?? [], v)) return { ok: true, datos: {} };
          u.alcance = { t: a.t, v };
          bitYo(ctx, u, "cambió las tiendas que ve");
          return { ok: true, datos: { aviso: "Tiendas actualizadas" } };
        }
        const x = cambios.datos;
        const loc = u.rol === "r-local";
        const campos: Record<string, string> = {};
        const usuario = (x.usuario ?? "").trim().toLowerCase();
        const nombre = (x.nombre ?? "").trim().replace(/\s+/g, " ");
        const correo = x.correo.trim().toLowerCase();
        const tel = telDigitos(x.telefono);
        if (!loc && nombre.length < 3) campos.nombre = "Escribe nombre y apellido.";
        if (loc && !usuarioOk(usuario)) campos.usuario = "Usa de 4 a 40 letras, números, punto o guion, sin espacios.";
        else if (loc && (d().CUENTAS_P as Crudo[]).some((z) => z !== u && z.usuario === usuario)) campos.usuario = "Ese usuario ya existe.";
        if (!correoValido(correo)) campos.correo = "Revisa el formato del correo.";
        else if ((d().CUENTAS_P as Crudo[]).some((z) => z !== u && z.correo === correo)) campos.correo = "Ese correo ya tiene una cuenta en el portal.";
        if (tel && tel.length !== 9) campos.telefono = "Debe tener 9 dígitos.";
        if (Object.keys(campos).length) return fallo("Revisa los datos marcados.", campos);
        const telNuevo = tel ? telFormato(tel) : "";
        if ((loc ? usuario === (u.usuario ?? "") : nombre === u.nombre) && correo === u.correo && telNuevo === (u.tel ?? "")) return { ok: true, datos: {} };
        if (loc) u.usuario = usuario;
        else u.nombre = nombre;
        u.correo = correo;
        u.tel = telNuevo;
        bitYo(ctx, u, "editó los datos de la cuenta");
        return { ok: true, datos: { aviso: "Datos guardados" } };
      },
      async enviarEnlaceClave(ctx, id) {
        const { u, error } = cuentaPropia(ctx, id);
        if (!u) return fallo(error);
        if (u.estado === "suspendida") return fallo("La cuenta está suspendida: reactívala primero.");
        bitYo(ctx, u, u.estado === "invitada" ? "reenvió la invitación" : "envió un enlace para restablecer la contraseña");
        return ok;
      },
      async generarClaveTemporal(ctx, id) {
        const { u, error } = cuentaPropia(ctx, id);
        if (!u) return fallo(error);
        if (u.estado === "suspendida") return fallo("La cuenta está suspendida: reactívala primero.");
        bitYo(ctx, u, "generó una contraseña temporal");
        almacen().clavesCambiadas.add(u.id);
        return { ok: true, datos: { clave: claveTemporal() } };
      },
      async suspenderCuenta(ctx, id) {
        const { u, error } = cuentaPropia(ctx, id);
        if (!u) return fallo(error);
        u.estado = "suspendida";
        bitYo(ctx, u, "suspendió la cuenta");
        // Suspender corta sus sesiones abiertas.
        for (const s of almacen().sesiones.values()) if (s.cuentaId === u.id && !s.revocada) s.revocada = new Date();
        return ok;
      },
      async reactivarCuenta(ctx, id) {
        const { u, error } = cuentaPropia(ctx, id);
        if (!u) return fallo(error);
        u.estado = u.ult ? "activa" : "invitada";
        bitYo(ctx, u, "reactivó la cuenta");
        return ok;
      },
      async eliminarCuenta(ctx, id) {
        const { u, error } = cuentaPropia(ctx, id);
        if (!u) return fallo(error);
        const L = d().CUENTAS_P as Crudo[];
        L.splice(L.indexOf(u), 1);
        for (const s of almacen().sesiones.values()) if (s.cuentaId === u.id && !s.revocada) s.revocada = new Date();
        return ok;
      },
    },

    perfil: {
      async obtenerPerfil(ctx): Promise<Perfil> {
        const extra = almacen().perfiles.get(ctx.cuentaId);
        const ra = aux.rolYAlcance(ctx.cuentaId);
        const u = (d().CUENTAS_P as Crudo[]).find((x) => x.id === ctx.cuentaId);
        return {
          nombre: ctx.nombre,
          correo: ctx.correo,
          telefono: u?.tel ?? "",
          cargo: "",
          rolTexto: ra?.rol ?? "",
          alcanceTexto: ra?.alcance ?? "",
          foto: extra?.foto ?? null,
          dosPasos: false,
          avisos: { visitas: false, tickets: false, garantia: false, ...(extra?.avisos ?? {}) },
        };
      },
      async actualizarPerfil(ctx, x) {
        const u = (d().CUENTAS_P as Crudo[]).find((z) => z.id === ctx.cuentaId);
        if (!u) throw new SinPermiso();
        const campos: Record<string, string> = {};
        const nombre = x.nombre.trim().replace(/\s+/g, " ");
        const correo = x.correo.trim().toLowerCase();
        const tel = telDigitos(x.telefono);
        if (nombre.length < 3) campos.nombre = "Escribe tu nombre y apellido.";
        if (!correoValido(correo)) campos.correo = "Revisa el formato del correo.";
        else if ((d().CUENTAS_P as Crudo[]).some((z) => z !== u && z.correo === correo) || d().USUARIO_ADM.correo.toLowerCase() === correo) campos.correo = "Ese correo ya tiene una cuenta en el portal.";
        if (tel && tel.length !== 9) campos.telefono = "Debe tener 9 dígitos, por ejemplo 9 1234 5678 o 2 2345 6789.";
        if (Object.keys(campos).length) return fallo("Revisa los datos marcados.", campos);
        u.nombre = nombre;
        u.correo = correo;
        u.tel = tel ? telFormato(tel) : "";
        if (u.correo === d().CLIENTE.usuario.correo || ctx.correo === d().CLIENTE.usuario.correo) Object.assign(d().CLIENTE.usuario, { nombre, correo, telefono: u.tel });
        return ok;
      },
      async subirFoto(ctx, img) {
        if (!["image/jpeg", "image/png", "image/webp"].includes(img.mime)) return fallo("Usa una imagen JPG, PNG o WEBP.");
        if (img.bytes.length > 5 * 1024 * 1024) return fallo("La imagen pesa más de 5 MB.");
        const p = almacen().perfiles.get(ctx.cuentaId) ?? { foto: null, avisos: {} };
        p.foto = `data:${img.mime};base64,${Buffer.from(img.bytes).toString("base64")}`;
        almacen().perfiles.set(ctx.cuentaId, p);
        return ok;
      },
      async quitarFoto(ctx) {
        const p = almacen().perfiles.get(ctx.cuentaId);
        if (p) p.foto = null;
        return ok;
      },
      async guardarAvisosCorreo(ctx, avisos) {
        const p = almacen().perfiles.get(ctx.cuentaId) ?? { foto: null, avisos: {} };
        for (const k of ["visitas", "tickets", "garantia"]) if (typeof avisos[k] === "boolean") p.avisos[k] = avisos[k];
        almacen().perfiles.set(ctx.cuentaId, p);
        return ok;
      },
      async cambiarContrasena(ctx, actual, nueva) {
        // En el demo no hay contraseñas guardadas: la actual solo debe venir escrita.
        if (!actual) return fallo("Escribe tu contraseña actual.", { actual: "Escribe tu contraseña actual." });
        if (!evaluarClave(nueva, nueva).cumple) return fallo("La nueva contraseña no cumple todas las reglas.", { nueva: "La nueva contraseña no cumple todas las reglas." });
        if (nueva === actual) return fallo("Debe ser distinta de la actual.", { nueva: "Debe ser distinta de la actual." });
        almacen().clavesCambiadas.add(ctx.cuentaId);
        // Cambiar la contraseña cierra las demás sesiones de la cuenta (no la actual).
        for (const s of almacen().sesiones.values()) if (s.cuentaId === ctx.cuentaId && s.id !== ctx.sesionId && !s.revocada) s.revocada = new Date();
        return ok;
      },
    },

    sesiones: {
      async listarSesiones(ctx) {
        const reales: SesionAbierta[] = [...almacen().sesiones.values()]
          .filter((s) => s.cuentaId === ctx.cuentaId && !s.revocada)
          .sort((a, b) => +b.ultimoUso - +a.ultimoUso)
          .map((s) => {
            const actual = s.id === ctx.sesionId;
            const dias = Math.max(0, Math.round((Date.now() - +s.ultimoUso) / DIA_MS));
            return { id: s.id, dispositivo: s.dispositivo || "Navegador", lugar: "Santiago", cuando: actual ? "Activa ahora" : dias === 0 ? "Hoy" : `Hace ${dias} ${dias === 1 ? "día" : "días"}`, actual, icono: /iphone|android|móvil|celular/i.test(s.dispositivo) ? "tel" : "pc" };
          });
        // Más las de ejemplo del prototipo (otros dispositivos), mientras la cuenta no las cierre.
        const ejemplo: SesionAbierta[] = ejemplos(ctx).length
          ? ejemplos(ctx).filter((s) => !s.actual && !almacen().sesionesDemoCerradas.has(`${ctx.cuentaId}:${s.id}`)).map((s) => ({ id: "demo-" + s.id, dispositivo: s.disp, lugar: s.lugar, cuando: s.cuando, actual: false, icono: s.ic }))
          : [];
        return [...reales.sort((a, b) => Number(b.actual) - Number(a.actual)), ...ejemplo];
      },
      async cerrarSesion(ctx, id) {
        if (id === ctx.sesionId) return fallo("Para cerrar esta sesión usa «Cerrar sesión».");
        if (id.startsWith("demo-")) {
          almacen().sesionesDemoCerradas.add(`${ctx.cuentaId}:${id.slice(5)}`);
          return ok;
        }
        const s = almacen().sesiones.get(id);
        if (!s || s.cuentaId !== ctx.cuentaId || s.revocada) return fallo("Esa sesión ya no está abierta.");
        s.revocada = new Date();
        return ok;
      },
      async cerrarOtrasSesiones(ctx) {
        let n = 0;
        for (const s of almacen().sesiones.values()) if (s.cuentaId === ctx.cuentaId && s.id !== ctx.sesionId && !s.revocada) { s.revocada = new Date(); n++; }
        for (const s of ejemplos(ctx)) {
          const k = `${ctx.cuentaId}:${s.id}`;
          if (!s.actual && !almacen().sesionesDemoCerradas.has(k)) { almacen().sesionesDemoCerradas.add(k); n++; }
        }
        return { ok: true, datos: { cerradas: n } };
      },
    },
  };
}
