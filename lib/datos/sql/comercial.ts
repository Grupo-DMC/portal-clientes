import "server-only";
import sql from "mssql";
import { AMBITO_ADMIN, ambitoCliente, consultar, enTransaccion, type Ambito, type Tx } from "@/lib/data/contexto";
import { agrupar, type Parametro } from "@/lib/data/sql";
import { log } from "@/lib/log";
import type { Contexto, Resultado } from "../contratos/comun";
import { VIAS_APROBACION, type Cotizacion, type Despacho, type EstadoCotizacion, type EstadoDespacho, type ItemCotizacion } from "../contratos/modulos";
import { aprobadaPorDmc, errorNota, errorOc, horaDeFranja, pesos, TRANSPORTE_TECNICO, validarAgenda, validarCotizacion, validarEntrega } from "../reglas/comercial";
import { deTexto, dmy } from "../reglas/fechas";
import { rutEnmascarado, rutLimpio, rutNormalizado, rutParaMostrar } from "../reglas/rut";
import { credencialesOcultas } from "../reglas/texto";
import type { CotizacionesAdmRepo, DespachosAdmRepo, PanelOperacionRepo, Repos } from "../repos";
import { bien, F, fallo, FH, filtroAlcance, idNum, num, sid, soloAdmin } from "./comun";
import { reposNotificacionesSql } from "./notificaciones";
import { hoyChile } from "./tiempo";

// Cotizaciones y despachos sobre portal.producto, portal.cotizacion* (migración
// 016) y portal.despacho* (017), para el portal y la administración.
//
//   - Antes de aplicar esas migraciones (o sin permiso), las lecturas responden
//     vacío y las escrituras un fallo que dice cuál falta. Nunca datos inventados.
//   - El portal corre en el ámbito del cliente de la sesión y además filtra por
//     cliente_id y por el alcance de la cuenta; la administración, en AMBITO_ADMIN.
//   - Cada escritura bloquea la cabecera (UPDLOCK), valida el estado y deja su
//     evento (y su aviso) en la misma transacción.
//   - El RUT de quien recibe se guarda completo y sale enmascarado.

type Migracion = "016" | "017";
const OBJETO: Record<Migracion, string> = { "016": "portal.v_cotizacion", "017": "portal.despacho" };
const FALTA = (m: Migracion) => `Falta aplicar la migración ${m} en la base de datos.`;
const NO_COT = "No encontramos esa cotización.";
const NO_DESP = "No encontramos ese despacho.";
const SIN_SESION = "Tu sesión terminó.";
const REVISA = "Revisa los datos marcados.";
const NO_ESPERA = "Esta cotización ya no espera al cliente.";

// ── Migraciones sin aplicar ─────────────────────────────────────────────────
const aplicadas = new Set<Migracion>();
const sinAplicar = new Map<Migracion, number>();

/** ¿Existe (y se ve) el objeto de la migración? Evita que cada pantalla deje errores en el log mientras no se aplique. */
async function aplicada(ambito: Ambito, m: Migracion): Promise<boolean> {
  if (aplicadas.has(m)) return true;
  if (Date.now() - (sinAplicar.get(m) ?? 0) < 15_000) return false;
  const [f] = await consultar<{ id: number | null }>(ambito, "SELECT OBJECT_ID(@objeto) AS id", [["objeto", sql.NVarChar(128), OBJETO[m]]]);
  if (f?.id != null) {
    aplicadas.add(m);
    return true;
  }
  sinAplicar.set(m, Date.now());
  return false;
}

/** 208 = objeto inexistente; 229/230 = sin permiso; 2812 = procedimiento inexistente. */
const sinAcceso = (e: unknown) => [208, 229, 230, 2812].includes((e as { number?: number })?.number ?? 0);

async function leer<T>(ctx: Contexto, nombre: string, ambito: Ambito, m: Migracion, vacio: T, fn: () => Promise<T>): Promise<T> {
  try {
    return (await aplicada(ambito, m)) ? await fn() : vacio;
  } catch (err) {
    if (!sinAcceso(err)) throw err;
    log.warn(`sql.comercial.${nombre}`, { usuarioId: ctx.cuentaId, aviso: "objeto inexistente o sin permiso", err });
    return vacio;
  }
}

/** Lanzado dentro de una transacción: la deshace y vuelve como Resultado de fallo. */
class Rechazo extends Error {
  constructor(mensaje: string, readonly campos?: Record<string, string>) {
    super(mensaje);
  }
}

async function escribir<T>(ctx: Contexto, ambito: Ambito, m: Migracion, fn: () => Promise<Resultado<T>>): Promise<Resultado<T>> {
  try {
    if (!(await aplicada(ambito, m))) return fallo(FALTA(m));
    return await fn();
  } catch (err) {
    if (err instanceof Rechazo) return fallo(err.message, err.campos);
    if (!sinAcceso(err)) throw err;
    log.warn("sql.comercial.escritura", { usuarioId: ctx.cuentaId, aviso: "objeto inexistente o sin permiso", err });
    return fallo(FALTA(/despacho|guia/i.test((err as Error).message) ? "017" : m));
  }
}

// ── Quién ───────────────────────────────────────────────────────────────────
interface Actor {
  tipo: "C" | "E";
  id: number;
  nombre: string;
}
interface ComoCliente {
  cli: number;
  ambito: Ambito;
  actor: Actor;
}

/** La cuenta del portal que escribe; null si no hay sesión de cliente utilizable. */
function comoCliente(ctx: Contexto): ComoCliente | null {
  const cli = idNum(ctx.clienteId);
  const m = /^c(\d{1,15})$/.exec(ctx.cuentaId);
  if (ctx.tipo !== "cliente" || ctx.vistaCliente || !cli || !m) return null;
  return { cli, ambito: ambitoCliente(cli), actor: { tipo: "C", id: Number(m[1]), nombre: ctx.nombre.slice(0, 120) } };
}

function usuarioDmc(ctx: Contexto): Actor | null {
  soloAdmin(ctx);
  const m = /^e(\d{1,15})$/.exec(ctx.cuentaId);
  return m ? { tipo: "E", id: Number(m[1]), nombre: ctx.nombre.slice(0, 120) } : null;
}

/** Ámbito y filtro de una lectura: el equipo DMC ve todo; el resto, su cliente y su alcance. */
function lectura(ctx: Contexto, alias: string): { ambito: Ambito; donde: string; params: Parametro[] } | null {
  if (ctx.tipo === "admin" && !ctx.vistaCliente) return { ambito: AMBITO_ADMIN, donde: "WHERE 1 = 1", params: [] };
  const cli = idNum(ctx.clienteId);
  if (!cli) return null;
  const params: Parametro[] = [["cliente", sql.BigInt, cli]];
  const donde = `WHERE ${alias}.cliente_id = @cliente${filtroAlcance(ctx, `${alias}.sucursal_id`, params)}`;
  return { ambito: ambitoCliente(cli), donde, params };
}

const NOMBRE_CLIENTE = "COALESCE(NULLIF(cl.nombre_fantasia, N''), cl.razon_social)";

// ── Eventos, avisos y «Mis cambios» ─────────────────────────────────────────
const escapar = (t: string) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

