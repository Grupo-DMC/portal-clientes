import "server-only";
import sql from "mssql";
import { AMBITO_ADMIN, ambitoCliente, consultar, enTransaccion, type Ambito, type Tx } from "@/lib/data/contexto";
import type { Parametro } from "@/lib/data/sql";
import { log } from "@/lib/log";
import type { Contexto, Resultado } from "../contratos/comun";
import type { EstadoTicket, PrioridadTicket, Ticket } from "../contratos/modulos";
import type { DatosTicket, DatosTicketAdm, Repos } from "../repos";
import { credencialesOcultas, telDigitos, telFormato } from "../reglas/texto";
import { bien, FH, fallo, filtroAlcance, idNum, num, sid, soloAdmin } from "./comun";
import { reposNotificacionesSql } from "./notificaciones";

// Tickets sobre el esquema tickets.* (de sys_tickets): portal y administración.
//
// tickets.* NO tiene Row-Level Security ni cliente_id: el cliente sale de
// clientes.sucursal. Por eso las lecturas pasan por portal.v_ticket*
// (migración 014) filtrando cliente_id y alcance, y cada escritura vuelve a
// buscar el ticket (o la sucursal) por cliente dentro de su transacción.
//
// Antes de la migración 014 las lecturas responden vacío y las escrituras un
// fallo que dice qué falta.

// ── Base: migraciones y errores (también los usa la agenda) ─────────────────
/** Errores de SQL Server por un objeto, columna o permiso que todavía no existe. */
const SIN_OBJETO = new Set([207, 208, 229, 230, 262, 297, 2812]);
export const faltaObjeto = (e: unknown) => SIN_OBJETO.has((e as { number?: number })?.number ?? 0);
export const faltaMigracion = (n: number) => `Todavía no se puede guardar: falta aplicar la migración ${String(n).padStart(3, "0")} en la base de datos.`;

export async function hayMigracion(ambito: Ambito, version: number): Promise<boolean> {
  const [f] = await consultar<{ n: number }>(ambito, `SELECT COUNT(*) AS n FROM portal.schema_version WHERE version = @version`, [["version", sql.Int, version]]);
  return num(f?.n ?? 0) > 0;
}

/** Corta una transacción con un mensaje para la persona (se deshace todo). */
export class Rechazo extends Error {
  constructor(mensaje: string, readonly campos?: Record<string, string>) {
    super(mensaje);
    this.name = "Rechazo";
  }
}

/** Escritura en una transacción que exige la migración `version`; los rechazos vuelven como Resultado. */
export async function escribir<T>(ambito: Ambito, version: number, fn: (tx: Tx) => Promise<T>): Promise<Resultado<T>> {
  try {
    if (!(await hayMigracion(ambito, version))) return fallo(faltaMigracion(version));
    return bien(await enTransaccion(ambito, fn));
  } catch (e) {
    if (e instanceof Rechazo) return fallo(e.message, e.campos);
    if (faltaObjeto(e)) {
      log.warn("sql.escritura.sinObjeto", { migracion: version, err: e });
      return fallo(faltaMigracion(version));
    }
    throw e;
  }
}

/** Id numérico de la cuenta del equipo DMC («e45») o del cliente («c123»). */
export const idEquipo = (ctx: Contexto): number | null => idNum(/^e(\d+)$/.exec(ctx.cuentaId)?.[1]);
export const idCuenta = (ctx: Contexto): number | null => idNum(/^c(\d+)$/.exec(ctx.cuentaId)?.[1]);

/** Escapa texto para el html de los avisos (<b> es el único marcado). */
export const escHtml = (s: string) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export interface Aviso {
  cliente: number;
  sucursal: number | null;
  destino: "CLIENTE" | "ADMIN";
  evento: string;
  actor: string;
  sistema?: boolean;
  html: string;
  sub?: string;
  detalle?: string;
  etiqueta: string;
  enlace: string;
  ref?: string;
}

/** Aviso de la campana, dentro de la transacción de la acción. */
export async function avisar(tx: Tx, a: Aviso): Promise<void> {
  await tx.ejecutar(
    `INSERT INTO portal.notificacion (cliente_id, sucursal_id, ref, destino, evento, actor_nombre, actor_clase, html, sub, detalle, etiqueta, enlace)
     SELECT @cliente, @sucursal, @ref, @destino, @evento, @actor, @clase, @html, @sub, @detalle, @etiqueta, @enlace
      WHERE @ref IS NULL OR NOT EXISTS (SELECT 1 FROM portal.notificacion n WHERE n.cliente_id = @cliente AND n.destino = @destino AND n.evento = @evento AND n.ref = @ref)`,
    [
      ["cliente", sql.BigInt, a.cliente], ["sucursal", sql.BigInt, a.sucursal], ["ref", sql.VarChar(60), a.ref ?? null], ["destino", sql.VarChar(7), a.destino],
      ["evento", sql.VarChar(30), a.evento], ["actor", sql.NVarChar(120), a.actor.slice(0, 120)], ["clase", sql.VarChar(3), a.sistema ? "sis" : ""],
      ["html", sql.NVarChar(1000), a.html.slice(0, 1000)], ["sub", sql.NVarChar(300), (a.sub ?? "").slice(0, 300)], ["detalle", sql.NVarChar(1000), (a.detalle ?? "").slice(0, 1000)],
      ["etiqueta", sql.NVarChar(60), a.etiqueta], ["enlace", sql.VarChar(200), a.enlace.slice(0, 200)],
    ]
  );
}

