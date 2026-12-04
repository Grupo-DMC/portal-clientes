import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import type { Contexto, Permiso } from "../contratos/comun";
import type { Cliente, CuentaDemo, CuentaPortal, EstadoSucursal, Sucursal } from "../contratos/modulos";
import { pendiente, SinPermiso } from "../errores";
import type { FiltrosVisitas, ReposApp } from "../repos";
import { aFecha, aFechaHora } from "../reglas/fechas";
import { claveMall, evaluarClave, normalizar } from "../reglas/texto";
import { almacen, reiniciarAlmacen, type Crudo } from "./almacen";
import { reposAdminDemo } from "./admin";
import { reposAdminComercialDemo } from "./adminComercial";
import { reposAdminProblemasDemo } from "./adminProblemas";
import { reposAdminTicketsDemo } from "./adminTickets";
import { reposAdminTrabajosDemo } from "./adminTrabajos";
import { reposAdminVisitasDemo } from "./adminVisitas";
import { reposClienteDemo } from "./cliente";
import { reposNotificacionesDemo } from "./notificaciones";
import { detalleDto, visitaDto } from "./visitasComun";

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


// ── Sucursales y visitas del portal ─────────────────────────────────────────
// Puma (el cliente del prototipo) tiene sus propias sucursales, visitas y
// tickets en el portal (SUCURSALES, VIS_ALL, TICKETS); el resto de los clientes
// sale de los datos del admin (SUC_ADM, VIS_ADM, TK_OTROS). Ambos se entregan
// con los ids del admin (s…), que son los del alcance de las cuentas.

const ESTADO_ADM: Record<string, EstadoSucursal> = { activa: "operativa", observaciones: "observaciones", inactiva: "inactiva" };

function ticketsDeSucursales(cli: string): Map<string, { abiertos: number; alta: number }> {
  const m = new Map<string, { abiertos: number; alta: number }>();
  for (const t of [...d().TICKETS, ...d().TK_OTROS] as Crudo[]) {
    if (t.cli !== cli || !vigente(t) || !t.sa) continue;
    const x = m.get(t.sa) ?? { abiertos: 0, alta: 0 };
    x.abiertos++;
    if (t.pri === "alta" || t.pri === "critica") x.alta++;
    m.set(t.sa, x);
  }
  return m;
}

function sucursalesDelCliente(ctx: Contexto): Sucursal[] {
  const x = d();
  const cli = ctx.clienteId;
  if (!cli) return [];
  const tk = ticketsDeSucursales(cli);
  const fila = (s: Crudo, id: string, estado: EstadoSucursal, ultima: Date | null): Sucursal => ({
    id,
    clienteId: cli,
    nombre: s.nombre,
    marca: s.marca,
    codigo: s.codigo ?? "",
    mall: s.mall ?? null,
    direccion: direccionSucursal(id),
    comuna: s.comuna,
    region: x.REGION[s.comuna] ?? "—",
    estado,
    ultimaVisita: ultima ? aFecha(ultima) : null,
    ticketsAbiertos: tk.get(id)?.abiertos ?? 0,
    ticketsAlta: tk.get(id)?.alta ?? 0,
  });
  const lista =
    cli === x.PUMA_ID
      ? [
          ...(x.SUCURSALES as Crudo[]).map((s) => fila(s, x.$saDe.get(s.id), s.estado, s.ultima ?? null)),
          // Las que el admin agrega después (no tienen ficha en el portal del prototipo).
          ...(x.SUC_ADM as Crudo[]).filter((s) => s.cli === cli && s.ref == null).map((s) => fila(s, s.id, ESTADO_ADM[s.estado] ?? "operativa", s.ult ?? null)),
        ]
      : (x.SUC_ADM as Crudo[]).filter((s) => s.cli === cli).map((s) => fila(s, s.id, ESTADO_ADM[s.estado] ?? "operativa", s.ult ?? null));
  return lista.filter((s) => s.id && enSuAlcance(ctx, s.id));
}

function visitasDelCliente(ctx: Contexto): Crudo[] {
  const x = d();
  const cli = ctx.clienteId;
  if (!cli) return [];
  const crudas: Crudo[] = cli === x.PUMA_ID ? x.VIS_ALL : (x.VIS_ADM as Crudo[]).filter((v) => v.cli === cli).map((v) => ({ ...v, sa: v.suc }));
  return crudas.filter((v) => v.cli === cli && enSuAlcance(ctx, v.sa));
}

/** Filtros de la lista de visitas (prototipo: vsBase). Las fechas se comparan como texto AAAA-MM-DD. */
function filtrarVisitas(ctx: Contexto, crudas: Crudo[], f: FiltrosVisitas): Crudo[] {
  const suc = new Map(sucursalesDelCliente(ctx).map((s) => [s.id, s]));
  const q = normalizar((f.q ?? "").trim());
  return crudas.filter((v) => {
    const s = suc.get(v.sa);
    const fecha = aFecha(v.fecha);
    return (
      (f.anio == null || v.fecha.getFullYear() === f.anio) &&
      (!f.sucursal || v.sa === f.sucursal) &&
      (!f.estado || v.estado === f.estado) &&
      (!f.tecnico || v.tec?.id === f.tecnico || v.ay?.id === f.tecnico) &&
      (!f.region || s?.region === f.region) &&
      (!f.comuna || s?.comuna === f.comuna) &&
      (!f.mall || (!!s?.mall && claveMall(s.mall) === f.mall)) &&
      (!f.desde || fecha >= f.desde) &&
      (!f.hasta || fecha <= f.hasta) &&
      (!q || normalizar([v.folio, s?.nombre, s?.mall, s?.comuna, v.tec?.n, v.ay?.n, v.motivo].filter(Boolean).join(" ")).includes(q))
    );
  });
}