async function evento(tx: Tx, de: "cotizacion" | "despacho", id: number, cli: number, tipo: string, texto: string, actor: Actor) {
  // `de` es uno de dos nombres fijos del código, nunca un valor recibido.
  await tx.ejecutar(
    `INSERT INTO portal.${de}_evento (${de}_id, cliente_id, tipo, texto, actor, actor_tipo, actor_id)
     VALUES (@id, @cliente, @tipo, @texto, @actor, @atipo, @aid)`,
    [
      ["id", sql.BigInt, id], ["cliente", sql.BigInt, cli], ["tipo", sql.VarChar(12), tipo], ["texto", sql.NVarChar(1000), texto.slice(0, 1000)],
      ["actor", sql.NVarChar(160), actor.nombre], ["atipo", sql.Char(1), actor.tipo], ["aid", sql.BigInt, actor.id],
    ]
  );
}

interface Aviso {
  cli: number;
  sucursal: number | null;
  destino: "ADMIN" | "CLIENTE";
  evento: string;
  actor: string;
  html: string;
  sub?: string;
  detalle?: string;
  etiqueta: "Cotizaciones" | "Despachos";
  enlace: string;
}

async function avisar(tx: Tx, a: Aviso) {
  await tx.ejecutar(
    `INSERT INTO portal.notificacion (cliente_id, sucursal_id, destino, evento, actor_nombre, html, sub, detalle, etiqueta, enlace)
     VALUES (@cliente, @sucursal, @destino, @evento, @actor, @html, @sub, @detalle, @etiqueta, @enlace)`,
    [
      ["cliente", sql.BigInt, a.cli], ["sucursal", sql.BigInt, a.sucursal], ["destino", sql.VarChar(7), a.destino], ["evento", sql.VarChar(30), a.evento],
      ["actor", sql.NVarChar(120), a.actor.slice(0, 120)], ["html", sql.NVarChar(1000), a.html.slice(0, 1000)], ["sub", sql.NVarChar(300), (a.sub ?? "").slice(0, 300)],
      ["detalle", sql.NVarChar(1000), (a.detalle ?? "").slice(0, 1000)], ["etiqueta", sql.NVarChar(60), a.etiqueta], ["enlace", sql.VarChar(200), a.enlace],
    ]
  );
}

/** «Mis cambios» del equipo DMC. Mejor esfuerzo: la acción ya se hizo y no debe fallar por esto. */
async function misCambios(ctx: Contexto, html: string) {
  try {
    await reposNotificacionesSql().registrarCambio(ctx, html, "/panel/cotizaciones");
  } catch (err) {
    log.warn("sql.comercial.registrarCambio", { usuarioId: ctx.cuentaId, err });
  }
}

// ── Lecturas ────────────────────────────────────────────────────────────────
interface FilaItem {
  padre: string; codigo: string; descripcion: string; cantidad: number; precio: number; descuento: number; servicio: boolean | null;
}
const aItem = (f: FilaItem): ItemCotizacion => ({ codigo: f.codigo, descripcion: f.descripcion, cantidad: num(f.cantidad), precio: num(f.precio), descuento: num(f.descuento), servicio: Boolean(f.servicio) });

interface FilaCotizacion {
  id: string; cliente_id: string; folio: string; sucursal_id: string | null; titulo: string; estado: string; emitida: string | null; vence: string | null;
  ej_nombre: string; ej_correo: string; observaciones: string; aprobada: string | null; aprobada_por: string | null; oc: string | null; horario: string | null;
  rechazada: string | null; rechazo_motivo: string | null; rechazo_comentario: string | null; anulada: string | null; anulada_por: string | null;
  recordada: string | null; sol_que: string | null; sol_detalle: string | null; sol_cuando: string | null; sol_por: string | null;
}

async function listarCotizaciones(ctx: Contexto): Promise<Cotizacion[]> {
  const l = lectura(ctx, "c");
  if (!l) return [];
  return leer<Cotizacion[]>(ctx, "cotizaciones", l.ambito, "016", [], async () => {
    const [filas, items] = await Promise.all([
      consultar<FilaCotizacion>(
        l.ambito,
        `SELECT c.id, c.cliente_id, c.folio, c.sucursal_id, c.titulo, c.estado_vigente AS estado,
                ${FH("CASE WHEN c.estado = 'sol' THEN c.sol_en ELSE c.emitida_en END")} AS emitida, ${F("c.vence")} AS vence,
                c.ejecutivo_nombre AS ej_nombre, c.ejecutivo_correo AS ej_correo, c.observaciones,
                ${FH("c.aprobada_en")} AS aprobada, c.aprobada_por, c.oc, c.horario,
                ${FH("c.rechazada_en")} AS rechazada, c.rechazo_motivo, c.rechazo_comentario,
                ${FH("c.anulada_en")} AS anulada, c.anulada_por, ${FH("c.recordada_en")} AS recordada,
                c.sol_que, c.sol_detalle, c.sol_cuando, c.sol_por
           FROM portal.v_cotizacion c
          ${l.donde}
          ORDER BY c.creado_en DESC, c.id DESC`,
        l.params
      ),
      consultar<FilaItem>(
        l.ambito,
        `SELECT i.cotizacion_id AS padre, i.codigo, i.descripcion, i.cantidad, i.precio, i.descuento, i.servicio
           FROM portal.cotizacion_item i
           JOIN portal.cotizacion c ON c.id = i.cotizacion_id AND c.cliente_id = i.cliente_id
          ${l.donde}
          ORDER BY i.cotizacion_id, i.orden`,
        l.params
      ),
    ]);
    const porCot = agrupar(items, (i) => sid(i.padre));
    return filas.map((f): Cotizacion => ({
      folio: f.folio,
      clienteId: sid(f.cliente_id),
      sucursalId: f.sucursal_id == null ? null : sid(f.sucursal_id),
      titulo: f.titulo,
      emitida: f.emitida,
      vence: f.vence,
      ejecutivo: { nombre: f.ej_nombre ?? "", correo: f.ej_correo ?? "" },
      estado: f.estado as EstadoCotizacion,
      items: (porCot.get(sid(f.id)) ?? []).map(aItem),
      observaciones: credencialesOcultas(f.observaciones ?? ""),
      aprobacion: f.aprobada ? { fecha: f.aprobada, por: f.aprobada_por ?? "", oc: f.oc ?? "", horario: f.horario ?? "" } : null,
      rechazo: f.rechazada ? { fecha: f.rechazada, motivo: f.rechazo_motivo ?? "", comentario: credencialesOcultas(f.rechazo_comentario ?? "") } : null,
      anulacion: f.anulada ? { fecha: f.anulada, por: f.anulada_por ?? "" } : null,
      recordado: f.recordada,
      solicitud: f.estado === "sol" ? { que: (f.sol_que ?? "").split("|").filter(Boolean), detalle: credencialesOcultas(f.sol_detalle ?? ""), cuando: f.sol_cuando ?? "", por: f.sol_por ?? "" } : null,
    }));
  });
}

interface FilaDespacho {
  id: string; cliente_id: string; guia: string; cotizacion: string; sucursal_id: string | null; estado: string; fecha: string | null; agendado: string | null;
  salio: string | null; confirmado: string | null; franja: string; transporte: string; seguimiento: string; visita_id: string | null;
  recibio_nombre: string | null; recibio_rut: string | null; conforme: boolean | null; problema_tipo: string | null; problema_detalle: string | null;
  resuelto: string | null; problema_nota: string | null;
}

function recibio(ctx: Contexto, nombre: string | null, rut: string | null): Despacho["recibio"] {
  if (!nombre) return null;
  const completo = rut ? rutNormalizado(rut) : null;
  return { nombre, rut: completo ? rutParaMostrar({ completo, enmascarado: rutEnmascarado(completo) }, ctx.rutCompleto) : "—" };
}