/** «Mis cambios» del equipo; si falla, la acción que ya se hizo no se cae. */
export async function anotarCambio(ctx: Contexto, html: string, enlace: string): Promise<void> {
  try {
    await reposNotificacionesSql().registrarCambio(ctx, html, enlace);
  } catch (err) {
    log.warn("sql.misCambios", { usuarioId: ctx.cuentaId, err });
  }
}

// ── Catálogos: claves del portal ↔ códigos de la base ───────────────────────
const TIPO_BD: Record<string, string> = { con: "CONECTIVIDAD", fal: "FALSA_ALARMA", eti: "NO_DETECTA", dan: "DANO_FISICO", ene: "ENERGIA", sin: "SINCRONIZACION", otr: "OTROS" };
const TIPO_UI = new Map(Object.entries(TIPO_BD).map(([k, v]) => [v, k]));
const PRIORIDAD_BD: Record<PrioridadTicket, string> = { baja: "BAJA", media: "MEDIA", alta: "ALTA", critica: "CRITICA" };
const PRIORIDAD_UI = new Map(Object.entries(PRIORIDAD_BD).map(([k, v]) => [v, k as PrioridadTicket]));
const PRIORIDAD_TXT: Record<string, string> = { BAJA: "Baja", MEDIA: "Media", ALTA: "Alta", CRITICA: "Crítica" };
/** EN_ESPERA_CLIENTE no existe en el portal: sigue abierto y con técnico. */
const ESTADO_UI: Record<string, EstadoTicket> = { NUEVO: "ingresado", ASIGNADO: "asignado", EN_ESPERA_CLIENTE: "asignado", EN_TERRENO: "visita", RESUELTO: "resuelto", CERRADO: "cerrado" };
const VIGENTES = "('NUEVO', 'ASIGNADO', 'EN_ESPERA_CLIENTE', 'EN_TERRENO')";
const RE_FOLIO = /^TKT-\d{4}-\d{4}$/;
const NO_ESTA = "No encontramos ese ticket.";
const OTRO_ESTADO = "El ticket cambió de estado: revisa antes de continuar.";
const ELEGIR_TECNICO = "Elige un técnico.";

// ── Lecturas ────────────────────────────────────────────────────────────────
interface FilaTicket {
  id: string; folio: string; cliente_id: string; sucursal_id: string; equipo_id: string | null; equipo_serie: string | null; equipo_modelo: string | null; equipo_ubicacion: string | null;
  tipos: string | null; prioridad_codigo: string; estado_codigo: string; descripcion: string; contacto_nombre: string | null; contacto_telefono: string | null;
  tecnico_id: string | null; tecnico: string | null; creado_por: string | null; creado_por_nombre: string; creado: string; resuelto: string | null; solucion: string | null; adjuntos: number;
}
interface FilaMovimiento { ticket_id: string; clase: string; tipo: string; texto: string; autor: string; autor_origen: string; autor_usuario_id: string | null; fecha: string }

const telefonoUi = (t: string | null) => {
  let n = telDigitos(t ?? "");
  if (n.length === 11 && n.startsWith("56")) n = n.slice(2);
  return n.length === 9 ? telFormato(n) : (t ?? "");
};

/** Línea de tiempo: el mensaje que DMC dejó al asignar va dentro de ese mismo movimiento. */
function movimientosUi(filas: FilaMovimiento[]): Ticket["movimientos"] {
  const L: (Ticket["movimientos"][number] & { une?: string | null })[] = [];
  for (const m of filas) {
    const texto = credencialesOcultas(m.texto);
    if (m.clase !== "comentario") {
      L.push({ fecha: m.fecha, texto, une: m.tipo === "asig" || m.tipo === "crea" ? m.autor_usuario_id : null });
      continue;
    }
    if (m.autor_origen !== "SOPORTE_DMC") {
      L.push({ fecha: m.fecha, texto: `Comentario de ${m.autor}: «${texto}»` });
      continue;
    }
    const previo = L[L.length - 1];
    if (previo?.une && previo.une === m.autor_usuario_id && !previo.mensajeDmc && Math.abs(Date.parse(m.fecha) - Date.parse(previo.fecha)) <= 5000) previo.mensajeDmc = texto;
    else L.push({ fecha: m.fecha, texto: "Mensaje de Coordinación DMC", mensajeDmc: texto });
  }
  return L.map(({ fecha, texto, mensajeDmc }) => ({ fecha, texto, ...(mensajeDmc ? { mensajeDmc } : {}) }));
}

