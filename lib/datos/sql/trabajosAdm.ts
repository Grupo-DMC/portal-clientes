import "server-only";
import sql from "mssql";
import { AMBITO_ADMIN, consultar, type Ambito, type Tx } from "@/lib/data/contexto";
import type { Parametro } from "@/lib/data/sql";
import { log } from "@/lib/log";
import type { Contexto, Resultado } from "../contratos/comun";
import type { EstadoTrabajo, OrigenTrabajo, Trabajo } from "../contratos/modulos";
import type { CambiosTrabajo, DatosTrabajoAdm, PanelOperacionRepo, Repos } from "../repos";
import { aFecha, deTexto, dmy, DIA_MS } from "../reglas/fechas";
import { credencialesOcultas } from "../reglas/texto";
import { bien, F, fallo, idNum, num, sid, soloAdmin } from "./comun";
import { hoyChile } from "./tiempo";
import { anotarCambio, avisar, escHtml, escribir, faltaObjeto, idEquipo, Rechazo } from "./tickets";

// Trabajos planificados sobre DMC_Core: una visita PROGRAMADA y activa de
// tecnico.visita más lo del portal (portal.trabajo). Aquí está la lectura que
// usan el portal (portal.ts) y el panel, las acciones de la administración y la
// lista de técnicos.
//
// La migración 015 permite escribir en tecnico.* y agrega a portal.trabajo el
// origen, la referencia, el ticket, el título y las tareas. Antes de ella la
// lectura sigue funcionando (sin esas columnas) y agendar, reprogramar y
// cancelar responden que falta aplicarla.

const RE_DIA = /^\d{4}-\d{2}-\d{2}$/;
const RE_HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
/** 07:00 a 19:00 cada 30 minutos. */
const horaDeAgenda = (h: string) => RE_HORA.test(h) && h >= "07:00" && h <= "19:00" && /:(00|30)$/.test(h);
const VIGENTES_TK = "('NUEVO', 'ASIGNADO', 'EN_ESPERA_CLIENTE', 'EN_TERRENO')";
const CON_TECNICO = "Con el técnico";
const FRANJA_TECNICO = "Lo lleva el técnico el día del trabajo";
const NO_ESTA = "Ese trabajo ya no está en la agenda.";
const SIN_CUENTA = "No reconocemos tu cuenta del equipo DMC.";

// ── Lectura (portal y panel) ────────────────────────────────────────────────
interface FilaTrabajo {
  id: string; folio: string; sucursal_id: string; cliente_id: string; fecha: string; hora: string | null;
  motivo: string; tec_id: string; tec: string; ay_id: string | null; ay: string | null;
  estado: string | null; duracion_min: number | null; pedido_fecha: string | null; pedido_motivo: string | null;
  origen: string | null; referencia: string | null; titulo: string | null; tareas: string | null; ticket: string | null;
}

async function columnasNuevas(ambito: Ambito): Promise<boolean> {
  const [f] = await consultar<{ n: number }>(ambito, `SELECT CASE WHEN COL_LENGTH('portal.trabajo', 'agendado_por') IS NULL THEN 0 ELSE 1 END AS n`);
  return num(f?.n ?? 0) === 1;
}

function consultaAgenda(donde: string, nuevas: boolean): string {
  const extra = nuevas ? "tr.origen, tr.referencia, tr.titulo, tr.tareas, tk.folio AS ticket" : "NULL AS origen, NULL AS referencia, NULL AS titulo, NULL AS tareas, NULL AS ticket";
  // El ticket solo cuenta si es de la misma sucursal que la visita (tickets.* no tiene RLS).
  const conTicket = nuevas ? "\n       LEFT JOIN tickets.ticket tk ON tk.id = tr.ticket_id AND tk.sucursal_id = v.sucursal_id AND tk.activo = 1" : "";
  return `SELECT v.id, v.folio, v.sucursal_id, v.cliente_id, ${F("v.fecha_programada")} AS fecha, CONVERT(varchar(8), v.hora_programada, 108) AS hora,
            cm.nombre AS motivo, t.id AS tec_id, t.nombre_completo AS tec, ta.id AS ay_id, ta.nombre_completo AS ay,
            tr.estado, tr.duracion_min, ${F("tr.pedido_fecha")} AS pedido_fecha, tr.pedido_motivo,
            ${extra}
       FROM tecnico.visita v
       JOIN tecnico.tecnico t ON t.id = v.tecnico_id
       LEFT JOIN tecnico.tecnico ta ON ta.id = v.tecnico_ayudante_id
       JOIN tecnico.catalogo_motivo cm ON cm.codigo = v.motivo_codigo
       LEFT JOIN portal.trabajo tr ON tr.visita_id = v.id AND tr.cliente_id = v.cliente_id${conTicket}
      ${donde}
      ORDER BY v.fecha_programada, v.hora_programada, v.id`;
}