async function listarDespachos(ctx: Contexto): Promise<Despacho[]> {
  const l = lectura(ctx, "d");
  if (!l) return [];
  return leer<Despacho[]>(ctx, "despachos", l.ambito, "017", [], async () => {
    const [filas, items] = await Promise.all([
      consultar<FilaDespacho>(
        l.ambito,
        `SELECT d.id, d.cliente_id, d.guia, c.folio AS cotizacion, d.sucursal_id, d.estado, ${FH("d.fecha")} AS fecha, ${FH("d.agendado_en")} AS agendado,
                ${FH("d.salio_en")} AS salio, ${FH("d.conforme_en")} AS confirmado, d.franja, d.transporte, d.seguimiento, d.visita_id,
                d.recibio_nombre, d.recibio_rut, d.conforme, d.problema_tipo, d.problema_detalle, ${FH("d.problema_resuelto_en")} AS resuelto, d.problema_nota
           FROM portal.despacho d
           JOIN portal.cotizacion c ON c.id = d.cotizacion_id AND c.cliente_id = d.cliente_id
          ${l.donde}
          ORDER BY d.creado_en DESC, d.id DESC`,
        l.params
      ),
      consultar<FilaItem>(
        l.ambito,
        `SELECT i.despacho_id AS padre, i.codigo, i.descripcion, i.cantidad, i.precio, i.descuento, CAST(0 AS bit) AS servicio
           FROM portal.despacho_item i
           JOIN portal.despacho d ON d.id = i.despacho_id AND d.cliente_id = i.cliente_id
          ${l.donde}
          ORDER BY i.despacho_id, i.orden`,
        l.params
      ),
    ]);
    const porDesp = agrupar(items, (i) => sid(i.padre));
    return filas.map((f): Despacho => ({
      id: f.guia,
      cotizacion: f.cotizacion,
      clienteId: sid(f.cliente_id),
      sucursalId: f.sucursal_id == null ? null : sid(f.sucursal_id),
      estado: f.estado as EstadoDespacho,
      fecha: f.fecha,
      agendado: f.agendado,
      salio: f.salio,
      confirmado: f.confirmado,
      franja: f.franja ?? "",
      transporte: f.transporte ?? "",
      seguimiento: f.seguimiento ?? "",
      recibio: recibio(ctx, f.recibio_nombre, f.recibio_rut),
      conforme: f.conforme == null ? null : Boolean(f.conforme),
      problema: f.problema_tipo ? { tipo: f.problema_tipo, detalle: credencialesOcultas(f.problema_detalle ?? ""), resuelto: f.resuelto, nota: credencialesOcultas(f.problema_nota ?? "") } : null,
      items: (porDesp.get(sid(f.id)) ?? []).map(aItem),
      trabajoId: f.visita_id == null ? null : sid(f.visita_id),
    }));
  });
}

// ── Cabeceras bloqueadas ────────────────────────────────────────────────────
interface CabCot {
  id: number; cli: number; sucursal: number | null; folio: string; titulo: string; estado: string; vencida: boolean; cliente: string; tienda: string;
}

/** Con `portal`, la cotización tiene que ser de su cliente y de su alcance. */
async function cabCotizacion(tx: Tx, ctx: Contexto, folio: string, portal?: ComoCliente): Promise<CabCot> {
  const f0 = String(folio);
  if (!/^(COT|SOL)-\d{4}-\d{1,7}$/.test(f0)) throw new Rechazo(NO_COT);
  const params: Parametro[] = [["folio", sql.VarChar(16), f0]];
  let alcance = "";
  if (portal) {
    params.push(["cliente", sql.BigInt, portal.cli]);
    alcance = " AND c.cliente_id = @cliente" + filtroAlcance(ctx, "c.sucursal_id", params);
  }
  const [f] = await tx.consultar<{ id: string; cliente_id: string; sucursal_id: string | null; folio: string; titulo: string; estado: string; vencida: number; cliente: string; tienda: string | null }>(
    `SELECT c.id, c.cliente_id, c.sucursal_id, c.folio, c.titulo, c.estado,
            CASE WHEN c.vence < CAST(SYSDATETIME() AS date) THEN 1 ELSE 0 END AS vencida, ${NOMBRE_CLIENTE} AS cliente, s.nombre AS tienda
       FROM portal.cotizacion c WITH (UPDLOCK, ROWLOCK)
       JOIN clientes.cliente cl ON cl.id = c.cliente_id
       LEFT JOIN clientes.sucursal s ON s.id = c.sucursal_id
      WHERE c.folio = @folio AND c.estado <> 'desc'${alcance}`,
    params
  );
  if (!f) throw new Rechazo(NO_COT);
  return { id: num(f.id), cli: num(f.cliente_id), sucursal: f.sucursal_id == null ? null : num(f.sucursal_id), folio: f.folio, titulo: f.titulo, estado: f.estado, vencida: num(f.vencida) === 1, cliente: f.cliente, tienda: f.tienda ?? "" };
}

interface CabDesp {
  id: number; cli: number; sucursal: number | null; guia: string; estado: string; transporte: string; conforme: boolean | null; resuelto: boolean; cliente: string; tienda: string;
}

async function cabDespacho(tx: Tx, ctx: Contexto, guia: string, portal?: ComoCliente): Promise<CabDesp> {
  const g = String(guia);
  if (!/^GD-\d{1,12}$/.test(g)) throw new Rechazo(NO_DESP);
  const params: Parametro[] = [["guia", sql.VarChar(16), g]];
  let alcance = "";
  if (portal) {
    params.push(["cliente", sql.BigInt, portal.cli]);
    alcance = " AND d.cliente_id = @cliente" + filtroAlcance(ctx, "d.sucursal_id", params);
  }
  const [f] = await tx.consultar<{ id: string; cliente_id: string; sucursal_id: string | null; guia: string; estado: string; transporte: string; conforme: boolean | null; resuelto: number; cliente: string; tienda: string | null }>(
    `SELECT d.id, d.cliente_id, d.sucursal_id, d.guia, d.estado, d.transporte, d.conforme,
            CASE WHEN d.problema_resuelto_en IS NULL THEN 0 ELSE 1 END AS resuelto, ${NOMBRE_CLIENTE} AS cliente, s.nombre AS tienda
       FROM portal.despacho d WITH (UPDLOCK, ROWLOCK)
       JOIN clientes.cliente cl ON cl.id = d.cliente_id
       LEFT JOIN clientes.sucursal s ON s.id = d.sucursal_id
      WHERE d.guia = @guia${alcance}`,
    params
  );
  if (!f) throw new Rechazo(NO_DESP);
  return { id: num(f.id), cli: num(f.cliente_id), sucursal: f.sucursal_id == null ? null : num(f.sucursal_id), guia: f.guia, estado: f.estado, transporte: f.transporte ?? "", conforme: f.conforme == null ? null : Boolean(f.conforme), resuelto: num(f.resuelto) === 1, cliente: f.cliente, tienda: f.tienda ?? "" };
}

const porId = (c: { id: number }): Parametro => ["id", sql.BigInt, c.id];