function ticketUi(f: FilaTicket, movimientos: FilaMovimiento[]): Ticket {
  const equipoQuien = f.creado_por && f.creado_por_nombre !== "Grupo DMC" ? `Grupo DMC (${f.creado_por_nombre})` : f.creado_por_nombre;
  return {
    id: f.folio,
    clienteId: sid(f.cliente_id),
    sucursalId: sid(f.sucursal_id),
    equipo: f.equipo_id ? { modelo: f.equipo_modelo ?? "", ubicacion: f.equipo_ubicacion ?? "", serie: f.equipo_serie ?? "" } : null,
    tipos: (f.tipos ?? "").split(",").filter(Boolean).map((c) => TIPO_UI.get(c.trim()) ?? c.trim()),
    prioridad: PRIORIDAD_UI.get(f.prioridad_codigo) ?? (f.prioridad_codigo.toLowerCase() as PrioridadTicket),
    estado: ESTADO_UI[f.estado_codigo] ?? (f.estado_codigo.toLowerCase() as EstadoTicket),
    creado: f.creado,
    resuelto: f.resuelto,
    tecnico: f.tecnico_id ? { id: sid(f.tecnico_id), nombre: f.tecnico ?? "" } : null,
    contacto: { nombre: f.contacto_nombre ?? "", telefono: telefonoUi(f.contacto_telefono) },
    descripcion: credencialesOcultas(f.descripcion),
    solucion: f.solucion ? credencialesOcultas(f.solucion) : null,
    porNombre: equipoQuien,
    adjuntos: num(f.adjuntos),
    movimientos: movimientosUi(movimientos),
  };
}

const esPanel = (ctx: Contexto) => ctx.tipo === "admin" && !ctx.vistaCliente;

/** Ámbito y filtro de lectura: el panel ve todo; el resto, su cliente y su alcance. null = no hay cliente. */
function lectura(ctx: Contexto, alias: string): { ambito: Ambito; donde: string; params: Parametro[] } | null {
  if (esPanel(ctx)) return { ambito: AMBITO_ADMIN, donde: "", params: [] };
  const cli = idNum(ctx.clienteId);
  if (!cli) return null;
  const params: Parametro[] = [["cliente", sql.BigInt, cli]];
  const donde = ` AND ${alias}.cliente_id = @cliente${filtroAlcance(ctx, `${alias}.sucursal_id`, params)}`;
  return { ambito: ambitoCliente(cli), donde, params };
}

async function leerTickets(ctx: Contexto): Promise<Ticket[]> {
  const t = lectura(ctx, "t");
  const m = lectura(ctx, "m");
  if (!t || !m) return [];
  try {
    if (!(await hayMigracion(t.ambito, 14))) return [];
    const [filas, movs] = await Promise.all([
      consultar<FilaTicket>(
        t.ambito,
        `SELECT t.id, t.folio, t.cliente_id, t.sucursal_id, t.equipo_id, t.equipo_serie, t.equipo_modelo, t.equipo_ubicacion,
                t.tipos, t.prioridad_codigo, t.estado_codigo, t.descripcion, t.contacto_nombre, t.contacto_telefono,
                t.tecnico_id, t.tecnico, t.creado_por, t.creado_por_nombre, ${FH("t.creado_en")} AS creado, ${FH("t.resuelto_en")} AS resuelto,
                t.solucion, t.adjuntos
           FROM portal.v_ticket t
          WHERE 1 = 1${t.donde}
          ORDER BY t.creado_en DESC, t.id DESC`,
        t.params
      ),
      consultar<FilaMovimiento>(
        m.ambito,
        `SELECT m.ticket_id, m.clase, m.tipo, m.texto, m.autor, m.autor_origen, m.autor_usuario_id, ${FH("m.creado_en")} AS fecha
           FROM portal.v_ticket_movimiento m
          WHERE 1 = 1${m.donde}
          ORDER BY m.ticket_id, m.creado_en, m.clase DESC, m.origen_id`,
        m.params
      ),
    ]);
    const porTicket = new Map<string, FilaMovimiento[]>();
    for (const x of movs) (porTicket.get(sid(x.ticket_id)) ?? porTicket.set(sid(x.ticket_id), []).get(sid(x.ticket_id))!).push(x);
    return filas.map((f) => ticketUi(f, porTicket.get(sid(f.id)) ?? []));
  } catch (e) {
    if (!faltaObjeto(e)) throw e;
    log.warn("sql.tickets.sinObjeto", { usuarioId: ctx.cuentaId, err: e });
    return [];
  }
}

