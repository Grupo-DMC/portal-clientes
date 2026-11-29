import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import type { Contexto, Permiso } from "../contratos/comun";
import type { Cliente, CuentaDemo, CuentaPortal } from "../contratos/modulos";
import { pendiente, SinPermiso } from "../errores";
import type { Repos } from "../repos";
import { aFecha, aFechaHora } from "../reglas/fechas";
import { evaluarClave } from "../reglas/texto";
import { almacen, reiniciarAlmacen, type Crudo } from "./almacen";

// Implementación demo de la capa de datos (plan §0.1). En la fase 1 están los
// métodos que usa la base: login, sesión, cliente de la sesión, contadores de la
// barra lateral, avisos sin leer, auditoría y reinicio. El resto responde
// PendienteDeFase con el número de fase en que llega (plan §0.5).

const d = () => almacen().d;
const ID_ADMIN = "adm-1";
const DIA = 864e5;

// ── Cuentas ─────────────────────────────────────────────────────────────────
const ROL_CORTO: Record<string, string> = { "r-adm": "Administrador", "r-zona": "Jefe de zona", "r-tienda": "Jefe de tienda", "r-local": "Cuenta de local" };

function regionDeSucursal(s: Crudo): string {
  return d().REGION[s.comuna] ?? "—";
}

function alcanceTexto(u: Crudo): string {
  const a = u.alcance;
  if (!a || a.t === "todo") return "Todas las tiendas";
  if (a.t === "regiones") return a.v.length === 1 ? "Región " + a.v[0] : `${a.v.length} regiones`;
  if (a.v.length === 1) {
    const s = d().SUC_ADM.find((x: Crudo) => x.id === a.v[0]);
    return s ? s.nombre : "1 sucursal";
  }
  return `${a.v.length} sucursales`;
}

function cuentaDemoDe(u: Crudo): CuentaDemo {
  const cli = d().CLIENTES_ADM.find((c: Crudo) => c.id === u.cli);
  const esSofia = u.correo === d().CLIENTE.usuario.correo;
  const rol = d().ROLES_P.find((r: Crudo) => r.id === u.rol);
  return {
    id: u.id,
    tipo: "cliente",
    nombre: u.nombre,
    rolTexto: esSofia ? d().CLIENTE.usuario.rol : (ROL_CORTO[u.rol] ?? rol?.nombre ?? "Cuenta"),
    correo: u.correo,
    usuario: u.usuario ?? null,
    clienteNombre: cli?.nombre ?? null,
    alcanceTexto: alcanceTexto(u),
  };
}

function cuentaAdmin(): CuentaDemo {
  const a = d().USUARIO_ADM;
  return { id: ID_ADMIN, tipo: "admin", nombre: a.nombre, rolTexto: a.rol, correo: a.correo, usuario: a.usuario ?? null, clienteNombre: null, alcanceTexto: a.alcance ?? "Todos los clientes" };
}

function permisosDe(cli: string, rolId: string): Permiso[] {
  const ajuste = d().PERM_CLI[`${cli}:${rolId}`];
  if (Array.isArray(ajuste)) return ajuste;
  return d().ROLES_P.find((r: Crudo) => r.id === rolId)?.perms ?? [];
}

/** Ids de sucursal (s…) que ve un alcance; null = todas las del cliente. */
function sucursalesDe(cli: string, alcance: CuentaPortal["alcance"]): string[] | null {
  if (!alcance || alcance.t === "todo") return null;
  const delCliente = d().SUC_ADM.filter((s: Crudo) => s.cli === cli);
  if (alcance.t === "regiones") return delCliente.filter((s: Crudo) => alcance.v.includes(regionDeSucursal(s))).map((s: Crudo) => s.id);
  return delCliente.filter((s: Crudo) => alcance.v.includes(s.id)).map((s: Crudo) => s.id);
}