/** Al aprobar una cotización con productos nace su despacho «por agendar», en la misma transacción. Devuelve la guía. */
async function crearDespacho(tx: Tx, c: CabCot, actor: Actor): Promise<string | null> {
  const [p] = await tx.consultar<{ n: number; tabla: number | null }>(
    `SELECT COUNT(*) AS n, OBJECT_ID('portal.despacho') AS tabla FROM portal.cotizacion_item WHERE cotizacion_id = @id AND cliente_id = @cliente AND servicio = 0`,
    [porId(c), ["cliente", sql.BigInt, c.cli]]
  );
  if (!num(p?.n)) return null;
  if (p.tabla == null) throw new Rechazo(`Esta cotización tiene productos por despachar. ${FALTA("017")}`);
  const [d] = await tx.consultar<{ id: string; guia: string }>(
    `DECLARE @g varchar(16);
     EXEC portal.sp_folio_guia @guia = @g OUTPUT;
     INSERT INTO portal.despacho (cliente_id, guia, cotizacion_id, sucursal_id)
     SELECT cliente_id, @g, id, sucursal_id FROM portal.cotizacion WHERE id = @id AND cliente_id = @cliente;
     SELECT id, guia FROM portal.despacho WHERE guia = @g;`,
    [porId(c), ["cliente", sql.BigInt, c.cli]]
  );
  if (!d) throw new Rechazo("No pudimos crear el despacho. Inténtalo de nuevo.");
  await tx.ejecutar(
    `INSERT INTO portal.despacho_item (despacho_id, cliente_id, orden, codigo, descripcion, cantidad, precio, descuento)
     SELECT @desp, cliente_id, orden, codigo, descripcion, cantidad, precio, descuento
       FROM portal.cotizacion_item WHERE cotizacion_id = @id AND cliente_id = @cliente AND servicio = 0`,
    [porId(c), ["cliente", sql.BigInt, c.cli], ["desp", sql.BigInt, num(d.id)]]
  );
  await evento(tx, "despacho", num(d.id), c.cli, "CREADO", `Nace al aprobar ${c.folio}.`, actor);
  return d.guia;
}

// ── Portal ──────────────────────────────────────────────────────────────────
/** Acción del portal sobre una cotización que espera la respuesta del cliente. */
async function responder(ctx: Contexto, folio: string, fn: (tx: Tx, c: CabCot, q: ComoCliente) => Promise<void>): Promise<Resultado> {
  const q = comoCliente(ctx);
  if (!q) return fallo(SIN_SESION);
  return escribir(ctx, q.ambito, "016", async () => {
    await enTransaccion(q.ambito, async (tx) => {
      const c = await cabCotizacion(tx, ctx, folio, q);
      if (c.estado !== "pend") throw new Rechazo("Esta cotización ya no espera tu respuesta.");
      if (c.vencida) throw new Rechazo("Esta cotización venció: pide una nueva.");
      await fn(tx, c, q);
    });
    return bien(null);
  });
}

const cotizacionesPortal: Omit<Repos["cotizaciones"], keyof CotizacionesAdmRepo> = {
  listarCotizaciones,

  async pedirCotizacion(ctx, x) {
    const q = comoCliente(ctx);
    if (!q) return fallo(SIN_SESION);
    const sinTienda = () => new Rechazo("Elige una tienda de tu alcance.", { sucursal: "Elige la tienda." });
    const suc = idNum(x.sucursal);
    const detalle = credencialesOcultas(String(x.detalle ?? "").trim()).slice(0, 1000);
    if (!suc) return fallo("Elige una tienda de tu alcance.", { sucursal: "Elige la tienda." });
    if (!x.que.length) return fallo(REVISA, { que: "Marca al menos una opción." });
    if (detalle.length < 8) return fallo(REVISA, { detalle: "Cuéntanos un poco más (cantidades, modelo, dónde)." });
    return escribir(ctx, q.ambito, "016", async () => {
      const titulo = x.que.join(", ").slice(0, 160);
      const folio = await enTransaccion(q.ambito, async (tx) => {
        const params: Parametro[] = [
          ["cliente", sql.BigInt, q.cli], ["sucursal", sql.BigInt, suc], ["titulo", sql.NVarChar(160), titulo], ["que", sql.NVarChar(300), x.que.join("|").slice(0, 300)],
          ["detalle", sql.NVarChar(1000), detalle], ["cuando", sql.NVarChar(60), String(x.cuando).slice(0, 60)], ["por", sql.NVarChar(160), q.actor.nombre], ["cuenta", sql.BigInt, q.actor.id],
        ];
        const alcance = filtroAlcance(ctx, "s.id", params);
        const [f] = await tx.consultar<{ id: string; folio: string; tienda: string; cliente: string }>(
          `DECLARE @f varchar(16);
           EXEC portal.sp_folio_cotizacion @tipo = 'SOL', @folio = @f OUTPUT;
           INSERT INTO portal.cotizacion (cliente_id, folio, sucursal_id, titulo, estado, sol_folio, sol_que, sol_detalle, sol_cuando, sol_por, sol_cuenta_id, sol_en)
           SELECT s.cliente_id, @f, s.id, @titulo, 'sol', @f, @que, @detalle, @cuando, @por, @cuenta, SYSDATETIME()
             FROM clientes.sucursal s WHERE s.id = @sucursal AND s.cliente_id = @cliente AND s.activo = 1${alcance};
           SELECT c.id, c.folio, s.nombre AS tienda, ${NOMBRE_CLIENTE} AS cliente
             FROM portal.cotizacion c
             JOIN clientes.sucursal s ON s.id = c.sucursal_id
             JOIN clientes.cliente cl ON cl.id = c.cliente_id
            WHERE c.folio = @f AND c.cliente_id = @cliente;`,
          params
        );
        if (!f) throw sinTienda();
        await evento(tx, "cotizacion", num(f.id), q.cli, "SOLICITUD", detalle, q.actor);
        await avisar(tx, {
          cli: q.cli, sucursal: suc, destino: "ADMIN", evento: "solcot", actor: q.actor.nombre, etiqueta: "Cotizaciones",
          html: `pidió una cotización: <b>${escapar(titulo)}</b>`, sub: `${f.cliente} · ${f.tienda}`, enlace: `/panel/cotizaciones?folio=${f.folio}`,
        });
        return f.folio;
      });
      return bien({ id: folio });
    });
  },

  aprobarCotizacion: (ctx, folio, x) => {
    const e = errorOc(x.oc);
    if (e) return Promise.resolve(fallo(e, { oc: e }));
    return responder(ctx, folio, async (tx, c, q) => {
      await tx.ejecutar(
        `UPDATE portal.cotizacion SET estado = 'aprob', aprobada_en = SYSDATETIME(), aprobada_por = @por, aprobada_cuenta_id = @cuenta,
                oc = NULLIF(@oc, ''), horario = NULLIF(@horario, N''), actualizado_en = SYSDATETIME()
          WHERE id = @id`,
        [porId(c), ["por", sql.NVarChar(200), q.actor.nombre], ["cuenta", sql.BigInt, q.actor.id], ["oc", sql.VarChar(20), x.oc], ["horario", sql.NVarChar(80), String(x.horario).slice(0, 80)]]
      );
      await evento(tx, "cotizacion", c.id, c.cli, "APROBADA", `Aprobada en el portal${x.oc ? ` con OC ${x.oc}` : ""}.`, q.actor);
      await crearDespacho(tx, c, q.actor);
    });
  },

  rechazarCotizacion: (ctx, folio, x) =>
    responder(ctx, folio, async (tx, c, q) => {
      const comentario = credencialesOcultas(String(x.comentario ?? "").trim()).slice(0, 500);
      await tx.ejecutar(
        `UPDATE portal.cotizacion SET estado = 'rech', rechazada_en = SYSDATETIME(), rechazada_por = @por, rechazo_motivo = @motivo,
                rechazo_comentario = NULLIF(@comentario, N''), actualizado_en = SYSDATETIME()
          WHERE id = @id`,
        [porId(c), ["por", sql.NVarChar(120), q.actor.nombre], ["motivo", sql.NVarChar(60), String(x.motivo).slice(0, 60)], ["comentario", sql.NVarChar(500), comentario]]
      );
      await evento(tx, "cotizacion", c.id, c.cli, "RECHAZADA", [x.motivo, comentario].filter(Boolean).join(" · "), q.actor);
    }),

  preguntarCotizacion: (ctx, folio, texto) =>
    responder(ctx, folio, async (tx, c, q) => {
      const pregunta = credencialesOcultas(String(texto ?? "").trim()).slice(0, 600);
      if (pregunta.length < 8) throw new Rechazo("Escribe tu pregunta.", { pregunta: "Escribe tu pregunta." });
      await evento(tx, "cotizacion", c.id, c.cli, "PREGUNTA", pregunta, q.actor);
      await avisar(tx, {
        cli: c.cli, sucursal: c.sucursal, destino: "ADMIN", evento: "preg", actor: q.actor.nombre, etiqueta: "Cotizaciones",
        html: `preguntó por la cotización <b>${escapar(c.folio)}</b>`, sub: `${c.cliente} · ${c.titulo}`, detalle: pregunta, enlace: `/panel/cotizaciones?folio=${c.folio}`,
      });
    }),
};