/** Tickets vigentes (sin resolver) para el menú: del panel, todos; del portal, los de su alcance. 0 si no se puede saber. */
export async function contarTicketsVigentesSql(ctx: Contexto): Promise<number> {
  const t = lectura(ctx, "t");
  if (!t) return 0;
  try {
    if (!(await hayMigracion(t.ambito, 14))) return 0;
    const [f] = await consultar<{ n: number }>(t.ambito, `SELECT COUNT(*) AS n FROM portal.v_ticket t WHERE t.estado_codigo IN ${VIGENTES}${t.donde}`, t.params);
    return num(f?.n ?? 0);
  } catch (e) {
    log.warn("sql.tickets.contar", { usuarioId: ctx.cuentaId, err: e });
    return 0;
  }
}

/** Contacto sugerido por tienda: su jefe de tienda con cuenta activa. */
async function contactos(ctx: Contexto, clienteId?: string): Promise<Record<string, { nombre: string; telefono: string }>> {
  // Solo el panel elige el cliente; el resto usa el de su sesión.
  const cli = idNum(esPanel(ctx) ? clienteId : ctx.clienteId);
  if (!cli) return {};
  const params: Parametro[] = [["cliente", sql.BigInt, cli]];
  const alcance = esPanel(ctx) ? "" : filtroAlcance(ctx, "cs.sucursal_id", params);
  const filas = await consultar<{ sucursal_id: string; nombre: string | null; telefono: string | null }>(
    esPanel(ctx) ? AMBITO_ADMIN : ambitoCliente(cli),
    `SELECT cs.sucursal_id, u.nombre, pc.telefono
       FROM portal.cuenta pc
       JOIN portal.rol r ON r.id = pc.rol_id AND r.cliente_id = pc.cliente_id
       JOIN seguridad.usuario_cliente u ON u.id = pc.cuenta_id AND u.cliente_id = pc.cliente_id
       JOIN portal.cuenta_sucursal cs ON cs.cuenta_id = pc.cuenta_id AND cs.cliente_id = pc.cliente_id
      WHERE pc.cliente_id = @cliente AND r.codigo = 'r-tienda' AND pc.alcance_tipo = 'sucursales' AND u.activo = 1${alcance}
      ORDER BY cs.sucursal_id, u.id`,
    params
  );
  const r: Record<string, { nombre: string; telefono: string }> = {};
  for (const f of filas) {
    const tel = telefonoUi(f.telefono);
    r[sid(f.sucursal_id)] ??= { nombre: f.nombre ?? "", telefono: tel };
  }
  return r;
}

// ── Escrituras ──────────────────────────────────────────────────────────────
/** Quién firma: el equipo DMC (usuario) o la cuenta del cliente; exactamente uno. */
interface Quien { usuario: number | null; cuenta: number | null; nombre: string }
const quienes = (q: Quien): Parametro[] => [["usuario", sql.BigInt, q.usuario], ["cuenta", sql.BigInt, q.cuenta]];

async function evento(tx: Tx, ticket: number, q: Quien, tipo: "crea" | "asig" | "nota" | "visita" | "est" | "res" | "cierre", titulo: string) {
  await tx.ejecutar(
    `INSERT INTO tickets.ticket_evento (ticket_id, tipo, titulo, autor, usuario_id, usuario_cliente_id)
     VALUES (@ticket, @tipo, @titulo, @autor, @usuario, @cuenta)`,
    [["ticket", sql.BigInt, ticket], ["tipo", sql.VarChar(8), tipo], ["titulo", sql.NVarChar(200), titulo.slice(0, 200)], ["autor", sql.NVarChar(160), q.nombre.slice(0, 160)], ...quienes(q)]
  );
}

/** Comentario visible para el cliente (interno = 0). */
async function comentario(tx: Tx, ticket: number, q: Quien, texto: string) {
  await tx.ejecutar(
    `INSERT INTO tickets.ticket_comentario (ticket_id, origen, autor_usuario_id, autor_cliente_id, autor_nombre, texto, interno)
     VALUES (@ticket, @origen, @usuario, @cuenta, @autor, @texto, 0)`,
    [["ticket", sql.BigInt, ticket], ["origen", sql.VarChar(12), q.usuario ? "SOPORTE_DMC" : "CLIENTE"], ["autor", sql.NVarChar(160), q.nombre.slice(0, 160)], ["texto", sql.NVarChar(2000), texto.slice(0, 2000)], ...quienes(q)]
  );
}

interface Bloqueado { id: number; folio: string; estado: string; prioridad: string; tecnico: number | null; sucursal: number; cliente: number; tienda: string; contacto: string }