// ── Filtros por contexto (siempre en la capa de datos) ─────────────────────
const deSuCliente = (ctx: Contexto, x: Crudo) => ctx.tipo === "admin" && !ctx.vistaCliente ? true : x.cli === ctx.clienteId;
const enSuAlcance = (ctx: Contexto, sa: string | null | undefined) => !ctx.sucursales || (sa != null && ctx.sucursales.has(sa));
const visible = (ctx: Contexto, x: Crudo) => deSuCliente(ctx, x) && enSuAlcance(ctx, x.sa);

const vigente = (t: Crudo) => ["ingresado", "asignado", "visita"].includes(t.estado);

function clienteDto(c: Crudo): Cliente {
  return {
    id: c.id,
    nombre: c.nombre,
    razonSocial: c.razon,
    rut: c.rut,
    marcas: c.marcas,
    sucursales: c.suc,
    cuentas: c.cta,
    visitasAnio: c.vis,
    ultimaVisita: c.ult ? aFecha(c.ult) : null,
    planCalibracion: !!c.plan,
    prueba: !!c.prueba,
    estado: c.estado,
    logo: c.logo ?? null,
  };
}

// ── Avisos (preferencias por defecto del prototipo) ─────────────────────────
function preferenciasPorDefecto(eventos: Crudo[]): Record<string, string> {
  return Object.fromEntries(eventos.flatMap((g) => g.items).map((i: Crudo) => [i.k, i.def]));
}