/** Acción del portal sobre un despacho entregado que espera la conformidad. */
async function recibir(ctx: Contexto, guia: string, fn: (tx: Tx, x: CabDesp, q: ComoCliente) => Promise<void>): Promise<Resultado> {
  const q = comoCliente(ctx);
  if (!q) return fallo(SIN_SESION);
  return escribir(ctx, q.ambito, "017", async () => {
    await enTransaccion(q.ambito, async (tx) => {
      const x = await cabDespacho(tx, ctx, guia, q);
      if (x.estado !== "entr" || x.conforme !== null) throw new Rechazo("Este despacho no espera tu confirmación.");
      await fn(tx, x, q);
    });
    return bien(null);
  });
}

const despachosPortal: Omit<Repos["despachos"], keyof DespachosAdmRepo> = {
  listarDespachos,

  confirmarRecepcion: (ctx, guia) =>
    recibir(ctx, guia, async (tx, x, q) => {
      await tx.ejecutar(
        `UPDATE portal.despacho SET conforme = 1, conforme_en = SYSDATETIME(), conforme_cuenta_id = @cuenta, actualizado_en = SYSDATETIME() WHERE id = @id`,
        [porId(x), ["cuenta", sql.BigInt, q.actor.id]]
      );
      await evento(tx, "despacho", x.id, x.cli, "CONFORME", "Recibido conforme.", q.actor);
    }),

  reportarProblemaDespacho: (ctx, guia, p) =>
    recibir(ctx, guia, async (tx, x, q) => {
      const detalle = credencialesOcultas(String(p.detalle ?? "").trim()).slice(0, 1000);
      const tipo = String(p.tipo ?? "").slice(0, 60);
      if (!tipo) throw new Rechazo(REVISA, { tipo: "Elige qué pasó." });
      if (detalle.length < 8) throw new Rechazo(REVISA, { detalle: "Cuéntanos el detalle." });
      await tx.ejecutar(
        `UPDATE portal.despacho SET conforme = 0, problema_tipo = @tipo, problema_detalle = @detalle, problema_en = SYSDATETIME(), problema_por = @por, actualizado_en = SYSDATETIME()
          WHERE id = @id`,
        [porId(x), ["tipo", sql.NVarChar(60), tipo], ["detalle", sql.NVarChar(1000), detalle], ["por", sql.NVarChar(160), q.actor.nombre]]
      );
      await evento(tx, "despacho", x.id, x.cli, "PROBLEMA", `${tipo}: ${detalle}`, q.actor);
      await avisar(tx, {
        cli: x.cli, sucursal: x.sucursal, destino: "ADMIN", evento: "probdesp", actor: q.actor.nombre, etiqueta: "Despachos",
        html: `reportó un problema con el despacho <b>${escapar(x.guia)}</b>`, sub: `${x.cliente} · ${x.tienda}`, detalle: `${tipo}: ${detalle}`, enlace: `/panel/cotizaciones?guia=${x.guia}`,
      });
    }),
};

// ── Administración ──────────────────────────────────────────────────────────
interface Hecho<T> {
  datos: T;
  /** Línea de «Mis cambios»; null = no se anota. */
  mio: string | null;
}

/** Transacción del equipo DMC: exige admin, la corre y, si sale bien, anota «Mis cambios». */
async function delPanel<T>(ctx: Contexto, m: Migracion, fn: (tx: Tx, yo: Actor) => Promise<Hecho<T>>): Promise<Resultado<T>> {
  const yo = usuarioDmc(ctx);
  if (!yo) return fallo(SIN_SESION);
  return escribir(ctx, AMBITO_ADMIN, m, async () => {
    const r = await enTransaccion(AMBITO_ADMIN, (tx) => fn(tx, yo));
    if (r.mio) await misCambios(ctx, r.mio);
    return bien(r.datos);
  });
}

const avisoCliente = (c: { cli: number; sucursal: number | null }, yo: Actor, a: { html: string; sub: string; etiqueta: Aviso["etiqueta"]; enlace: string }): Aviso => ({
  cli: c.cli, sucursal: c.sucursal, destino: "CLIENTE", evento: "cotizacion", actor: yo.nombre, ...a,
});
const avisoCot = (c: CabCot, yo: Actor, html: string) => avisoCliente(c, yo, { html, sub: [c.titulo, c.tienda].filter(Boolean).join(" · "), etiqueta: "Cotizaciones", enlace: `/portal/cotizaciones?folio=${c.folio}` });
const avisoDesp = (x: CabDesp, yo: Actor, html: string) => avisoCliente(x, yo, { html, sub: x.tienda, etiqueta: "Despachos", enlace: "/portal/cotizaciones" });