/** El ticket, bloqueado para esta transacción. Del portal, solo si es de su cliente y su alcance. */
async function bloquear(tx: Tx, ctx: Contexto, folio: string, cliente: number | null): Promise<Bloqueado> {
  const params: Parametro[] = [["folio", sql.VarChar(16), folio]];
  let donde = "";
  if (cliente !== null) {
    params.push(["cliente", sql.BigInt, cliente]);
    donde = ` AND s.cliente_id = @cliente${filtroAlcance(ctx, "t.sucursal_id", params)}`;
  }
  const [f] = await tx.consultar<{ id: string; estado: string; prioridad: string; tecnico: string | null; sucursal: string; cliente: string; tienda: string; contacto: string | null }>(
    `SELECT t.id, t.estado_codigo AS estado, t.prioridad_codigo AS prioridad, t.tecnico_id AS tecnico, t.sucursal_id AS sucursal,
            s.cliente_id AS cliente, s.nombre AS tienda, t.contacto_nombre AS contacto
       FROM tickets.ticket t WITH (UPDLOCK, ROWLOCK)
       JOIN clientes.sucursal s ON s.id = t.sucursal_id
      WHERE t.folio = @folio AND t.activo = 1${donde}`,
    params
  );
  if (!f) throw new Rechazo(NO_ESTA);
  return { id: num(f.id), folio, estado: f.estado, prioridad: f.prioridad, tecnico: f.tecnico === null ? null : num(f.tecnico), sucursal: num(f.sucursal), cliente: num(f.cliente), tienda: f.tienda, contacto: f.contacto ?? "" };
}

const enlaceAdm = (folio: string) => `/panel/tickets?id=${encodeURIComponent(folio)}`;
const avisoCliente = (t: { cliente: number; sucursal: number; tienda: string; folio: string }, html: string, evt: "ticket" | "respuesta" = "ticket", detalle = ""): Aviso => ({
  cliente: t.cliente, sucursal: t.sucursal, destino: "CLIENTE", evento: evt, actor: "Grupo DMC", sistema: true, html, sub: t.tienda, detalle, etiqueta: "Tickets", enlace: `/portal/tickets?id=${encodeURIComponent(t.folio)}`,
});

/** Acción del panel sobre un ticket existente (bloqueado, en una transacción). */
async function accionPanel(ctx: Contexto, folio: string, fn: (tx: Tx, t: Bloqueado, q: Quien) => Promise<void>): Promise<Resultado> {
  soloAdmin(ctx);
  const usuario = idEquipo(ctx);
  if (!usuario) return fallo("No reconocemos tu cuenta del equipo DMC.");
  if (!RE_FOLIO.test(folio)) return fallo(NO_ESTA);
  const r = await escribir(AMBITO_ADMIN, 14, async (tx) => fn(tx, await bloquear(tx, ctx, folio, null), { usuario, cuenta: null, nombre: ctx.nombre }));
  return r.ok ? bien(null) : r;
}

/** Acción de la cuenta del cliente sobre uno de sus tickets. */
async function accionPortal(ctx: Contexto, folio: string, fn: (tx: Tx, t: Bloqueado, q: Quien) => Promise<void>): Promise<Resultado> {
  const cli = idNum(ctx.clienteId);
  const cuenta = idCuenta(ctx);
  if (!cli || !cuenta || ctx.soloLectura || !RE_FOLIO.test(folio)) return fallo(NO_ESTA);
  const r = await escribir(ambitoCliente(cli), 14, async (tx) => fn(tx, await bloquear(tx, ctx, folio, cli), { usuario: null, cuenta, nombre: ctx.nombre }));
  return r.ok ? bien(null) : r;
}

async function tecnicoActivo(tx: Tx, id: string): Promise<{ id: number; nombre: string }> {
  const n = idNum(id);
  const [f] = n ? await tx.consultar<{ nombre: string }>(`SELECT nombre_completo AS nombre FROM tecnico.tecnico WHERE id = @tecnico AND activo = 1`, [["tecnico", sql.BigInt, n]]) : [];
  if (!n || !f) throw new Rechazo(ELEGIR_TECNICO, { tecnico: ELEGIR_TECNICO });
  return { id: n, nombre: f.nombre };
}

const mensajeAsignacion = (tecnico: string, contacto: string, cambio: boolean) => `${cambio ? "Cambiamos el técnico: ahora va" : "Asignamos a"} ${tecnico}. Coordinamos la visita con ${contacto || "la tienda"}.`;

interface Nuevo { folio: string; id: number; tienda: string }