/** Trabajos de las visitas que cumplan `donde` (cláusula WHERE sobre `v`, ya acotada por quien llama). */
export async function leerAgenda(ambito: Ambito, donde: string, params: Parametro[]): Promise<Trabajo[]> {
  let filas: FilaTrabajo[] | null = null;
  if (await columnasNuevas(ambito)) {
    try {
      filas = await consultar<FilaTrabajo>(ambito, consultaAgenda(donde, true), params);
    } catch (e) {
      if (!faltaObjeto(e)) throw e;
      log.warn("sql.trabajos.sinColumnas", { err: e });
    }
  }
  filas ??= await consultar<FilaTrabajo>(ambito, consultaAgenda(donde, false), params);
  if (!filas.length) return [];

  // Sin tareas propias, valen los trabajos de la visita.
  const sinTareas = filas.filter((f) => !f.tareas?.trim()).map((f) => Number(f.id));
  const porVisita = new Map<string, string[]>();
  if (sinTareas.length) {
    const hijas = await consultar<{ visita_id: string; nombre: string }>(
      ambito,
      `SELECT vt.visita_id, ct.nombre
         FROM tecnico.visita_trabajo vt
         JOIN tecnico.visita v ON v.id = vt.visita_id
         JOIN tecnico.catalogo_trabajo ct ON ct.codigo = vt.trabajo_codigo
        WHERE v.activo = 1 AND vt.activo = 1 AND vt.visita_id IN (SELECT CAST([value] AS bigint) FROM OPENJSON(@ids))
        ORDER BY vt.visita_id, vt.orden`,
      [["ids", sql.NVarChar(sql.MAX), JSON.stringify(sinTareas)]]
    );
    for (const h of hijas) (porVisita.get(sid(h.visita_id)) ?? porVisita.set(sid(h.visita_id), []).get(sid(h.visita_id))!).push(h.nombre);
  }

  return filas.map((f) => {
    const propias = (f.tareas ?? "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    // «prob» (visita que resuelve un problema) no existe en el portal: se muestra como del plan.
    const origen: OrigenTrabajo = f.origen === "cot" || f.origen === "tk" ? f.origen : "plan";
    const estado = (f.estado ?? "prop") as EstadoTrabajo;
    return {
      id: sid(f.id),
      clienteId: sid(f.cliente_id),
      sucursalId: sid(f.sucursal_id),
      origen,
      referencia: f.referencia || f.ticket || f.folio,
      titulo: credencialesOcultas(f.titulo || f.motivo),
      tareas: propias.length ? propias.map(credencialesOcultas) : (porVisita.get(sid(f.id)) ?? []),
      // Sin hora programada la visita es de «todo el día»: se entrega a las 00:00.
      inicio: `${f.fecha}T${f.hora ?? "00:00:00"}`,
      duracion: f.duracion_min == null ? 60 : num(f.duracion_min),
      tecnico: { id: sid(f.tec_id), nombre: f.tec },
      apoyo: f.ay_id ? { id: sid(f.ay_id), nombre: f.ay ?? "" } : null,
      estado,
      pedido: estado === "repr" && f.pedido_motivo ? { fecha: f.pedido_fecha ?? "", motivo: credencialesOcultas(f.pedido_motivo) } : null,
      ticketId: f.ticket,
    };
  });
}

/** La agenda de todos los clientes: desde hoy, salvo que pidan otro rango. */
async function listarPanel(ctx: Contexto, rango?: { desde?: string; hasta?: string }): Promise<Trabajo[]> {
  soloAdmin(ctx);
  const params: Parametro[] = [];
  let donde = "WHERE v.activo = 1 AND v.estado = 'PROGRAMADA'";
  if (rango?.desde && RE_DIA.test(rango.desde)) {
    donde += " AND v.fecha_programada >= @desde";
    params.push(["desde", sql.Date, rango.desde]);
  } else donde += " AND v.fecha_programada >= CAST(SYSDATETIME() AS date)";
  if (rango?.hasta && RE_DIA.test(rango.hasta)) {
    donde += " AND v.fecha_programada <= @hasta";
    params.push(["hasta", sql.Date, rango.hasta]);
  }
  return leerAgenda(AMBITO_ADMIN, donde, params);
}

/** Trabajos vigentes en que el cliente «pide otra fecha» (menú del panel). 0 si no se puede saber. */
export async function contarTrabajosPidenFechaSql(ctx: Contexto): Promise<number> {
  if (ctx.tipo !== "admin" || ctx.vistaCliente) return 0;
  try {
    const [f] = await consultar<{ n: number }>(
      AMBITO_ADMIN,
      `SELECT COUNT(*) AS n FROM portal.trabajo tr JOIN tecnico.visita v ON v.id = tr.visita_id
        WHERE tr.estado = 'repr' AND v.activo = 1 AND v.estado = 'PROGRAMADA' AND v.fecha_programada >= CAST(SYSDATETIME() AS date)`
    );
    return num(f?.n ?? 0);
  } catch (e) {
    log.warn("sql.trabajos.contar", { usuarioId: ctx.cuentaId, err: e });
    return 0;
  }
}

// ── Escrituras del panel ────────────────────────────────────────────────────
interface Visita { id: number; cliente: number; sucursal: number; folio: string; tecnico: number; apoyo: number | null; fecha: string; hora: string | null; motivo: string; tienda: string; nombreCliente: string }

/** La visita del trabajo, bloqueada; solo si sigue programada y activa. */
async function bloquear(tx: Tx, id: number): Promise<Visita> {
  const [f] = await tx.consultar<{ cliente: string; sucursal: string; folio: string; estado: string; tecnico: string; apoyo: string | null; fecha: string; hora: string | null; motivo: string; tienda: string; nombre_cliente: string }>(
    `SELECT v.cliente_id AS cliente, v.sucursal_id AS sucursal, v.folio, v.estado, v.tecnico_id AS tecnico, v.tecnico_ayudante_id AS apoyo,
            ${F("v.fecha_programada")} AS fecha, CONVERT(varchar(5), v.hora_programada, 108) AS hora, cm.nombre AS motivo, s.nombre AS tienda,
            COALESCE(NULLIF(c.nombre_fantasia, N''), c.razon_social) AS nombre_cliente
       FROM tecnico.visita v WITH (UPDLOCK, ROWLOCK)
       JOIN clientes.sucursal s ON s.id = v.sucursal_id
       JOIN clientes.cliente c ON c.id = v.cliente_id
       JOIN tecnico.catalogo_motivo cm ON cm.codigo = v.motivo_codigo
      WHERE v.id = @visita AND v.activo = 1`,
    [["visita", sql.BigInt, id]]
  );
  if (!f || f.estado !== "PROGRAMADA") throw new Rechazo(NO_ESTA);
  return { id, cliente: num(f.cliente), sucursal: num(f.sucursal), folio: f.folio, tecnico: num(f.tecnico), apoyo: f.apoyo === null ? null : num(f.apoyo), fecha: f.fecha, hora: f.hora, motivo: f.motivo, tienda: f.tienda, nombreCliente: f.nombre_cliente };
}

interface DelPortal { estado: EstadoTrabajo; duracion: number | null; pedidoMotivo: string | null; titulo: string | null }

/** La fila de portal.trabajo (null = nunca se tocó: «prop»). Sin la columna `titulo` antes de la 015. */
async function filaPortal(tx: Tx, visita: number, conTitulo: boolean): Promise<DelPortal | null> {
  const [f] = await tx.consultar<{ estado: string; duracion_min: number | null; pedido_motivo: string | null; titulo: string | null }>(
    `SELECT estado, duracion_min, pedido_motivo, ${conTitulo ? "titulo" : "NULL AS titulo"} FROM portal.trabajo WITH (UPDLOCK, ROWLOCK) WHERE visita_id = @visita`,
    [["visita", sql.BigInt, visita]]
  );
  return f ? { estado: f.estado as EstadoTrabajo, duracion: f.duracion_min === null ? null : num(f.duracion_min), pedidoMotivo: f.pedido_motivo, titulo: f.titulo } : null;
}

const deVisita = (v: { id: number; cliente: number }): Parametro[] => [["visita", sql.BigInt, v.id], ["cliente", sql.BigInt, v.cliente]];

/** portal.trabajo_evento exige la fila del trabajo: se crea si la visita nunca tuvo una. */
async function asegurarFila(tx: Tx, v: Visita) {
  await tx.ejecutar(`INSERT INTO portal.trabajo (visita_id, cliente_id) SELECT @visita, @cliente WHERE NOT EXISTS (SELECT 1 FROM portal.trabajo WHERE visita_id = @visita)`, deVisita(v));
}

async function anotarEvento(tx: Tx, v: { id: number; cliente: number }, tipo: "AGENDADO" | "CONFIRMADO" | "REPROGRAMADO" | "CANCELADO", texto: string, actor: string) {
  await tx.ejecutar(
    `INSERT INTO portal.trabajo_evento (visita_id, cliente_id, tipo, texto, actor) VALUES (@visita, @cliente, @tipo, @texto, @actor)`,
    [...deVisita(v), ["tipo", sql.VarChar(14), tipo], ["texto", sql.NVarChar(300), texto.slice(0, 300)], ["actor", sql.NVarChar(120), actor.slice(0, 120)]]
  );
}

async function tecnicoActivo(tx: Tx, id: number, campo: "tecnico" | "apoyo"): Promise<string> {
  const [f] = await tx.consultar<{ nombre: string }>(`SELECT nombre_completo AS nombre FROM tecnico.tecnico WHERE id = @id AND activo = 1`, [["id", sql.BigInt, id]]);
  if (!f) throw new Rechazo("Ese técnico ya no está activo.", { [campo]: "Elige otro técnico." });
  return f.nombre;
}

/** ¿Están las tablas de despachos (migración 017)? */
async function hayDespachos(tx: Tx): Promise<boolean> {
  const [f] = await tx.consultar<{ n: number }>(`SELECT CASE WHEN OBJECT_ID('portal.despacho', 'U') IS NULL OR OBJECT_ID('portal.cotizacion', 'U') IS NULL THEN 0 ELSE 1 END AS n`);
  return num(f?.n ?? 0) === 1;
}

/**
 * «Va con el técnico»: el despacho pendiente de la cotización del trabajo (o el que ya iba en esta visita)
 * toma su fecha. `folio` null = solo el que ya iba en la visita.
 */
async function despachoConTecnico(tx: Tx, o: { visita: number; cliente: number; folio: string | null; inicio: string; usuario: number; actor: string }) {
  if (!(await hayDespachos(tx))) return;
  await tx.ejecutar(
    `DECLARE @tocados TABLE (id bigint, antes varchar(4));
     UPDATE d SET estado = 'prog', fecha = CAST(@inicio AS datetime2(0)), franja = @franja, transporte = @transporte, visita_id = @visita,
            agendado_en = SYSDATETIME(), actualizado_en = SYSDATETIME()
     OUTPUT inserted.id, deleted.estado INTO @tocados
       FROM portal.despacho d
       JOIN portal.cotizacion c ON c.id = d.cotizacion_id AND c.cliente_id = d.cliente_id
      WHERE d.cliente_id = @cliente AND d.estado IN ('prep', 'prog')
        AND ((d.visita_id = @visita AND d.transporte = @transporte) OR (d.estado = 'prep' AND d.visita_id IS NULL AND c.folio = @folio));
     INSERT INTO portal.despacho_evento (despacho_id, cliente_id, tipo, texto, actor, actor_tipo, actor_id)
     SELECT id, @cliente, CASE WHEN antes = 'prog' THEN 'REAGENDADO' ELSE 'AGENDADO' END, N'Va con el técnico el día del trabajo.', @actor, 'E', @usuario FROM @tocados;`,
    [
      ["visita", sql.BigInt, o.visita], ["cliente", sql.BigInt, o.cliente], ["folio", sql.VarChar(16), o.folio], ["inicio", sql.VarChar(19), o.inicio],
      ["franja", sql.NVarChar(60), FRANJA_TECNICO], ["transporte", sql.NVarChar(40), CON_TECNICO], ["actor", sql.NVarChar(160), o.actor.slice(0, 160)], ["usuario", sql.BigInt, o.usuario],
    ]
  );
}

/** El trabajo se cancela: el despacho que iba con el técnico vuelve a preparación. */
async function despachoSinTrabajo(tx: Tx, v: Visita, usuario: number, actor: string) {
  if (!(await hayDespachos(tx))) return;
  await tx.ejecutar(
    `DECLARE @tocados TABLE (id bigint);
     UPDATE portal.despacho SET estado = 'prep', fecha = NULL, franja = N'', transporte = N'', visita_id = NULL, agendado_en = NULL, actualizado_en = SYSDATETIME()
     OUTPUT inserted.id INTO @tocados
      WHERE visita_id = @visita AND cliente_id = @cliente AND transporte = @transporte AND estado IN ('prep', 'prog');
     INSERT INTO portal.despacho_evento (despacho_id, cliente_id, tipo, texto, actor, actor_tipo, actor_id)
     SELECT id, @cliente, 'REAGENDADO', N'El trabajo se canceló: el despacho vuelve a preparación.', @actor, 'E', @usuario FROM @tocados;`,
    [...deVisita(v), ["transporte", sql.NVarChar(40), CON_TECNICO], ["actor", sql.NVarChar(160), actor.slice(0, 160)], ["usuario", sql.BigInt, usuario]]
  );
}

const diaTxt = (f: string) => dmy(deTexto(f));
const enlacePortal = (id: number) => `/portal/trabajos-planificados?id=${id}`;
const enlacePanel = (id: number | string) => `/panel/trabajos-planificados?id=${id}`;
const avisoTrabajo = (v: { id: number; cliente: number; sucursal: number; tienda: string }, evento: "trabajo" | "agenda" | "reagenda", html: string, detalle = "", ref?: string) => ({
  cliente: v.cliente, sucursal: v.sucursal, destino: "CLIENTE" as const, evento, actor: "Grupo DMC", sistema: true, html, sub: v.tienda, detalle, etiqueta: "Trabajos", enlace: enlacePortal(v.id), ref,
});

/** Motivo de la visita según el origen: el preferido si está activo; si no, otro de la lista. */
const MOTIVOS: Record<OrigenTrabajo, [string, string, string]> = {
  plan: ["VISITA_DE_CALIBRACION", "REVISION_DE_CONDICIONES_LOCA", "INSTALACION_DE_ANTENAS"],
  cot: ["INSTALACION_DE_ANTENAS", "VISITA_DE_CALIBRACION", "REVISION_DE_CONDICIONES_LOCA"],
  tk: ["REVISION_DE_CONDICIONES_LOCA", "VISITA_DE_CALIBRACION", "INSTALACION_DE_ANTENAS"],
};

async function agendar(ctx: Contexto, x: DatosTrabajoAdm): Promise<Resultado<{ id: string }>> {
  soloAdmin(ctx);
  const usuario = idEquipo(ctx);
  const cliente = idNum(x.clienteId);
  const sucursal = idNum(x.sucursalId);
  const tecnico = idNum(x.tecnico);
  const apoyo = x.apoyo && x.apoyo !== x.tecnico ? idNum(x.apoyo) : null;
  if (!usuario) return fallo(SIN_CUENTA);
  if (!cliente || !sucursal) return fallo("Elige el cliente y la tienda.", { sucursal: "Elige la tienda." });
  if (!tecnico) return fallo("Elige el técnico.", { tecnico: "Elige el técnico." });
  const [fecha, resto = ""] = String(x.inicio).split("T");
  const hora = resto.slice(0, 5);
  if (!RE_DIA.test(fecha) || fecha < hoyChile()) return fallo("Elige la fecha.", { fecha: "Elige una fecha desde hoy." });
  if (!horaDeAgenda(hora)) return fallo("Elige la hora.", { hora: "Elige la hora." });
  if (!MOTIVOS[x.origen]) return fallo("Elige el origen del trabajo.");
  const titulo = credencialesOcultas(x.titulo).slice(0, 160);
  const tareas = (x.tareas.length ? x.tareas : [titulo]).map(credencialesOcultas).join("\n").slice(0, 2000);
  const estado = x.estado === "conf" ? "conf" : "prop";
  const inicio = `${fecha}T${hora}:00`;

  const r = await escribir(AMBITO_ADMIN, 15, async (tx) => {
    await tecnicoActivo(tx, tecnico, "tecnico");
    if (apoyo) await tecnicoActivo(tx, apoyo, "apoyo");
    const [m1, m2, m3] = MOTIVOS[x.origen];
    const [motivo] = await tx.consultar<{ codigo: string }>(
      `SELECT TOP 1 codigo FROM tecnico.catalogo_motivo WHERE activo = 1 AND codigo IN (@m1, @m2, @m3)
        ORDER BY CASE codigo WHEN @m1 THEN 1 WHEN @m2 THEN 2 ELSE 3 END`,
      [["m1", sql.VarChar(40), m1], ["m2", sql.VarChar(40), m2], ["m3", sql.VarChar(40), m3]]
    );
    if (!motivo) throw new Rechazo("No hay un motivo de visita activo para este tipo de trabajo.");

    let ticket: { id: number; folio: string } | null = null;
    if (x.origen === "tk") {
      const [t] = await tx.consultar<{ id: string; folio: string }>(
        `SELECT t.id, t.folio FROM tickets.ticket t WITH (UPDLOCK, ROWLOCK)
           JOIN clientes.sucursal s ON s.id = t.sucursal_id
          WHERE t.folio = @folio AND t.activo = 1 AND t.sucursal_id = @sucursal AND s.cliente_id = @cliente AND t.estado_codigo IN ${VIGENTES_TK}`,
        [["folio", sql.VarChar(16), String(x.ticketId ?? "").slice(0, 16)], ["sucursal", sql.BigInt, sucursal], ["cliente", sql.BigInt, cliente]]
      );
      if (!t) throw new Rechazo("Ese ticket ya no está abierto en esta tienda.", { ticket: "Elige el ticket." });
      ticket = { id: num(t.id), folio: t.folio };
    }
    const cotizacion = x.origen === "cot" ? String(x.folio ?? "").slice(0, 16) : null;

    // El folio V-AAAA-NNNNN lo pone la base. El INSERT…SELECT exige que la sucursal sea del cliente.
    const [v] = await tx.consultar<{ id: string; folio: string; tienda: string; nombre_cliente: string }>(
      `DECLARE @n int, @id bigint;
       INSERT INTO tecnico.visita (cliente_id, sucursal_id, tecnico_id, tecnico_ayudante_id, motivo_codigo, fecha_programada,
              hora_programada, trabajo_solicitado, creada_en_terreno, creada_por)
       SELECT s.cliente_id, s.id, @tecnico, @apoyo, @motivo, @fecha, CAST(@hora AS time(0)), @trabajo, 0, @usuario
         FROM clientes.sucursal s
         JOIN clientes.cliente c ON c.id = s.cliente_id
        WHERE s.id = @sucursal AND s.cliente_id = @cliente AND s.activo = 1 AND c.activo = 1;
       SET @n = @@ROWCOUNT;
       SET @id = SCOPE_IDENTITY();
       SELECT v.id, v.folio, s.nombre AS tienda, COALESCE(NULLIF(c.nombre_fantasia, N''), c.razon_social) AS nombre_cliente
         FROM tecnico.visita v
         JOIN clientes.sucursal s ON s.id = v.sucursal_id
         JOIN clientes.cliente c ON c.id = v.cliente_id
        WHERE @n = 1 AND v.id = @id;`,
      [
        ["cliente", sql.BigInt, cliente], ["sucursal", sql.BigInt, sucursal], ["tecnico", sql.BigInt, tecnico], ["apoyo", sql.BigInt, apoyo],
        ["motivo", sql.VarChar(40), motivo.codigo], ["fecha", sql.Date, fecha], ["hora", sql.VarChar(5), hora],
        ["trabajo", sql.NVarChar(sql.MAX), `${titulo}\n${tareas}`], ["usuario", sql.BigInt, usuario],
      ]
    );
    if (!v) throw new Rechazo("Elige una tienda activa de ese cliente.", { sucursal: "Elige la tienda." });
    const t = { id: num(v.id), cliente, sucursal, tienda: v.tienda };
    await tx.ejecutar(
      `INSERT INTO tecnico.visita_motivo (visita_id, motivo_codigo, ambito, orden) VALUES (@visita, @motivo, 'PLAN', 1)`,
      [["visita", sql.BigInt, t.id], ["motivo", sql.VarChar(40), motivo.codigo]]
    );
    // El trigger de la visita ya dejó la fila PROGRAMADA del historial: se completa.
    await tx.ejecutar(
      `UPDATE tecnico.visita_estado_historial SET usuario_id = @usuario, motivo = N'Agendada desde el portal.', origen = 'WEB' WHERE visita_id = @visita`,
      [["visita", sql.BigInt, t.id], ["usuario", sql.BigInt, usuario]]
    );
    await tx.ejecutar(
      `INSERT INTO portal.trabajo (visita_id, cliente_id, estado, duracion_min, origen, referencia, ticket_id, titulo, tareas, agendado_por, confirmado_en)
       VALUES (@visita, @cliente, @estado, @duracion, @origen, @referencia, @ticket, @titulo, @tareas, @usuario, CASE WHEN @estado = 'conf' THEN SYSDATETIME() END)`,
      [
        ...deVisita(t), ["estado", sql.VarChar(4), estado], ["duracion", sql.SmallInt, x.duracion], ["origen", sql.VarChar(4), x.origen],
        ["referencia", sql.NVarChar(30), cotizacion ?? ticket?.folio ?? null], ["ticket", sql.BigInt, ticket?.id ?? null],
        ["titulo", sql.NVarChar(160), titulo], ["tareas", sql.NVarChar(2000), tareas], ["usuario", sql.BigInt, usuario],
      ]
    );
    await anotarEvento(tx, t, "AGENDADO", `Agendado para el ${diaTxt(fecha)} a las ${hora}${estado === "conf" ? " (coordinado con el cliente)." : "."}`, ctx.nombre);
    if (ticket) {
      await tx.ejecutar(`UPDATE tickets.ticket SET visita_id = @visita WHERE id = @ticket`, [["visita", sql.BigInt, t.id], ["ticket", sql.BigInt, ticket.id]]);
      await tx.ejecutar(
        `INSERT INTO tickets.ticket_evento (ticket_id, tipo, titulo, autor, usuario_id) VALUES (@ticket, 'est', @titulo, @autor, @usuario)`,
        [["ticket", sql.BigInt, ticket.id], ["titulo", sql.NVarChar(200), `Visita ${v.folio} agendada`], ["autor", sql.NVarChar(160), ctx.nombre.slice(0, 160)], ["usuario", sql.BigInt, usuario]]
      );
    }
    if (cotizacion) await despachoConTecnico(tx, { visita: t.id, cliente, folio: cotizacion, inicio, usuario, actor: ctx.nombre });
    await avisar(
      tx,
      estado === "prop"
        ? avisoTrabajo(t, "trabajo", `propone el <b>${diaTxt(fecha)}</b> para ${escHtml(titulo)}`, "Confírmala o pide otra fecha.", `tp:${t.id}`)
        : avisoTrabajo(t, "agenda", `agendó <b>${escHtml(titulo)}</b> para el ${diaTxt(fecha)}`)
    );
    return { id: t.id, nombreCliente: v.nombre_cliente };
  });
  if (!r.ok) return r;
  await anotarCambio(ctx, `agendaste <b>${escHtml(titulo)}</b> para ${escHtml(r.datos.nombreCliente)} el ${diaTxt(fecha)}`, enlacePanel(r.datos.id));
  return bien({ id: sid(r.datos.id) });
}

async function confirmar(ctx: Contexto, id: string): Promise<Resultado> {
  soloAdmin(ctx);
  const visita = idNum(id);
  if (!visita) return fallo(NO_ESTA);
  // Solo toca portal.trabajo, que se puede escribir desde la migración 008.
  const r = await escribir(AMBITO_ADMIN, 8, async (tx) => {
    const v = await bloquear(tx, visita);
    const fila = await filaPortal(tx, visita, false);
    if (fila?.estado === "conf") throw new Rechazo("Ese trabajo ya está confirmado.");
    if (fila?.estado === "repr") throw new Rechazo("El cliente pidió otra fecha: propón una antes de confirmar.");
    await asegurarFila(tx, v);
    await tx.ejecutar(
      `UPDATE portal.trabajo SET estado = 'conf', confirmado_en = SYSDATETIME(), confirmado_por = NULL, actualizado_en = SYSDATETIME() WHERE visita_id = @visita AND cliente_id = @cliente`,
      deVisita(v)
    );
    await anotarEvento(tx, v, "CONFIRMADO", "Marcado como confirmado por Grupo DMC.", ctx.nombre);
  });
  return r.ok ? bien(null) : r;
}

async function reprogramar(ctx: Contexto, id: string, c: CambiosTrabajo): Promise<Resultado<{ aviso: string }>> {
  soloAdmin(ctx);
  const usuario = idEquipo(ctx);
  const visita = idNum(id);
  const tecnico = idNum(c.tecnico);
  const apoyo = c.apoyo && c.apoyo !== c.tecnico ? idNum(c.apoyo) : null;
  if (!usuario) return fallo(SIN_CUENTA);
  if (!visita) return fallo(NO_ESTA);
  if (!tecnico) return fallo("Elige el técnico.", { tecnico: "Elige el técnico." });
  if (!RE_DIA.test(c.fecha)) return fallo("Elige la fecha.", { fecha: "Elige la fecha." });
  if (!RE_HORA.test(c.hora)) return fallo("Elige la hora.", { hora: "Elige la hora." });
  const hoy = hoyChile();
  const maximo = aFecha(new Date(+deTexto(hoy) + 180 * DIA_MS));

  let cambio = "";
  const r = await escribir(AMBITO_ADMIN, 15, async (tx) => {
    const v = await bloquear(tx, visita);
    const fila = await filaPortal(tx, visita, true);
    const estado: EstadoTrabajo = fila?.estado ?? "prop";
    const duracion = fila?.duracion ?? 60;
    const horaAntes = v.hora ?? "00:00";
    const cambioFecha = c.fecha !== v.fecha || c.hora !== horaAntes;
    const igual = !cambioFecha && tecnico === v.tecnico && apoyo === v.apoyo && c.duracion === duracion && c.coordinado === (estado === "conf");
    if (igual) return { aviso: "Sin cambios" };
    if (c.fecha !== v.fecha && (c.fecha < hoy || c.fecha > maximo)) throw new Rechazo("Elige una fecha desde hoy.", { fecha: "Elige una fecha desde hoy y hasta 180 días más." });
    if (c.hora !== horaAntes && !horaDeAgenda(c.hora)) throw new Rechazo("Elige la hora.", { hora: "Elige una hora entre 07:00 y 19:00." });
    if (tecnico !== v.tecnico) {
      const [e] = await tx.consultar<{ n: number }>(`SELECT COUNT(*) AS n FROM tecnico.visita_ejecucion WHERE visita_id = @visita`, [["visita", sql.BigInt, visita]]);
      if (num(e?.n ?? 0) > 0) throw new Rechazo("El técnico ya registró esta visita: el cambio de técnico se hace en el sistema de técnicos.", { tecnico: "No se puede cambiar desde aquí." });
      await tecnicoActivo(tx, tecnico, "tecnico");
    }
    if (apoyo && apoyo !== v.apoyo) await tecnicoActivo(tx, apoyo, "apoyo");
    // «00:00» sin cambios en una visita sin hora: sigue sin hora.
    const hora = v.hora === null && c.hora === "00:00" ? null : c.hora;

    if (cambioFecha) {
      await tx.ejecutar(
        `INSERT INTO tecnico.reagendamiento (visita_id, fecha_anterior, hora_anterior, fecha_nueva, hora_nueva, motivo, origen, usuario_id)
         VALUES (@visita, @fechaAntes, CAST(@horaAntes AS time(0)), @fecha, CAST(@hora AS time(0)), @motivo, 'WEB', @usuario)`,
        [
          ["visita", sql.BigInt, visita], ["fechaAntes", sql.Date, v.fecha], ["horaAntes", sql.VarChar(5), v.hora], ["fecha", sql.Date, c.fecha], ["hora", sql.VarChar(5), hora],
          ["motivo", sql.NVarChar(400), fila?.pedidoMotivo ? `Pedido del cliente: ${fila.pedidoMotivo}`.slice(0, 400) : "Reprogramada desde el portal."], ["usuario", sql.BigInt, usuario],
        ]
      );
    }
    await tx.ejecutar(
      `UPDATE tecnico.visita SET tecnico_id = @tecnico, tecnico_ayudante_id = @apoyo, fecha_programada = @fecha, hora_programada = CAST(@hora AS time(0)),
              fecha_hasta = CASE WHEN @cambioFecha = 1 THEN NULL ELSE fecha_hasta END
        WHERE id = @visita`,
      [["visita", sql.BigInt, visita], ["tecnico", sql.BigInt, tecnico], ["apoyo", sql.BigInt, apoyo], ["fecha", sql.Date, c.fecha], ["hora", sql.VarChar(5), hora], ["cambioFecha", sql.Bit, cambioFecha]]
    );
    // El estado no cambia, así que el trigger no anota: la fila del historial va a mano.
    await tx.ejecutar(
      `INSERT INTO tecnico.visita_estado_historial (visita_id, estado, motivo, origen, usuario_id) VALUES (@visita, 'PROGRAMADA', N'Reprogramada desde el portal.', 'WEB', @usuario)`,
      [["visita", sql.BigInt, visita], ["usuario", sql.BigInt, usuario]]
    );
    const eraRepr = estado === "repr";
    const nuevo: EstadoTrabajo = c.coordinado ? "conf" : cambioFecha || eraRepr ? "prop" : estado;
    await asegurarFila(tx, v);
    // Confirmación: se pone al quedar coordinado, se limpia al volver a proponer y, si nada de eso pasa, se conserva.
    await tx.ejecutar(
      `UPDATE portal.trabajo SET estado = @estado, duracion_min = @duracion, actualizado_en = SYSDATETIME(),
              confirmado_en = CASE WHEN @estado <> 'conf' THEN NULL WHEN @nueva = 1 THEN SYSDATETIME() ELSE confirmado_en END,
              confirmado_por = CASE WHEN @estado <> 'conf' OR @nueva = 1 THEN NULL ELSE confirmado_por END,
              pedido_fecha = NULL, pedido_motivo = NULL, pedido_en = NULL, pedido_por = NULL
        WHERE visita_id = @visita AND cliente_id = @cliente`,
      [...deVisita(v), ["estado", sql.VarChar(4), nuevo], ["duracion", sql.SmallInt, c.duracion], ["nueva", sql.Bit, cambioFecha || estado !== "conf"]]
    );
    await anotarEvento(tx, v, "REPROGRAMADO", cambioFecha ? `Del ${diaTxt(v.fecha)} al ${diaTxt(c.fecha)} a las ${c.hora}.` : "Cambios de técnico, duración o confirmación.", ctx.nombre);
    if (cambioFecha) await despachoConTecnico(tx, { visita, cliente: v.cliente, folio: null, inicio: `${c.fecha}T${hora ?? "00:00"}:00`, usuario, actor: ctx.nombre });
    const titulo = fila?.titulo || v.motivo;
    if (cambioFecha || eraRepr) {
      await avisar(tx, avisoTrabajo(v, "reagenda", `${nuevo === "prop" ? "propone" : "reprogramó"} <b>${escHtml(titulo)}</b> para el ${diaTxt(c.fecha)}`, nuevo === "prop" ? "Confírmala o pide otra fecha." : ""));
      cambio = `${eraRepr ? "propusiste otra fecha para" : "reprogramaste"} <b>${escHtml(titulo)}</b> (${escHtml(v.nombreCliente)}) para el ${diaTxt(c.fecha)}`;
    }
    const aviso = nuevo === "conf" && (cambioFecha || eraRepr) ? "Trabajo reprogramado" : eraRepr ? "Fecha propuesta al cliente" : cambioFecha ? "Nueva fecha propuesta al cliente" : "Cambios guardados";
    return { aviso };
  });
  if (r.ok && cambio) await anotarCambio(ctx, cambio, enlacePanel(visita));
  return r;
}

async function cancelar(ctx: Contexto, id: string): Promise<Resultado> {
  soloAdmin(ctx);
  const usuario = idEquipo(ctx);
  const visita = idNum(id);
  if (!usuario) return fallo(SIN_CUENTA);
  if (!visita) return fallo(NO_ESTA);
  let cambio = "";
  const r = await escribir(AMBITO_ADMIN, 15, async (tx) => {
    const v = await bloquear(tx, visita);
    const fila = await filaPortal(tx, visita, true);
    const titulo = fila?.titulo || v.motivo;
    const q: Parametro[] = [["visita", sql.BigInt, visita], ["usuario", sql.BigInt, usuario]];
    // Réplica de la cancelación de sys_tecnicos: estado, historial y cierre de la ejecución abierta.
    await tx.ejecutar(
      `DECLARE @antes bigint = (SELECT ISNULL(MAX(id), 0) FROM tecnico.visita_estado_historial WHERE visita_id = @visita);
       UPDATE tecnico.visita SET estado = 'CANCELADA_ADMIN' WHERE id = @visita;
       UPDATE tecnico.visita_estado_historial SET motivo = N'Cancelada desde el portal.', origen = 'WEB', usuario_id = @usuario WHERE visita_id = @visita AND id > @antes;
       IF @@ROWCOUNT = 0
         INSERT INTO tecnico.visita_estado_historial (visita_id, estado, motivo, origen, usuario_id) VALUES (@visita, 'CANCELADA_ADMIN', N'Cancelada desde el portal.', 'WEB', @usuario);
       UPDATE tecnico.visita_ejecucion SET hora_termino = SYSDATETIME() WHERE visita_id = @visita AND hora_termino IS NULL;`,
      q
    );
    // Los problemas que esta visita iba a resolver, y no tienen otra vigente, vuelven a quedar abiertos.
    await tx.ejecutar(
      `DECLARE @sueltos TABLE (id bigint);
       UPDATE p SET estado = 'ABIERTO', resuelto_en = NULL
       OUTPUT inserted.id INTO @sueltos
         FROM tecnico.problema p
         JOIN tecnico.problema_visita_resolucion r ON r.problema_id = p.id AND r.visita_id = @visita AND r.resultado IS NULL
        WHERE p.estado = 'AGENDADO'
          AND NOT EXISTS (SELECT 1 FROM tecnico.problema_visita_resolucion o JOIN tecnico.visita ov ON ov.id = o.visita_id
                           WHERE o.problema_id = p.id AND o.visita_id <> @visita AND o.resultado IS NULL AND ov.activo = 1
                             AND ov.estado IN ('PROGRAMADA', 'EN_CURSO', 'REAGENDADA', 'PENDIENTE'));
       INSERT INTO tecnico.problema_historial (problema_id, campo, valor_anterior, valor_nuevo, motivo, usuario_id)
       SELECT id, 'ESTADO', 'AGENDADO', 'ABIERTO', @motivo, @usuario FROM @sueltos;`,
      [...q, ["motivo", sql.NVarChar(300), `La visita ${v.folio} que iba a resolverlo ya no va.`]]
    );
    await asegurarFila(tx, v);
    await tx.ejecutar(`UPDATE portal.trabajo SET actualizado_en = SYSDATETIME() WHERE visita_id = @visita AND cliente_id = @cliente`, deVisita(v));
    await anotarEvento(tx, v, "CANCELADO", "Cancelado por Grupo DMC.", ctx.nombre);
    await tx.ejecutar(
      `INSERT INTO tickets.ticket_evento (ticket_id, tipo, titulo, autor, usuario_id)
       SELECT t.id, 'est', @titulo, @autor, @usuario FROM tickets.ticket t WHERE t.visita_id = @visita AND t.activo = 1`,
      [...q, ["titulo", sql.NVarChar(200), `Visita ${v.folio} cancelada`], ["autor", sql.NVarChar(160), ctx.nombre.slice(0, 160)]]
    );
    await despachoSinTrabajo(tx, v, usuario, ctx.nombre);
    await avisar(tx, avisoTrabajo(v, "reagenda", `canceló <b>${escHtml(titulo)}</b> del ${diaTxt(v.fecha)}`));
    cambio = `cancelaste <b>${escHtml(titulo)}</b> de ${escHtml(v.nombreCliente)}`;
  });
  if (!r.ok) return r;
  await anotarCambio(ctx, cambio, "/panel/trabajos-planificados");
  return bien(null);
}

export function reposTrabajosAdmSql(base: Repos["trabajos"]): { trabajos: Repos["trabajos"]; panel: Pick<PanelOperacionRepo, "tecnicos"> } {
  return {
    trabajos: {
      ...base,
      listarTrabajos: (ctx, rango) => (ctx.tipo === "admin" && !ctx.vistaCliente ? listarPanel(ctx, rango) : base.listarTrabajos(ctx, rango)),
      agendarTrabajo: agendar,
      marcarConfirmado: confirmar,
      reprogramarTrabajo: reprogramar,
      cancelarTrabajo: cancelar,
    },
    panel: {
      async tecnicos(ctx) {
        soloAdmin(ctx);
        const filas = await consultar<{ id: string; nombre: string }>(AMBITO_ADMIN, `SELECT id, nombre_completo AS nombre FROM tecnico.tecnico WHERE activo = 1 ORDER BY nombre_completo`);
        return filas.map((f) => ({ id: sid(f.id), nombre: f.nombre }));
      },
    },
  };
}