const cotizacionesAdmin: CotizacionesAdmRepo = {
  async crearCotizacion(ctx, x) {
    soloAdmin(ctx);
    const campos = validarCotizacion(x);
    if (Object.keys(campos).length) return fallo(REVISA, campos);
    const cli = idNum(x.clienteId);
    const suc = idNum(x.sucursalId);
    if (!cli) return fallo(REVISA, { cliente: "Elige el cliente." });
    if (!suc) return fallo(REVISA, { sucursal: "Elige la tienda." });
    if (x.items.some((i) => !i.codigo || i.codigo.length > 20)) return fallo(REVISA, { items: "Elige un producto del catálogo en cada ítem." });
    const titulo = credencialesOcultas(x.titulo.trim()).slice(0, 160);
    return delPanel(ctx, "016", async (tx, yo) => {
      const [s] = await tx.consultar<{ tienda: string; cliente: string }>(
        `SELECT s.nombre AS tienda, ${NOMBRE_CLIENTE} AS cliente
           FROM clientes.sucursal s JOIN clientes.cliente cl ON cl.id = s.cliente_id
          WHERE s.id = @sucursal AND s.cliente_id = @cliente AND s.activo = 1 AND cl.activo = 1`,
        [["sucursal", sql.BigInt, suc], ["cliente", sql.BigInt, cli]]
      );
      if (!s) throw new Rechazo("Elige una tienda activa del cliente.", { sucursal: "Elige la tienda." });
      const [ej] = await tx.consultar<{ id: string; nombre: string; correo: string }>(
        `SELECT TOP 1 u.id, COALESCE(NULLIF(u.nombre, N''), u.email) AS nombre, u.email AS correo
           FROM seguridad.usuario u WHERE u.activo = 1 AND u.tecnico_id IS NULL AND u.email = @correo ORDER BY u.id`,
        [["correo", sql.NVarChar(160), x.ejecutivo]]
      );
      if (!ej) throw new Rechazo("Elige el ejecutivo.", { ejecutivo: "Elige el ejecutivo." });

      const comunes: Parametro[] = [
        ["cliente", sql.BigInt, cli], ["sucursal", sql.BigInt, suc], ["titulo", sql.NVarChar(160), titulo], ["dias", sql.Int, x.validezDias],
        ["ejid", sql.BigInt, num(ej.id)], ["ejnombre", sql.NVarChar(120), ej.nombre.slice(0, 120)], ["ejcorreo", sql.NVarChar(160), ej.correo],
        ["obs", sql.NVarChar(1000), credencialesOcultas(x.observaciones.trim()).slice(0, 1000)], ["usuario", sql.BigInt, yo.id],
      ];
      let id: number;
      let folio: string;
      if (x.solicitudId) {
        // La solicitud pasa a ser la cotización: misma fila, folio COT nuevo.
        const sol = await cabCotizacion(tx, ctx, x.solicitudId);
        if (sol.estado !== "sol" || sol.cli !== cli) throw new Rechazo("Esa solicitud ya no está pendiente.");
        const [f] = await tx.consultar<{ folio: string }>(
          `DECLARE @f varchar(16);
           EXEC portal.sp_folio_cotizacion @tipo = 'COT', @folio = @f OUTPUT;
           UPDATE portal.cotizacion SET folio = @f, estado = 'pend', titulo = @titulo, sucursal_id = @sucursal, emitida_en = SYSDATETIME(),
                  vence = DATEADD(day, @dias, CAST(SYSDATETIME() AS date)), ejecutivo_id = @ejid, ejecutivo_nombre = @ejnombre, ejecutivo_correo = @ejcorreo,
                  observaciones = @obs, creado_por_usuario = @usuario, actualizado_en = SYSDATETIME()
            WHERE id = @id AND cliente_id = @cliente AND estado = 'sol';
           SELECT folio FROM portal.cotizacion WHERE id = @id AND folio = @f;`,
          [...comunes, ["id", sql.BigInt, sol.id]]
        );
        if (!f) throw new Rechazo("Esa solicitud ya no está pendiente.");
        id = sol.id;
        folio = f.folio;
      } else {
        const [f] = await tx.consultar<{ id: string; folio: string }>(
          `DECLARE @f varchar(16);
           EXEC portal.sp_folio_cotizacion @tipo = 'COT', @folio = @f OUTPUT;
           INSERT INTO portal.cotizacion (cliente_id, folio, sucursal_id, titulo, estado, emitida_en, vence, ejecutivo_id, ejecutivo_nombre, ejecutivo_correo, observaciones, creado_por_usuario)
           SELECT s.cliente_id, @f, s.id, @titulo, 'pend', SYSDATETIME(), DATEADD(day, @dias, CAST(SYSDATETIME() AS date)), @ejid, @ejnombre, @ejcorreo, @obs, @usuario
             FROM clientes.sucursal s WHERE s.id = @sucursal AND s.cliente_id = @cliente;
           SELECT id, folio FROM portal.cotizacion WHERE folio = @f;`,
          comunes
        );
        if (!f) throw new Rechazo("Elige una tienda activa del cliente.", { sucursal: "Elige la tienda." });
        id = num(f.id);
        folio = f.folio;
      }
      // Descripción, precio y «es servicio» salen del catálogo en el servidor.
      for (const [k, i] of x.items.entries()) {
        const n = await tx.ejecutar(
          `INSERT INTO portal.cotizacion_item (cotizacion_id, cliente_id, orden, producto_id, codigo, descripcion, cantidad, precio, descuento, servicio)
           SELECT @id, @cliente, @orden, p.id, p.codigo, p.nombre, @cantidad, p.precio, @descuento, p.servicio
             FROM portal.producto p WHERE p.codigo = @codigo AND p.activo = 1`,
          [["id", sql.BigInt, id], ["cliente", sql.BigInt, cli], ["orden", sql.SmallInt, k + 1], ["codigo", sql.VarChar(20), i.codigo], ["cantidad", sql.Int, i.cantidad], ["descuento", sql.Decimal(5, 2), i.descuento]]
        );
        if (!n.filas) throw new Rechazo("Un producto ya no está en el catálogo.", { items: "Un producto ya no está en el catálogo." });
      }
      await evento(tx, "cotizacion", id, cli, "EMITIDA", `Emitida por ${yo.nombre}.`, yo);
      await avisar(tx, avisoCliente({ cli, sucursal: suc }, yo, { html: `te envió la cotización <b>${escapar(folio)}</b>`, sub: `${titulo} · ${s.tienda}`, etiqueta: "Cotizaciones", enlace: `/portal/cotizaciones?folio=${folio}` }));
      const [t] = await tx.consultar<{ total: number }>("SELECT total FROM portal.v_cotizacion WHERE id = @id", [["id", sql.BigInt, id]]);
      return { datos: { folio }, mio: `enviaste <b>${escapar(folio)}</b> a ${escapar(s.cliente)} por ${pesos(num(t?.total ?? 0))}` };
    });
  },

  descartarSolicitud: (ctx, folio) =>
    delPanel(ctx, "016", async (tx, yo) => {
      const c = await cabCotizacion(tx, ctx, folio);
      if (c.estado !== "sol") throw new Rechazo("Esa solicitud ya no está pendiente.");
      await tx.ejecutar("UPDATE portal.cotizacion SET estado = 'desc', descartada_en = SYSDATETIME(), actualizado_en = SYSDATETIME() WHERE id = @id", [porId(c)]);
      await evento(tx, "cotizacion", c.id, c.cli, "DESCARTADA", `Descartada por ${yo.nombre}.`, yo);
      await avisar(tx, avisoCliente(c, yo, { html: `descartó tu solicitud de cotización <b>${escapar(c.titulo)}</b>`, sub: c.tienda, etiqueta: "Cotizaciones", enlace: "/portal/cotizaciones" }));
      return { datos: null, mio: null };
    }),

  recordarCotizacion: (ctx, folio) =>
    delPanel(ctx, "016", async (tx, yo) => {
      const c = await cabCotizacion(tx, ctx, folio);
      if (c.estado !== "pend" || c.vencida) throw new Rechazo(NO_ESPERA);
      await tx.ejecutar("UPDATE portal.cotizacion SET recordada_en = SYSDATETIME(), actualizado_en = SYSDATETIME() WHERE id = @id", [porId(c)]);
      await evento(tx, "cotizacion", c.id, c.cli, "RECORDATORIO", `Recordatorio de ${yo.nombre}.`, yo);
      await avisar(tx, avisoCot(c, yo, `te recuerda la cotización <b>${escapar(c.folio)}</b>`));
      return { datos: null, mio: null };
    }),

  extenderValidez: (ctx, folio) =>
    delPanel(ctx, "016", async (tx, yo) => {
      const c = await cabCotizacion(tx, ctx, folio);
      if (c.estado !== "pend" || c.vencida) throw new Rechazo(NO_ESPERA);
      const [f] = await tx.consultar<{ vence: string }>(
        `UPDATE portal.cotizacion
            SET vence = DATEADD(day, 15, CASE WHEN vence > CAST(SYSDATETIME() AS date) THEN vence ELSE CAST(SYSDATETIME() AS date) END), actualizado_en = SYSDATETIME()
          WHERE id = @id;
         SELECT ${F("vence")} AS vence FROM portal.cotizacion WHERE id = @id;`,
        [porId(c)]
      );
      await evento(tx, "cotizacion", c.id, c.cli, "EXTENDIDA", `Válida hasta el ${dmy(deTexto(f.vence))}.`, yo);
      return { datos: { vence: f.vence }, mio: `extendiste <b>${escapar(c.folio)}</b> hasta el ${dmy(deTexto(f.vence))}` };
    }),

  reactivarCotizacion: (ctx, folio) =>
    delPanel(ctx, "016", async (tx, yo) => {
      const c = await cabCotizacion(tx, ctx, folio);
      if (c.estado !== "pend" || !c.vencida) throw new Rechazo("Solo se reactiva una cotización vencida.");
      const [f] = await tx.consultar<{ vence: string }>(
        `UPDATE portal.cotizacion SET vence = DATEADD(day, 15, CAST(SYSDATETIME() AS date)), actualizado_en = SYSDATETIME() WHERE id = @id;
         SELECT ${F("vence")} AS vence FROM portal.cotizacion WHERE id = @id;`,
        [porId(c)]
      );
      await evento(tx, "cotizacion", c.id, c.cli, "REACTIVADA", `Reactivada hasta el ${dmy(deTexto(f.vence))}.`, yo);
      await avisar(tx, avisoCot(c, yo, `reactivó la cotización <b>${escapar(c.folio)}</b>`));
      return { datos: { vence: f.vence }, mio: `reactivaste <b>${escapar(c.folio)}</b> de ${escapar(c.cliente)}` };
    }),

  anularCotizacion: (ctx, folio) =>
    delPanel(ctx, "016", async (tx, yo) => {
      const c = await cabCotizacion(tx, ctx, folio);
      if (c.estado !== "pend") throw new Rechazo("Esta cotización ya no se puede anular.");
      await tx.ejecutar(
        "UPDATE portal.cotizacion SET estado = 'anul', anulada_en = SYSDATETIME(), anulada_por = @por, actualizado_en = SYSDATETIME() WHERE id = @id",
        [porId(c), ["por", sql.NVarChar(160), `Anulada por ${yo.nombre}`.slice(0, 160)]]
      );
      await evento(tx, "cotizacion", c.id, c.cli, "ANULADA", `Anulada por ${yo.nombre}.`, yo);
      await avisar(tx, avisoCot(c, yo, `anuló la cotización <b>${escapar(c.folio)}</b>`));
      return { datos: null, mio: `anulaste <b>${escapar(c.folio)}</b> de ${escapar(c.cliente)}` };
    }),

  async registrarAprobacion(ctx, folio, x) {
    soloAdmin(ctx);
    const e = errorOc(x.oc);
    if (e) return fallo(e, { oc: e });
    if (!VIAS_APROBACION.includes(x.via)) return fallo("Elige cómo aprobó.", { via: "Elige cómo aprobó." });
    return delPanel(ctx, "016", async (tx, yo) => {
      const c = await cabCotizacion(tx, ctx, folio);
      if (c.estado !== "pend" || c.vencida) throw new Rechazo(NO_ESPERA);
      await tx.ejecutar(
        `UPDATE portal.cotizacion SET estado = 'aprob', aprobada_en = SYSDATETIME(), aprobada_por = @por, aprobada_cuenta_id = NULL,
                aprobacion_via = @via, oc = NULLIF(@oc, ''), actualizado_en = SYSDATETIME()
          WHERE id = @id`,
        [porId(c), ["por", sql.NVarChar(200), aprobadaPorDmc(c.cliente, x.via, yo.nombre).slice(0, 200)], ["via", sql.NVarChar(30), x.via], ["oc", sql.VarChar(20), x.oc]]
      );
      await evento(tx, "cotizacion", c.id, c.cli, "APROBADA", `Aprobación registrada (${x.via.toLowerCase()}).`, yo);
      const despacho = await crearDespacho(tx, c, yo);
      await avisar(tx, avisoCot(c, yo, `registró tu aprobación de <b>${escapar(c.folio)}</b>`));
      return { datos: { despacho }, mio: `registraste la aprobación de <b>${escapar(c.folio)}</b> (${escapar(c.cliente)})` };
    });
  },
};