/** Folio, ticket y sus fallas (la primera es la principal). El INSERT…SELECT exige que la sucursal sea del cliente. */
async function insertarTicket(tx: Tx, ctx: Contexto, x: DatosTicket, o: { cliente: number; sucursal: number; q: Quien; tecnico: number | null }): Promise<Nuevo> {
  const tipos = [...new Set(x.tipos.map((k) => TIPO_BD[k]).filter(Boolean))];
  const descripcion = credencialesOcultas(x.descripcion).slice(0, 2000);
  const params: Parametro[] = [
    ["cliente", sql.BigInt, o.cliente], ["sucursal", sql.BigInt, o.sucursal], ["tipo", sql.VarChar(30), tipos[0]],
    ["prioridad", sql.VarChar(10), PRIORIDAD_BD[x.prioridad] ?? "MEDIA"], ["estado", sql.VarChar(20), o.tecnico ? "ASIGNADO" : "NUEVO"],
    ["descripcion", sql.NVarChar(2000), descripcion], ["contacto", sql.NVarChar(80), x.contacto.slice(0, 80)], ["telefono", sql.VarChar(30), telDigitos(x.telefono)],
    ["tecnico", sql.BigInt, o.tecnico], ...quienes(o.q),
  ];
  const alcance = o.q.cuenta ? filtroAlcance(ctx, "s.id", params) : "";
  const [f] = await tx.consultar<{ id: string | null; folio: string; tienda: string | null }>(
    `DECLARE @folio varchar(16), @n int;
     EXEC tickets.sp_siguiente_folio_ticket @folio = @folio OUTPUT;
     INSERT INTO tickets.ticket (folio, sucursal_id, tipo_falla_codigo, prioridad_codigo, estado_codigo, descripcion,
            contacto_nombre, contacto_telefono, tecnico_id, creado_por, creado_por_cliente)
     SELECT @folio, s.id, @tipo, @prioridad, @estado, @descripcion, @contacto, @telefono, @tecnico, @usuario, @cuenta
       FROM clientes.sucursal s
       JOIN clientes.cliente c ON c.id = s.cliente_id
      WHERE s.id = @sucursal AND s.cliente_id = @cliente AND s.activo = 1 AND c.activo = 1${alcance};
     SET @n = @@ROWCOUNT;
     SELECT CASE WHEN @n = 1 THEN CAST(SCOPE_IDENTITY() AS bigint) END AS id, @folio AS folio,
            (SELECT s.nombre FROM clientes.sucursal s WHERE s.id = @sucursal AND s.cliente_id = @cliente) AS tienda;`,
    params
  );
  if (!f || f.id === null) throw new Rechazo("Elige una tienda de tu alcance.", { sucursal: "Elige la tienda." });
  const id = num(f.id);
  for (const [i, tipo] of tipos.entries()) {
    await tx.ejecutar(`INSERT INTO tickets.ticket_tipo (ticket_id, tipo_falla_codigo, orden) VALUES (@ticket, @tipo, @orden)`, [["ticket", sql.BigInt, id], ["tipo", sql.VarChar(30), tipo], ["orden", sql.TinyInt, i + 1]]);
  }
  return { id, folio: f.folio, tienda: f.tienda ?? "" };
}

const tiposValidos = (x: DatosTicket) => x.tipos.some((k) => TIPO_BD[k]);

async function crearDesdePortal(ctx: Contexto, x: DatosTicket): Promise<Resultado<{ id: string }>> {
  const cli = idNum(ctx.clienteId);
  const cuenta = idCuenta(ctx);
  const sucursal = idNum(x.sucursal);
  if (!cli || !cuenta || ctx.soloLectura) return fallo("No puedes crear tickets con esta sesión.");
  if (!sucursal || (ctx.sucursales && !ctx.sucursales.has(x.sucursal))) return fallo("Elige una tienda de tu alcance.", { sucursal: "Elige la tienda." });
  if (!tiposValidos(x)) return fallo("Marca al menos un tipo de falla.", { tipos: "Marca al menos un tipo de falla." });
  if (x.descripcion.trim().length < 10) return fallo("Cuéntanos un poco más (mínimo 10 caracteres).", { descripcion: "Cuéntanos un poco más (mínimo 10 caracteres)." });
  const q: Quien = { usuario: null, cuenta, nombre: ctx.nombre };
  return escribir(ambitoCliente(cli), 14, async (tx) => {
    const t = await insertarTicket(tx, ctx, x, { cliente: cli, sucursal, q, tecnico: null });
    await evento(tx, t.id, q, "crea", `Solicitud ingresada por ${ctx.nombre} desde el portal`);
    await avisar(tx, { cliente: cli, sucursal, destino: "ADMIN", evento: "ticket", actor: ctx.nombre, html: `reportó el ticket <b>${escHtml(t.folio)}</b>`, sub: t.tienda, etiqueta: "Tickets", enlace: enlaceAdm(t.folio) });
    return { id: t.folio };
  });
}