export function reposDemo(): Repos {
  return {
    clientes: {
      async obtenerCliente(ctx) {
        const c = d().CLIENTES_ADM.find((x: Crudo) => x.id === ctx.clienteId);
        return c ? clienteDto(c) : null;
      },
      listarClientes: async () => pendiente("listarClientes", 17),
      detalleCliente: async () => pendiente("detalleCliente", 17),
      crearCliente: async () => pendiente("crearCliente", 17),
      actualizarCliente: async () => pendiente("actualizarCliente", 17),
      desactivarCliente: async () => pendiente("desactivarCliente", 17),
      activarCliente: async () => pendiente("activarCliente", 17),
      subirLogoCliente: async () => pendiente("subirLogoCliente", 17),
      quitarLogoCliente: async () => pendiente("quitarLogoCliente", 17),
    },
    sucursales: {
      listarSucursales: async () => pendiente("listarSucursales", 3),
      detalleSucursal: async () => pendiente("detalleSucursal", 3),
      crearSucursal: async () => pendiente("crearSucursal", 18),
      actualizarSucursal: async () => pendiente("actualizarSucursal", 18),
      desactivarSucursal: async () => pendiente("desactivarSucursal", 18),
      activarSucursal: async () => pendiente("activarSucursal", 18),
    },
    malls: {
      listarMalls: async () => pendiente("listarMalls", 19),
      crearMall: async () => pendiente("crearMall", 19),
      actualizarMall: async () => pendiente("actualizarMall", 19),
      desactivarMall: async () => pendiente("desactivarMall", 19),
      activarMall: async () => pendiente("activarMall", 19),
    },
    visitas: {
      listarVisitas: async () => pendiente("listarVisitas", 4),
      detalleVisita: async () => pendiente("detalleVisita", 4),
      listarEvidencia: async () => pendiente("listarEvidencia", 4),
    },
    problemas: {
      listarProblemas: async () => pendiente("listarProblemas", 15),
      actualizarProblema: async () => pendiente("actualizarProblema", 15),
      agendarVisitaProblema: async () => pendiente("agendarVisitaProblema", 15),
    },
    tickets: {
      listarTickets: async () => pendiente("listarTickets", 5),
      crearTicket: async () => pendiente("crearTicket", 5),
      confirmarSolucion: async () => pendiente("confirmarSolucion", 5),
      sigueFallando: async () => pendiente("sigueFallando", 5),
      crearTicketParaCliente: async () => pendiente("crearTicketParaCliente", 13),
      cambiarPrioridad: async () => pendiente("cambiarPrioridad", 13),
      asignarTecnico: async () => pendiente("asignarTecnico", 13),
      marcarEnTienda: async () => pendiente("marcarEnTienda", 13),
      resolverTicket: async () => pendiente("resolverTicket", 13),
      cerrarTicket: async () => pendiente("cerrarTicket", 13),
      reabrirTicket: async () => pendiente("reabrirTicket", 13),
      enviarMensajeTicket: async () => pendiente("enviarMensajeTicket", 13),
    },
    trabajos: {
      listarTrabajos: async () => pendiente("listarTrabajos", 6),
      confirmarTrabajo: async () => pendiente("confirmarTrabajo", 6),
      pedirOtraFecha: async () => pendiente("pedirOtraFecha", 6),
      agendarTrabajo: async () => pendiente("agendarTrabajo", 14),
      marcarConfirmado: async () => pendiente("marcarConfirmado", 14),
      reprogramarTrabajo: async () => pendiente("reprogramarTrabajo", 14),
      cancelarTrabajo: async () => pendiente("cancelarTrabajo", 14),
    },
    cotizaciones: {
      listarCotizaciones: async () => pendiente("listarCotizaciones", 7),
      pedirCotizacion: async () => pendiente("pedirCotizacion", 7),
      aprobarCotizacion: async () => pendiente("aprobarCotizacion", 7),
      rechazarCotizacion: async () => pendiente("rechazarCotizacion", 7),
      preguntarCotizacion: async () => pendiente("preguntarCotizacion", 7),
      crearCotizacion: async () => pendiente("crearCotizacion", 16),
      descartarSolicitud: async () => pendiente("descartarSolicitud", 16),
      recordarCotizacion: async () => pendiente("recordarCotizacion", 16),
      extenderValidez: async () => pendiente("extenderValidez", 16),
      reactivarCotizacion: async () => pendiente("reactivarCotizacion", 16),
      anularCotizacion: async () => pendiente("anularCotizacion", 16),
      registrarAprobacion: async () => pendiente("registrarAprobacion", 16),
    },
    despachos: {
      listarDespachos: async () => pendiente("listarDespachos", 7),
      confirmarRecepcion: async () => pendiente("confirmarRecepcion", 7),
      reportarProblemaDespacho: async () => pendiente("reportarProblemaDespacho", 7),
      agendarDespacho: async () => pendiente("agendarDespacho", 16),
      marcarEnRuta: async () => pendiente("marcarEnRuta", 16),
      registrarEntrega: async () => pendiente("registrarEntrega", 16),
      resolverProblemaDespacho: async () => pendiente("resolverProblemaDespacho", 16),
    },
    cuentas: {
      async buscarParaLogin(identificador) {
        const id = identificador.trim().toLowerCase();
        if (!id) return null;
        const adm = d().USUARIO_ADM;
        if (adm.correo.toLowerCase() === id || adm.usuario?.toLowerCase() === id) return cuentaAdmin();
        const u = d().CUENTAS_P.find((x: Crudo) => x.correo?.toLowerCase() === id || x.usuario?.toLowerCase() === id);
        return u ? cuentaDemoDe(u) : null;
      },
      async listarCuentasDemo() {
        // Las cinco del plan: admin, administradora de Puma, jefe de zona, jefe de tienda y cuenta de local.
        const puma = d().CUENTAS_P.filter((u: Crudo) => u.cli === d().PUMA_ID && u.estado === "activa");
        const una = (rol: string, nombre?: string) => puma.find((u: Crudo) => u.rol === rol && (!nombre || u.nombre === nombre));
        const elegidas = [
          una("r-adm", d().CLIENTE.usuario.nombre),
          una("r-zona", "Rodrigo Pizarro"),
          una("r-tienda"),
          una("r-local"),
        ].filter(Boolean);
        return [cuentaAdmin(), ...elegidas.map(cuentaDemoDe)];
      },
      async cuentaDeSesion(cuentaId) {
        if (cuentaId === ID_ADMIN) return { cuenta: cuentaAdmin(), clienteId: null, rolId: null, alcance: null, permisos: [], estado: "activa" };
        const u = d().CUENTAS_P.find((x: Crudo) => x.id === cuentaId);
        if (!u) return null;
        return { cuenta: cuentaDemoDe(u), clienteId: u.cli, rolId: u.rol, alcance: u.alcance, permisos: permisosDe(u.cli, u.rol), estado: u.estado };
      },
      sucursalesDeAlcance: async (clienteId, alcance) => sucursalesDe(clienteId, alcance),
      listarCuentas: async () => pendiente("listarCuentas", 8),
      listarRoles: async () => pendiente("listarRoles", 8),
      listarSolicitudesClave: async () => pendiente("listarSolicitudesClave", 20),
      crearCuenta: async () => pendiente("crearCuenta", 8),
      actualizarCuenta: async () => pendiente("actualizarCuenta", 8),
      enviarEnlaceClave: async () => pendiente("enviarEnlaceClave", 8),
      generarClaveTemporal: async () => pendiente("generarClaveTemporal", 8),
      suspenderCuenta: async () => pendiente("suspenderCuenta", 8),
      reactivarCuenta: async () => pendiente("reactivarCuenta", 8),
      eliminarCuenta: async () => pendiente("eliminarCuenta", 8),
      guardarRol: async () => pendiente("guardarRol", 8),
      eliminarRol: async () => pendiente("eliminarRol", 8),
      restaurarPermisosDmc: async () => pendiente("restaurarPermisosDmc", 8),
      async pedirRestablecer(correo) {
        const c = correo.trim().toLowerCase();
        const adm = d().USUARIO_ADM;
        const u = adm.correo.toLowerCase() === c ? { id: ID_ADMIN, estado: "activa" } : d().CUENTAS_P.find((x: Crudo) => x.correo?.toLowerCase() === c);
        if (!u || u.estado === "suspendida") return { token: null };
        const token = randomBytes(24).toString("base64url");
        almacen().tokens.set(token, { token, cuentaId: u.id, vence: new Date(Date.now() + 60 * 60e3), usado: null });
        return { token };
      },
      async tokenVigente(token) {
        const t = almacen().tokens.get(token);
        return !!t && !t.usado && t.vence > new Date();
      },
      async restablecerClave(token, nueva) {
        const t = almacen().tokens.get(token);
        if (!t || t.usado || t.vence <= new Date()) return { ok: false, error: "Este enlace ya se usó o venció. Pide uno nuevo." };
        const ev = evaluarClave(nueva, nueva);
        if (!ev.cumple) return { ok: false, error: "La nueva contraseña no cumple todas las reglas.", campos: { nueva: "La nueva contraseña no cumple todas las reglas." } };
        t.usado = new Date(); // un solo uso
        almacen().clavesCambiadas.add(t.cuentaId);
        // Cambiar la contraseña cierra las demás sesiones de la cuenta.
        for (const s of almacen().sesiones.values()) if (s.cuentaId === t.cuentaId && !s.revocada) s.revocada = new Date();
        return { ok: true, datos: null };
      },
    },
    notificaciones: {
      listarNotificaciones: async () => pendiente("listarNotificaciones", 10),
      async noLeidas(ctx) {
        const adm = ctx.tipo === "admin" && !ctx.vistaCliente;
        if (!adm && ctx.clienteId !== d().PUMA_ID) return 0;
        const lista: Crudo[] = adm ? d().NT_LIST_A : d().NTF_C;
        const pref = preferenciasPorDefecto(adm ? d().NT_EV_A : d().NT_EV_C);
        return lista.filter((n) => n.ev !== "mio" && (pref[n.ev] ?? "mostrar") === "avisar" && !n.read).length;
      },
      marcarLeida: async () => pendiente("marcarLeida", 10),
      marcarTodasLeidas: async () => pendiente("marcarTodasLeidas", 10),
      guardarPreferencias: async () => pendiente("guardarPreferencias", 10),
    },
    perfil: {
      obtenerPerfil: async () => pendiente("obtenerPerfil", 9),
      actualizarPerfil: async () => pendiente("actualizarPerfil", 9),
      subirFoto: async () => pendiente("subirFoto", 9),
      quitarFoto: async () => pendiente("quitarFoto", 9),
      guardarAvisosCorreo: async () => pendiente("guardarAvisosCorreo", 9),
      cambiarContrasena: async () => pendiente("cambiarContrasena", 9),
    },
    sesiones: {
      async crearSesion(cuentaId, dispositivo) {
        const id = randomUUID();
        const ahora = new Date();
        almacen().sesiones.set(id, { id, cuentaId, dispositivo, creada: ahora, ultimoUso: ahora, revocada: null });
        return id;
      },
      async sesionVigente(sesionId) {
        const s = almacen().sesiones.get(sesionId);
        if (!s || s.revocada) return false;
        s.ultimoUso = new Date();
        return true;
      },
      async revocar(sesionId) {
        const s = almacen().sesiones.get(sesionId);
        if (s && !s.revocada) s.revocada = new Date();
      },
      listarSesiones: async () => pendiente("listarSesiones", 9),
      cerrarSesion: async () => pendiente("cerrarSesion", 9),
      cerrarOtrasSesiones: async () => pendiente("cerrarOtrasSesiones", 9),
    },
    auditoria: {
      async registrar(e) {
        almacen().auditoria.push({ fecha: new Date(), ...e });
      },
      async listar(ctx) {
        if (ctx.tipo !== "admin") throw new SinPermiso();
        const filas = almacen().auditoria.slice().reverse().map((e) => ({ ...e, fecha: aFechaHora(e.fecha), accion: e.accion as never }));
        return { filas, total: filas.length };
      },
    },
    navegacion: {
      async contadoresCliente(ctx) {
        const x = d();
        const hoy = +almacen().hoy;
        const sem = hoy + 7 * DIA;
        const esPuma = ctx.clienteId === x.PUMA_ID;
        const sucursales = x.SUC_ADM.filter((s: Crudo) => s.cli === ctx.clienteId && enSuAlcance(ctx, s.id)).length;
        const visitas = esPuma
          ? x.VIS_ALL.filter((v: Crudo) => visible(ctx, v)).length
          : x.VIS_ADM.filter((v: Crudo) => v.cli === ctx.clienteId && v.estado === "completada" && enSuAlcance(ctx, v.suc)).length;
        const tickets = [...x.TICKETS, ...x.TK_OTROS].filter((t: Crudo) => visible(ctx, t) && vigente(t)).length;
        const trabajos = [...x.TRABAJOS, ...x.TP_OTROS].filter((t: Crudo) => visible(ctx, t) && +t.ini >= hoy && +t.ini < sem).length;
        const cots = [...x.COTIZ, ...x.AQ_COT].filter((c: Crudo) => visible(ctx, c) && c.estado === "pend").length;
        const porConf = [...x.DESP, ...x.AQ_DESP].filter((p: Crudo) => visible(ctx, p) && p.estado === "entr" && p.conforme === null).length;
        return { sucursales, visitas, ticketsAbiertos: tickets, trabajosSemana: trabajos, comercialPendiente: cots + porConf };
      },
      async contadoresAdmin(ctx) {
        if (ctx.tipo !== "admin") throw new SinPermiso();
        const x = d();
        const hoy = +almacen().hoy;
        const problema = (p: Crudo) => p.estado === "entr" && p.conforme === false && !p.prob?.res;
        return {
          ticketsVigentes: [...x.TICKETS, ...x.TK_OTROS].filter(vigente).length,
          trabajosPidenFecha: [...x.TRABAJOS, ...x.TP_OTROS].filter((t: Crudo) => +t.ini >= hoy && t.estado === "repr").length,
          problemasAbiertos: x.PB_ALL.filter((p: Crudo) => p.estado !== "resuelto").length,
          comercialPendiente:
            [...x.COTIZ, ...x.AQ_COT].filter((c: Crudo) => c.estado === "sol").length +
            [...x.DESP, ...x.AQ_DESP].filter((p: Crudo) => p.estado === "prep" || problema(p)).length,
          clientes: x.CLIENTES_ADM.length,
          sucursales: x.SUC_ADM.filter((s: Crudo) => s.estado !== "inactiva").length,
          malls: x.MALLS_ADM.filter((m: Crudo) => m.estado === "activo").length,
          cuentas: x.CUENTAS_P.length,
        };
      },
    },
    demo: {
      async reiniciar() {
        reiniciarAlmacen();
      },
    },
  };
}