const despachosAdmin: DespachosAdmRepo = {
  async agendarDespacho(ctx, guia, x) {
    soloAdmin(ctx);
    const campos = validarAgenda(x, hoyChile());
    if (Object.keys(campos).length) return fallo(REVISA, campos);
    return delPanel(ctx, "017", async (tx, yo) => {
      const z = await cabDespacho(tx, ctx, guia);
      if (z.estado !== "prep" && z.estado !== "prog") throw new Rechazo("Este despacho ya salió: no se puede reagendar.");
      if (z.transporte === TRANSPORTE_TECNICO) throw new Rechazo("Va con el técnico: reprograma el trabajo.");
      const reagendado = z.estado === "prog";
      await tx.ejecutar(
        `UPDATE portal.despacho SET estado = 'prog', fecha = DATEADD(hour, @hora, CAST(CONVERT(date, @dia, 23) AS datetime2(0))), franja = @franja,
                transporte = @transporte, seguimiento = @seguimiento, agendado_en = SYSDATETIME(), actualizado_en = SYSDATETIME()
          WHERE id = @id`,
        [
          porId(z), ["hora", sql.Int, horaDeFranja(x.franja)], ["dia", sql.VarChar(10), x.fecha], ["franja", sql.NVarChar(60), x.franja],
          ["transporte", sql.NVarChar(40), x.transporte], ["seguimiento", sql.VarChar(20), x.transporte === "Starken" ? x.seguimiento : ""],
        ]
      );
      const dia = dmy(deTexto(x.fecha));
      await evento(tx, "despacho", z.id, z.cli, reagendado ? "REAGENDADO" : "AGENDADO", `Para el ${dia}, ${x.franja}, ${x.transporte}.`, yo);
      await avisar(tx, avisoDesp(z, yo, `${reagendado ? "reagendó" : "agendó"} el despacho <b>${escapar(z.guia)}</b> para el ${dia}`));
      return { datos: { reagendado }, mio: `${reagendado ? "reagendaste" : "agendaste"} el despacho <b>${escapar(z.guia)}</b> de ${escapar(z.cliente)} para el ${dia}` };
    });
  },

  marcarEnRuta: (ctx, guia) =>
    delPanel(ctx, "017", async (tx, yo) => {
      const z = await cabDespacho(tx, ctx, guia);
      if (z.estado !== "prog") throw new Rechazo("Solo un despacho agendado puede salir.");
      if (z.transporte === TRANSPORTE_TECNICO) throw new Rechazo("Va con el técnico: se entrega en el trabajo.");
      // Si sale otro día que el agendado (ni hoy ni mañana), la entrega pasa a hoy a la misma hora.
      await tx.ejecutar(
        `UPDATE portal.despacho SET estado = 'ruta', salio_en = SYSDATETIME(), actualizado_en = SYSDATETIME(),
                fecha = CASE WHEN DATEDIFF(day, CAST(SYSDATETIME() AS date), fecha) IN (0, 1) THEN fecha ELSE DATEADD(day, DATEDIFF(day, fecha, SYSDATETIME()), fecha) END
          WHERE id = @id`,
        [porId(z)]
      );
      await evento(tx, "despacho", z.id, z.cli, "EN_RUTA", "Salió de bodega.", yo);
      await avisar(tx, avisoDesp(z, yo, `despacho <b>${escapar(z.guia)}</b> en camino`));
      return { datos: null, mio: null };
    }),

  async registrarEntrega(ctx, guia, x) {
    soloAdmin(ctx);
    const campos = validarEntrega(x);
    if (Object.keys(campos).length) return fallo(REVISA, campos);
    return delPanel(ctx, "017", async (tx, yo) => {
      const z = await cabDespacho(tx, ctx, guia);
      if (z.estado !== "prog" && z.estado !== "ruta") throw new Rechazo("Este despacho no está por entregarse.");
      const nombre = x.nombre.trim().slice(0, 120);
      const r = rutLimpio(x.rut);
      await tx.ejecutar(
        `UPDATE portal.despacho SET estado = 'entr', entregado_en = SYSDATETIME(), fecha = SYSDATETIME(), recibio_nombre = @nombre, recibio_rut = @rut,
                conforme = NULL, actualizado_en = SYSDATETIME()
          WHERE id = @id`,
        [porId(z), ["nombre", sql.NVarChar(120), nombre], ["rut", sql.VarChar(12), `${r.slice(0, -1)}-${r.slice(-1)}`]]
      );
      // El historial no lleva el RUT.
      await evento(tx, "despacho", z.id, z.cli, "ENTREGADO", `Recibió ${nombre}.`, yo);
      await avisar(tx, avisoDesp(z, yo, `entregó el despacho <b>${escapar(z.guia)}</b>: confirma la recepción`));
      return { datos: null, mio: `registraste la entrega del despacho <b>${escapar(z.guia)}</b> (${escapar(z.cliente)})` };
    });
  },

  async resolverProblemaDespacho(ctx, guia, nota) {
    soloAdmin(ctx);
    const e = errorNota(nota);
    if (e) return fallo(e, { nota: e });
    return delPanel(ctx, "017", async (tx, yo) => {
      const z = await cabDespacho(tx, ctx, guia);
      if (z.conforme !== false || z.resuelto) throw new Rechazo("Este despacho no tiene un problema pendiente.");
      const texto = credencialesOcultas(nota.trim()).slice(0, 500);
      await tx.ejecutar(
        "UPDATE portal.despacho SET problema_resuelto_en = SYSDATETIME(), problema_nota = @nota, actualizado_en = SYSDATETIME() WHERE id = @id",
        [porId(z), ["nota", sql.NVarChar(500), texto]]
      );
      await evento(tx, "despacho", z.id, z.cli, "RESUELTO", texto, yo);
      await avisar(tx, avisoDesp(z, yo, `resolvió el problema del despacho <b>${escapar(z.guia)}</b>`));
      return { datos: null, mio: `resolviste el problema del despacho <b>${escapar(z.guia)}</b> (${escapar(z.cliente)})` };
    });
  },
};