async function crearDesdePanel(ctx: Contexto, x: DatosTicketAdm): Promise<Resultado<{ id: string }>> {
  soloAdmin(ctx);
  const usuario = idEquipo(ctx);
  const cli = idNum(x.clienteId);
  const sucursal = idNum(x.sucursal);
  if (!usuario) return fallo("No reconocemos tu cuenta del equipo DMC.");
  if (!cli) return fallo("Elige el cliente.", { cliente: "Elige el cliente." });
  if (!sucursal) return fallo("Elige la tienda.", { sucursal: "Elige la tienda." });
  if (!tiposValidos(x)) return fallo("Marca al menos un tipo de falla.", { tipos: "Marca al menos un tipo de falla." });
  const q: Quien = { usuario, cuenta: null, nombre: ctx.nombre };
  const r = await escribir(AMBITO_ADMIN, 14, async (tx) => {
    const tec = x.tecnico ? await tecnicoActivo(tx, x.tecnico) : null;
    const t = await insertarTicket(tx, ctx, x, { cliente: cli, sucursal, q, tecnico: tec?.id ?? null });
    await evento(tx, t.id, q, "crea", `Ingresado por Grupo DMC (${ctx.nombre}) a pedido de ${x.contacto}`);
    if (tec) {
      await evento(tx, t.id, q, "asig", `Asignado a ${tec.nombre}`);
      await comentario(tx, t.id, q, mensajeAsignacion(tec.nombre, x.contacto, false));
    }
    await avisar(tx, avisoCliente({ cliente: cli, sucursal, tienda: t.tienda, folio: t.folio }, `ingresó el ticket <b>${escHtml(t.folio)}</b> a nombre de tu empresa`));
    const [c] = await tx.consultar<{ nombre: string }>(`SELECT COALESCE(NULLIF(nombre_fantasia, N''), razon_social) AS nombre FROM clientes.cliente WHERE id = @cliente`, [["cliente", sql.BigInt, cli]]);
    return { id: t.folio, cliente: c?.nombre ?? "el cliente" };
  });
  if (!r.ok) return r;
  await anotarCambio(ctx, `creaste el ticket <b>${escHtml(r.datos.id)}</b> para ${escHtml(r.datos.cliente)}`, enlaceAdm(r.datos.id));
  return bien({ id: r.datos.id });
}