/** Dirección de la sucursal: la del mall (las sucursales a la calle no la tienen en el demo). */
function direccionSucursal(sa: string): string {
  const x = d();
  const s = x.SUC_ADM.find((y: Crudo) => y.id === sa);
  return (s?.mid && x.MALLS_ADM.find((m: Crudo) => m.id === s.mid)?.dir) || "";
}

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

export function reposDemo(): ReposApp {
  const adm = reposAdminDemo();
  // La operación del panel: un archivo por módulo.
  const visitasAdm = reposAdminVisitasDemo();
  const problemasAdm = reposAdminProblemasDemo();
  const ticketsAdm = reposAdminTicketsDemo();
  const trabajosAdm = reposAdminTrabajosDemo();
  const comercialAdm = reposAdminComercialDemo();
  const cli = reposClienteDemo({
    rolYAlcance(cuentaId) {
      if (cuentaId === ID_ADMIN) return { rol: d().USUARIO_ADM.rol, alcance: "Vista cliente (solo lectura)" };
      const u = d().CUENTAS_P.find((x: Crudo) => x.id === cuentaId);
      return u ? { rol: cuentaDemoDe(u).rolTexto, alcance: alcanceTexto(u) } : null;
    },
  });
  return {
    clientes: {
      async obtenerCliente(ctx) {
        const c = d().CLIENTES_ADM.find((x: Crudo) => x.id === ctx.clienteId);
        return c ? clienteDto(c) : null;
      },
      async obtenerGarantia(ctx) {
        // Solo Puma tiene la garantía del prototipo (null: «Sin plan de garantía registrado»).
        const g = ctx.clienteId === d().PUMA_ID ? d().GARANTIA : null;
        if (!g) return null;
        return { nombre: g.nombre, inicio: String(g.inicio).slice(0, 10), fin: String(g.fin).slice(0, 10), cobertura: g.cobertura, sucursales: g.sucursales };
      },
      ...adm.clientes,
    },
    sucursales: {
      async listarSucursales(ctx) {
        return sucursalesDelCliente(ctx);
      },
      async detalleSucursal(ctx, id) {
        return sucursalesDelCliente(ctx).find((s) => s.id === id) ?? null;
      },
      ...adm.sucursales,
    },
    malls: adm.malls,
    panel: {
      ...adm.panel,
      ...trabajosAdm.panel,
      ...comercialAdm.panel,
      async listarCuentasCliente(ctx, clienteId) {
        return (await adm.panel.listarCuentas(ctx)).filter((u) => u.clienteId === clienteId);
      },
    },
    visitas: {
      ...visitasAdm.visitas,
      async listarVisitas(ctx, filtros = {}) {
        return filtrarVisitas(ctx, visitasDelCliente(ctx), filtros)
          .sort((a, b) => +a.fecha - +b.fecha || (a.ini ?? 0) - (b.ini ?? 0))
          .map((v) => visitaDto(ctx, v));
      },
      async detalleVisita(ctx, folio) {
        const v = visitasDelCliente(ctx).find((x) => x.folio === folio);
        return v ? detalleDto(ctx, v) : null;
      },
      async listarEvidencia(ctx, folio) {
        const v = visitasDelCliente(ctx).find((x) => x.folio === folio);
        return v ? detalleDto(ctx, v).evidencia : [];
      },
    },
    problemas: problemasAdm.problemas,
    tickets: { ...cli.tickets, ...ticketsAdm.tickets },
    trabajos: { ...cli.trabajos, ...trabajosAdm.trabajos },
    cotizaciones: { ...cli.cotizaciones, ...comercialAdm.cotizaciones },
    despachos: { ...cli.despachos, ...comercialAdm.despachos },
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
        // Un cliente inactivo deja a sus cuentas sin acceso mientras siga así.
        const inactivo = d().CLIENTES_ADM.find((c: Crudo) => c.id === u.cli)?.estado === "inactivo";
        return { cuenta: cuentaDemoDe(u), clienteId: u.cli, rolId: u.rol, alcance: u.alcance, permisos: permisosDe(u.cli, u.rol), estado: inactivo ? "suspendida" : u.estado };
      },
      sucursalesDeAlcance: async (clienteId, alcance) => sucursalesDe(clienteId, alcance),
      ...cli.cuentas,
      listarSolicitudesClave: async () => pendiente("listarSolicitudesClave", 20),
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
    notificaciones: reposNotificacionesDemo(),
    perfil: cli.perfil,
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
      ...cli.sesiones,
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
          clientes: x.CLIENTES_ADM.filter((c: Crudo) => c.estado === "activo").length,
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