// ── Catálogo ────────────────────────────────────────────────────────────────
const catalogo: Pick<PanelOperacionRepo, "catalogoComercial"> = {
  async catalogoComercial(ctx) {
    soloAdmin(ctx);
    const [productos, ejecutivos] = await Promise.all([
      leer(ctx, "productos", AMBITO_ADMIN, "016", [], () =>
        consultar<{ codigo: string; nombre: string; precio: number; servicio: boolean }>(AMBITO_ADMIN, "SELECT codigo, nombre, precio, servicio FROM portal.producto WHERE activo = 1 ORDER BY codigo")
      ),
      // Ejecutivos: las cuentas activas del equipo DMC que no son de técnico.
      consultar<{ nombre: string; correo: string }>(
        AMBITO_ADMIN,
        "SELECT COALESCE(NULLIF(u.nombre, N''), u.email) AS nombre, u.email AS correo FROM seguridad.usuario u WHERE u.activo = 1 AND u.tecnico_id IS NULL AND u.email <> N'' ORDER BY nombre"
      ),
    ]);
    return {
      productos: productos.map((p) => ({ codigo: p.codigo, descripcion: p.nombre, precio: num(p.precio), servicio: Boolean(p.servicio) })),
      ejecutivos,
      // El folio sale de una secuencia al crear: no se adelanta.
      siguienteFolio: null,
    };
  },
};

// ── Para otros módulos ──────────────────────────────────────────────────────

/**
 * Número del menú del portal: cotizaciones por responder + entregas por confirmar
 * (dentro del alcance de la cuenta). Nunca lanza.
 */
export async function contarComercialCliente(ctx: Contexto): Promise<number> {
  const contar = async (alias: "c" | "d", m: Migracion, texto: (donde: string) => string) => {
    const l = lectura(ctx, alias);
    if (!l) return 0;
    return leer(ctx, "contador", l.ambito, m, 0, async () => num((await consultar<{ n: number }>(l.ambito, texto(l.donde), l.params))[0]?.n ?? 0));
  };
  try {
    const [cot, desp] = await Promise.all([
      contar("c", "016", (w) => `SELECT COUNT(*) AS n FROM portal.cotizacion c ${w} AND c.estado = 'pend' AND c.vence >= CAST(SYSDATETIME() AS date)`),
      contar("d", "017", (w) => `SELECT COUNT(*) AS n FROM portal.despacho d ${w} AND d.estado = 'entr' AND d.conforme IS NULL`),
    ]);
    return cot + desp;
  } catch (err) {
    log.warn("sql.comercial.contadorCliente", { usuarioId: ctx.cuentaId, err });
    return 0;
  }
}

/** Número del menú del panel: solicitudes sin cotizar + despachos por agendar o con problema. Nunca lanza. */
export async function contarComercialAdmin(ctx: Contexto): Promise<number> {
  if (ctx.tipo !== "admin" || ctx.vistaCliente) return 0;
  const contar = (m: Migracion, texto: string) => leer(ctx, "contadorAdmin", AMBITO_ADMIN, m, 0, async () => num((await consultar<{ n: number }>(AMBITO_ADMIN, texto))[0]?.n ?? 0));
  try {
    const [sol, desp] = await Promise.all([
      contar("016", "SELECT COUNT(*) AS n FROM portal.cotizacion WHERE estado = 'sol'"),
      contar("017", "SELECT COUNT(*) AS n FROM portal.despacho WHERE estado = 'prep' OR (conforme = 0 AND problema_resuelto_en IS NULL)"),
    ]);
    return sol + desp;
  } catch (err) {
    log.warn("sql.comercial.contadorAdmin", { usuarioId: ctx.cuentaId, err });
    return 0;
  }
}

export function reposComercialSql(): { cotizaciones: Repos["cotizaciones"]; despachos: Repos["despachos"]; panel: Pick<PanelOperacionRepo, "catalogoComercial"> } {
  return {
    cotizaciones: { ...cotizacionesPortal, ...cotizacionesAdmin },
    despachos: { ...despachosPortal, ...despachosAdmin },
    panel: catalogo,
  };
}