export function reposTicketsSql(): { tickets: Repos["tickets"] } {
  return {
    tickets: {
      listarTickets: leerTickets,
      contactosSugeridos: contactos,
      crearTicket: crearDesdePortal,
      confirmarSolucion: (ctx, id) =>
        accionPortal(ctx, id, async (tx, t, q) => {
          if (t.estado !== "RESUELTO") throw new Rechazo(OTRO_ESTADO);
          await tx.ejecutar(`UPDATE tickets.ticket SET estado_codigo = 'CERRADO' WHERE id = @id`, [["id", sql.BigInt, t.id]]);
          await evento(tx, t.id, q, "cierre", `Cerrado. ${ctx.nombre} confirmó la solución`);
          await avisar(tx, { cliente: t.cliente, sucursal: t.sucursal, destino: "ADMIN", evento: "ticket", actor: ctx.nombre, html: `confirmó la solución de <b>${escHtml(id)}</b>`, sub: t.tienda, etiqueta: "Tickets", enlace: enlaceAdm(id) });
        }),
      async sigueFallando(ctx, id, detalle) {
        const texto = credencialesOcultas(String(detalle ?? "").trim()).slice(0, 2000);
        if (texto.length < 3) return fallo("Cuéntanos qué sigue fallando.", { detalle: "Cuéntanos qué sigue fallando." });
        return accionPortal(ctx, id, async (tx, t, q) => {
          if (t.estado !== "RESUELTO") throw new Rechazo(OTRO_ESTADO);
          await tx.ejecutar(`UPDATE tickets.ticket SET estado_codigo = CASE WHEN tecnico_id IS NULL THEN 'NUEVO' ELSE 'ASIGNADO' END, solucion = NULL WHERE id = @id`, [["id", sql.BigInt, t.id]]);
          await evento(tx, t.id, q, "est", `Reabierto por ${ctx.nombre}`);
          await comentario(tx, t.id, q, texto);
          await avisar(tx, { cliente: t.cliente, sucursal: t.sucursal, destino: "ADMIN", evento: "ticket", actor: ctx.nombre, html: `reabrió <b>${escHtml(id)}</b>: sigue fallando`, sub: t.tienda, detalle: texto, etiqueta: "Tickets", enlace: enlaceAdm(id) });
        });
      },
      crearTicketParaCliente: crearDesdePanel,
      cambiarPrioridad: (ctx, id, prioridad) =>
        accionPanel(ctx, id, async (tx, t, q) => {
          const nueva = PRIORIDAD_BD[prioridad];
          if (!nueva) throw new Rechazo("Elige una prioridad.");
          if (t.prioridad === nueva) return;
          await tx.ejecutar(`UPDATE tickets.ticket SET prioridad_codigo = @prioridad WHERE id = @id`, [["id", sql.BigInt, t.id], ["prioridad", sql.VarChar(10), nueva]]);
          // Evento «est» y no «nota»: la vista del cliente oculta las notas.
          await evento(tx, t.id, q, "est", `Prioridad cambiada de ${PRIORIDAD_TXT[t.prioridad] ?? t.prioridad} a ${PRIORIDAD_TXT[nueva]}`);
        }),
      async asignarTecnico(ctx, id, tecnicoId) {
        let nombre = "";
        const r = await accionPanel(ctx, id, async (tx, t, q) => {
          if (!["NUEVO", "ASIGNADO", "EN_ESPERA_CLIENTE"].includes(t.estado)) throw new Rechazo(OTRO_ESTADO);
          const tec = await tecnicoActivo(tx, tecnicoId);
          if (t.tecnico === tec.id) throw new Rechazo(`Ya está asignado a ${tec.nombre}`);
          const cambio = t.tecnico !== null;
          nombre = tec.nombre;
          await tx.ejecutar(`UPDATE tickets.ticket SET tecnico_id = @tecnico, estado_codigo = 'ASIGNADO' WHERE id = @id`, [["id", sql.BigInt, t.id], ["tecnico", sql.BigInt, tec.id]]);
          await evento(tx, t.id, q, "asig", `${cambio ? "Reasignado" : "Asignado"} a ${tec.nombre}`);
          await comentario(tx, t.id, q, mensajeAsignacion(tec.nombre, t.contacto, cambio));
          await avisar(tx, avisoCliente(t, `asignó <b>${escHtml(id)}</b> a ${escHtml(tec.nombre)}`));
        });
        if (r.ok) await anotarCambio(ctx, `asignaste <b>${escHtml(id)}</b> a ${escHtml(nombre)}`, enlaceAdm(id));
        return r;
      },
      marcarEnTienda: (ctx, id) =>
        accionPanel(ctx, id, async (tx, t, q) => {
          if (t.estado !== "ASIGNADO" && t.estado !== "EN_ESPERA_CLIENTE") throw new Rechazo(OTRO_ESTADO);
          await tx.ejecutar(`UPDATE tickets.ticket SET estado_codigo = 'EN_TERRENO' WHERE id = @id`, [["id", sql.BigInt, t.id]]);
          await evento(tx, t.id, q, "visita", "Técnico en tienda");
          await avisar(tx, avisoCliente(t, `<b>${escHtml(id)}</b>: el técnico está en la tienda`));
        }),
      async resolverTicket(ctx, id, solucion) {
        const texto = credencialesOcultas(String(solucion ?? "").trim()).slice(0, 600);
        if (texto.length < 10) return fallo("Cuenta qué se hizo (mínimo 10 caracteres).", { solucion: "Cuenta qué se hizo (mínimo 10 caracteres)." });
        const r = await accionPanel(ctx, id, async (tx, t, q) => {
          if (t.estado !== "EN_TERRENO") throw new Rechazo(OTRO_ESTADO);
          await tx.ejecutar(`UPDATE tickets.ticket SET estado_codigo = 'RESUELTO', solucion = @solucion WHERE id = @id`, [["id", sql.BigInt, t.id], ["solucion", sql.NVarChar(600), texto]]);
          await evento(tx, t.id, q, "res", "Marcado como resuelto");
          await avisar(tx, avisoCliente(t, `marcó como resuelto <b>${escHtml(id)}</b>: confirma la solución`));
        });
        if (r.ok) await anotarCambio(ctx, `resolviste <b>${escHtml(id)}</b>`, enlaceAdm(id));
        return r;
      },
      cerrarTicket: (ctx, id) =>
        accionPanel(ctx, id, async (tx, t, q) => {
          if (t.estado !== "RESUELTO") throw new Rechazo(OTRO_ESTADO);
          await tx.ejecutar(`UPDATE tickets.ticket SET estado_codigo = 'CERRADO' WHERE id = @id`, [["id", sql.BigInt, t.id]]);
          await evento(tx, t.id, q, "cierre", `Cerrado por Grupo DMC (${ctx.nombre})`);
          await avisar(tx, avisoCliente(t, `cerró el ticket <b>${escHtml(id)}</b>`));
        }),
      async reabrirTicket(ctx, id) {
        const r = await accionPanel(ctx, id, async (tx, t, q) => {
          if (t.estado !== "RESUELTO" && t.estado !== "CERRADO") throw new Rechazo(OTRO_ESTADO);
          await tx.ejecutar(`UPDATE tickets.ticket SET estado_codigo = CASE WHEN tecnico_id IS NULL THEN 'NUEVO' ELSE 'EN_TERRENO' END, solucion = NULL WHERE id = @id`, [["id", sql.BigInt, t.id]]);
          await evento(tx, t.id, q, "est", `Reabierto por Grupo DMC (${ctx.nombre})`);
          await avisar(tx, avisoCliente(t, `reabrió el ticket <b>${escHtml(id)}</b>`));
        });
        if (r.ok) await anotarCambio(ctx, `reabriste <b>${escHtml(id)}</b>`, enlaceAdm(id));
        return r;
      },
      async enviarMensajeTicket(ctx, id, mensaje) {
        const texto = credencialesOcultas(String(mensaje ?? "").trim()).slice(0, 2000);
        if (texto.length < 3) return fallo("Escribe el mensaje.", { mensaje: "Escribe el mensaje." });
        return accionPanel(ctx, id, async (tx, t, q) => {
          if (t.estado === "CERRADO") throw new Rechazo("Está cerrado: reábrelo para escribirle al cliente.");
          await evento(tx, t.id, q, "nota", "Mensaje de Coordinación DMC");
          await comentario(tx, t.id, q, texto);
          await avisar(tx, avisoCliente(t, `respondió el ticket <b>${escHtml(id)}</b>`, "respuesta", texto));
        });
      },
    },
  };
}
