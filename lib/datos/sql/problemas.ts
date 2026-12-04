import "server-only";
import sql from "mssql";
import { AMBITO_ADMIN, consultar, enTransaccion, type Tx } from "@/lib/data/contexto";
import type { Parametro } from "@/lib/data/sql";
import { log } from "@/lib/log";
import type { Contexto, Resultado } from "../contratos/comun";
import type { EstadoProblema, Problema } from "../contratos/modulos";
import type { ProblemasRepo } from "../repos";
import { credencialesOcultas } from "../reglas/texto";
import { bien, FH, fallo, idNum, num, sid, soloAdmin } from "./comun";
import { reposNotificacionesSql } from "./notificaciones";
import { hoyChile } from "./tiempo";
import { idEquipo } from "./visitasAdm";

// «Tiendas con problemas» sobre DMC_Core. La lectura usa tecnico.problema (y sus
// ítems, historial, visitas de resolución y catálogos), que ya se puede leer. Las
// escrituras siguen las reglas de sys_tecnicos y necesitan la migración 015:
// antes de aplicarla responden un fallo claro, nunca lanzan.

const A_CONTRATO: Record<string, EstadoProblema> = { ABIERTO: "abierto", AGENDADO: "agendado", PENDIENTE: "repuesto", RESUELTO: "resuelto" };
const A_BASE: Record<EstadoProblema, string> = { abierto: "ABIERTO", agendado: "AGENDADO", repuesto: "PENDIENTE", resuelto: "RESUELTO" };
const ETIQUETA: Record<string, string> = { ABIERTO: "Abierto", AGENDADO: "Agendado", PENDIENTE: "Espera repuesto", RESUELTO: "Resuelto" };

const FALTA_015 = "Falta aplicar la migración 015 en la base de datos: hasta entonces este cambio se hace en el sistema de técnicos.";
const NO_ESTA = "No encontramos ese problema.";

/** Motivo de la visita que resuelve un problema: el primero que siga activo en el catálogo. */
const MOTIVOS_RESOLUCION = ["REVISION_DE_CONDICIONES_LOCA", "VISITA_DE_CALIBRACION"];
const HORA_AGENDA = "09:00";

/** Un rechazo a mitad de la transacción: deshace lo escrito y llega como mensaje. */
class Rechazo extends Error {}

/** Objeto o columna inexistente, o permiso denegado: lo que pasa cuando falta una migración. */
function faltaObjetoOPermiso(err: unknown): boolean {
  const e = err as { number?: number; originalError?: { info?: { number?: number } } };
  return [207, 208, 229, 230, 2812].includes(e?.number ?? e?.originalError?.info?.number ?? 0);
}

async function hay015(): Promise<boolean> {
  const [f] = await consultar<{ n: number }>(AMBITO_ADMIN, `SELECT COUNT(*) AS n FROM portal.schema_version WHERE version = 15`);
  return num(f?.n ?? 0) > 0;
}

/** Corre una escritura sobre tecnico.*: sin la 015 o con un rechazo propio, responde un fallo; lo demás sigue su curso. */
async function escribir<T>(fn: () => Promise<Resultado<T>>): Promise<Resultado<T>> {
  try {
    if (!(await hay015())) return fallo(FALTA_015);
    return await fn();
  } catch (err) {
    if (err instanceof Rechazo) return fallo(err.message);
    if (faltaObjetoOPermiso(err)) {
      log.warn("sql.problemas.sin_permiso", { err });
      return fallo(FALTA_015);
    }
    throw err;
  }
}

/** «Mis cambios» de la campana: accesorio, nunca tumba la acción ya guardada. */
async function anotar(ctx: Contexto, html: string, enlace: string) {
  try {
    await reposNotificacionesSql().registrarCambio(ctx, html, enlace);
  } catch (err) {
    log.warn("sql.problemas.mis_cambios", { usuarioId: ctx.cuentaId, err });
  }
}
const esc = (s: string) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

// ── Lectura ─────────────────────────────────────────────────────────────────
interface Fila {
  id: string; cliente_id: string; sucursal_id: string; tipo: string; estado: string; descripcion: string | null;
  folio: string; creado: string; resuelto: string | null; en_panel: boolean; tec_id: string; tec: string;
}
interface FilaHistorial { problema_id: string; campo: string; antes: string; despues: string; motivo: string | null; usuario_id: string | null; por: string | null; en: string }
interface FilaResolucion { problema_id: string; folio: string; usuario_id: string | null; por: string | null; resultado: string | null; creado: string; respondido: string | null }

const DE_VISITA_ACTIVA = `JOIN tecnico.problema p ON p.id = x.problema_id JOIN tecnico.visita v ON v.id = p.visita_id AND v.activo = 1`;
const QUIEN = (col: string) => `LEFT JOIN seguridad.usuario u ON u.id = ${col} LEFT JOIN tecnico.tecnico tu ON tu.id = u.tecnico_id`;
const NOMBRE_QUIEN = "COALESCE(tu.nombre_completo, u.nombre, u.email)";

async function listar(ctx: Contexto): Promise<Problema[]> {
  const [filas, items, historial, resoluciones, tipos] = await Promise.all([
    consultar<Fila>(
      AMBITO_ADMIN,
      `SELECT p.id, v.cliente_id, v.sucursal_id, cp.nombre AS tipo, p.estado, p.descripcion, v.folio,
              ${FH("p.creado_en")} AS creado, ${FH("p.resuelto_en")} AS resuelto, p.registrado_en_panel AS en_panel,
              t.id AS tec_id, t.nombre_completo AS tec
         FROM tecnico.problema p
         JOIN tecnico.visita v ON v.id = p.visita_id AND v.activo = 1
         JOIN tecnico.catalogo_problema cp ON cp.codigo = p.tipo_codigo
         JOIN tecnico.tecnico t ON t.id = v.tecnico_id
        ORDER BY p.creado_en DESC, p.id DESC`
    ),
    consultar<{ problema_id: string; etiqueta: string; cantidad: number }>(
      AMBITO_ADMIN,
      `SELECT x.problema_id, x.etiqueta, x.cantidad FROM tecnico.problema_item x ${DE_VISITA_ACTIVA} ORDER BY x.id`
    ),
    consultar<FilaHistorial>(
      AMBITO_ADMIN,
      `SELECT x.problema_id, x.campo, x.valor_anterior AS antes, x.valor_nuevo AS despues, x.motivo, x.usuario_id,
              ${NOMBRE_QUIEN} AS por, ${FH("x.ocurrido_en")} AS en
         FROM tecnico.problema_historial x ${DE_VISITA_ACTIVA}
         ${QUIEN("x.usuario_id")}
        ORDER BY x.ocurrido_en, x.id`
    ),
    consultar<FilaResolucion>(
      AMBITO_ADMIN,
      `SELECT x.problema_id, vr.folio, x.agendado_por AS usuario_id, ${NOMBRE_QUIEN} AS por, x.resultado,
              ${FH("x.creado_en")} AS creado, ${FH("x.respondido_en")} AS respondido
         FROM tecnico.problema_visita_resolucion x ${DE_VISITA_ACTIVA}
         JOIN tecnico.visita vr ON vr.id = x.visita_id AND vr.activo = 1
         ${QUIEN("x.agendado_por")}
        ORDER BY x.creado_en, x.id`
    ),
    consultar<{ codigo: string; nombre: string }>(AMBITO_ADMIN, `SELECT codigo, nombre FROM tecnico.catalogo_problema`),
  ]);

  const agrupar = <T extends { problema_id: string }>(l: T[]) => {
    const m = new Map<string, T[]>();
    for (const x of l) (m.get(sid(x.problema_id)) ?? m.set(sid(x.problema_id), []).get(sid(x.problema_id))!).push(x);
    return m;
  };
  const it = agrupar(items);
  const hi = agrupar(historial);
  const re = agrupar(resoluciones);
  const nombreTipo = new Map(tipos.map((t) => [t.codigo, t.nombre]));
  const yo = idEquipo(ctx);
  const quien = (usuarioId: string | null, por: string | null) => (usuarioId != null && yo != null && num(usuarioId) === yo ? "Tú" : (por ?? "Grupo DMC"));

  return filas.map((f): Problema => {
    const id = sid(f.id);
    const mios = it.get(id) ?? [];
    const cambios = hi.get(id) ?? [];
    const bitacora: Problema["bitacora"] = [
      f.en_panel
        ? { fecha: f.creado, quien: "Grupo DMC", texto: `Se anotó desde coordinación en la visita ${f.folio}` }
        : { fecha: f.creado, quien: f.tec, texto: `Lo registró en la visita ${f.folio}` },
    ];
    for (const h of cambios) {
      const base =
        h.campo === "TIPO"
          ? `Cambió el tipo de «${nombreTipo.get(h.antes) ?? h.antes}» a «${nombreTipo.get(h.despues) ?? h.despues}»`
          : `Cambió el estado de «${ETIQUETA[h.antes] ?? h.antes}» a «${ETIQUETA[h.despues] ?? h.despues}»`;
      bitacora.push({ fecha: h.en, quien: quien(h.usuario_id, h.por), texto: h.motivo?.trim() ? `${base}. ${credencialesOcultas(h.motivo.trim())}` : base });
    }
    // Las visitas de resolución que el historial no menciona (las respuestas del técnico, sobre todo).
    const mencionada = (folio: string, estado?: string) => cambios.some((h) => h.motivo?.includes(folio) && (!estado || h.despues === estado));
    for (const r of re.get(id) ?? []) {
      if (!mencionada(r.folio)) bitacora.push({ fecha: r.creado, quien: quien(r.usuario_id, r.por), texto: `Se agendó la visita ${r.folio} para resolverlo` });
      if (r.resultado && r.respondido && !mencionada(r.folio, "RESUELTO"))
        bitacora.push({ fecha: r.respondido, quien: "Grupo DMC", texto: `En la visita ${r.folio} ${r.resultado === "RESUELTO" ? "quedó resuelto" : "no quedó resuelto"}` });
    }
    return {
      id,
      clienteId: sid(f.cliente_id),
      sucursalId: sid(f.sucursal_id),
      tipo: f.tipo,
      componente: mios.map((i) => i.etiqueta).join(", "),
      cantidad: mios.reduce((a, i) => a + num(i.cantidad), 0),
      nota: credencialesOcultas(f.descripcion ?? ""),
      folio: f.folio,
      fecha: f.creado,
      resueltoEn: f.resuelto,
      estado: A_CONTRATO[f.estado] ?? "abierto",
      tecnico: { id: sid(f.tec_id), nombre: f.tec },
      bitacora: bitacora.sort((a, b) => a.fecha.localeCompare(b.fecha)),
    };
  });
}

// ── Escritura ───────────────────────────────────────────────────────────────
interface Actual { estado: string; tipo_codigo: string; tipo: string; descripcion: string | null; cliente_id: string; sucursal_id: string; sucursal: string; tecnico_id: string; tecnico_activo: boolean; folio: string }

/** El problema bloqueado hasta el final de la transacción. */
async function bloquear(tx: Tx, id: number): Promise<Actual> {
  const [p] = await tx.consultar<Actual>(
    `SELECT p.estado, p.tipo_codigo, cp.nombre AS tipo, p.descripcion, v.cliente_id, v.sucursal_id, s.nombre AS sucursal,
            v.tecnico_id, t.activo AS tecnico_activo, v.folio
       FROM tecnico.problema p WITH (UPDLOCK, ROWLOCK)
       JOIN tecnico.visita v ON v.id = p.visita_id
       JOIN clientes.sucursal s ON s.id = v.sucursal_id
       JOIN tecnico.tecnico t ON t.id = v.tecnico_id
       JOIN tecnico.catalogo_problema cp ON cp.codigo = p.tipo_codigo
      WHERE p.id = @id AND v.activo = 1`,
    [["id", sql.BigInt, id]]
  );
  if (!p) throw new Rechazo(NO_ESTA);
  return p;
}

/** El problema, siempre filtrado por el cliente de su visita en la propia sentencia. */
const DEL_CLIENTE = `FROM tecnico.problema p JOIN tecnico.visita v ON v.id = p.visita_id WHERE p.id = @id AND v.cliente_id = @cliente AND v.activo = 1`;

async function historial(tx: Tx, params: Parametro[], campo: "ESTADO" | "TIPO", antes: string, despues: string, motivo: string | null) {
  await tx.ejecutar(
    `INSERT INTO tecnico.problema_historial (problema_id, campo, valor_anterior, valor_nuevo, motivo, usuario_id)
     SELECT p.id, @campo, @antes, @despues, @motivo, @usuario ${DEL_CLIENTE}`,
    [...params, ["campo", sql.VarChar(20), campo], ["antes", sql.NVarChar(40), antes], ["despues", sql.NVarChar(40), despues], ["motivo", sql.NVarChar(sql.MAX), motivo]]
  );
}

async function actualizar(ctx: Contexto, id: string, cambios: { estado?: EstadoProblema; tipo?: string }): Promise<Resultado<{ cambios: boolean }>> {
  const pid = idNum(id);
  if (!pid) return fallo(NO_ESTA);
  const estadoPedido = cambios.estado ? A_BASE[cambios.estado] : undefined;
  if (cambios.estado && !estadoPedido) return fallo("Elige un estado de la lista.");
  const usuario = idEquipo(ctx);

  return escribir<{ cambios: boolean }>(async () => {
    const r = await enTransaccion(AMBITO_ADMIN, async (tx) => {
      const p = await bloquear(tx, pid);
      const estado = estadoPedido ?? p.estado;
      let tipo = p.tipo_codigo;
      let tipoNombre = p.tipo;
      if (cambios.tipo && cambios.tipo !== p.tipo) {
        // Solo se puede elegir un tipo vigente del catálogo.
        const [t] = await tx.consultar<{ codigo: string; nombre: string }>(
          `SELECT TOP 1 codigo, nombre FROM tecnico.catalogo_problema WHERE activo = 1 AND nombre = @nombre`,
          [["nombre", sql.NVarChar(80), cambios.tipo.slice(0, 80)]]
        );
        if (!t) throw new Rechazo("Elige un tipo de la lista.");
        tipo = t.codigo;
        tipoNombre = t.nombre;
      }
      const cambiaEstado = estado !== p.estado;
      const cambiaTipo = tipo !== p.tipo_codigo;
      if (!cambiaEstado && !cambiaTipo) return null;
      if (tipo === "OTRO" && !p.descripcion?.trim()) throw new Rechazo("El tipo «Otro» necesita una descripción, y este problema no tiene.");

      const params: Parametro[] = [["id", sql.BigInt, pid], ["cliente", sql.BigInt, Number(p.cliente_id)], ["usuario", sql.BigInt, usuario]];
      const n = await tx.ejecutar(
        `UPDATE p SET estado = @estado, tipo_codigo = @tipo,
                resuelto_en = CASE WHEN @estado = 'RESUELTO' THEN COALESCE(p.resuelto_en, SYSDATETIME()) END
           ${DEL_CLIENTE}`,
        [...params, ["estado", sql.VarChar(10), estado], ["tipo", sql.VarChar(40), tipo]]
      );
      if (!n.filas) throw new Rechazo(NO_ESTA);
      if (cambiaEstado) await historial(tx, params, "ESTADO", p.estado, estado, null);
      if (cambiaTipo) await historial(tx, params, "TIPO", p.tipo_codigo, tipo, null);
      const que = [cambiaTipo ? `el tipo a «${tipoNombre}»` : "", cambiaEstado ? `el estado a «${ETIQUETA[estado]}»` : ""].filter(Boolean).join(" y ");
      return { que, sucursal: p.sucursal };
    });
    if (!r) return bien({ cambios: false });
    await anotar(ctx, `cambiaste ${esc(r.que)} de un problema en <b>${esc(r.sucursal)}</b>`, `/panel/problemas?id=${pid}`);
    return bien({ cambios: true });
  });
}

/** Hoy en Chile más `dias`, como «AAAA-MM-DD». */
function enDias(dias: number): string {
  const [y, m, d] = hoyChile().split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + dias)).toISOString().slice(0, 10);
}

async function agendar(ctx: Contexto, id: string): Promise<Resultado<{ folio: string; fecha: string }>> {
  const pid = idNum(id);
  if (!pid) return fallo(NO_ESTA);
  const usuario = idEquipo(ctx);

  return escribir(async () => {
    const r = await enTransaccion(AMBITO_ADMIN, async (tx) => {
      const p = await bloquear(tx, pid);
      if (p.estado === "RESUELTO") throw new Rechazo("Ese problema ya está resuelto.");
      const [ya] = await tx.consultar<{ folio: string }>(
        `SELECT TOP 1 vr.folio FROM tecnico.problema_visita_resolucion x JOIN tecnico.visita vr ON vr.id = x.visita_id
          WHERE x.problema_id = @id AND x.resultado IS NULL AND vr.activo = 1 AND vr.estado IN ('PROGRAMADA', 'EN_CURSO', 'REAGENDADA', 'PENDIENTE')`,
        [["id", sql.BigInt, pid]]
      );
      if (ya) throw new Rechazo(`Ya tiene la visita ${ya.folio} agendada para resolverlo.`);
      if (!p.tecnico_activo) throw new Rechazo("El técnico que lo registró ya no está activo. Agenda la visita desde el sistema de técnicos.");
      const motivos = await tx.consultar<{ codigo: string }>(`SELECT codigo FROM tecnico.catalogo_motivo WHERE activo = 1`);
      const motivo = MOTIVOS_RESOLUCION.find((m) => motivos.some((x) => x.codigo === m));
      if (!motivo) throw new Rechazo("No hay un motivo de visita vigente para agendar la revisión.");

      const fecha = enDias(2);
      const nota = credencialesOcultas(p.descripcion?.trim() ?? "");
      const trabajo = `Resolver problema levantado en ${p.folio}: ${p.tipo}.${nota ? ` El técnico anotó: "${nota}".` : ""}`;
      const cliente = Number(p.cliente_id);
      // El folio lo pone la base. INSERT y SCOPE_IDENTITY() van en el mismo lote.
      const [v] = await tx.consultar<{ id: string; folio: string }>(
        `INSERT INTO tecnico.visita (cliente_id, sucursal_id, tecnico_id, motivo_codigo, fecha_programada, hora_programada, trabajo_solicitado, problema_origen_id, creada_en_terreno, creada_por)
         SELECT s.cliente_id, s.id, @tecnico, @motivo, @fecha, @hora, @trabajo, @id, 0, @usuario
           FROM clientes.sucursal s WHERE s.id = @sucursal AND s.cliente_id = @cliente;
         SELECT id, folio FROM tecnico.visita WHERE id = SCOPE_IDENTITY();`,
        [
          ["tecnico", sql.BigInt, Number(p.tecnico_id)], ["motivo", sql.VarChar(40), motivo], ["fecha", sql.VarChar(10), fecha], ["hora", sql.VarChar(5), HORA_AGENDA],
          ["trabajo", sql.NVarChar(sql.MAX), trabajo], ["id", sql.BigInt, pid], ["usuario", sql.BigInt, usuario],
          ["sucursal", sql.BigInt, Number(p.sucursal_id)], ["cliente", sql.BigInt, cliente],
        ]
      );
      if (!v) throw new Rechazo("No pudimos crear la visita para esa sucursal.");

      const params: Parametro[] = [["id", sql.BigInt, pid], ["visita", sql.BigInt, Number(v.id)], ["cliente", sql.BigInt, cliente], ["usuario", sql.BigInt, usuario]];
      const deLaVisita = "FROM tecnico.visita v WHERE v.id = @visita AND v.cliente_id = @cliente";
      await tx.ejecutar(`INSERT INTO tecnico.visita_motivo (visita_id, motivo_codigo, ambito, orden) SELECT v.id, v.motivo_codigo, 'PLAN', 1 ${deLaVisita}`, params);
      // El trigger de la visita ya dejó la fila PROGRAMADA del historial: se completa.
      await tx.ejecutar(
        `UPDATE h SET usuario_id = @usuario, motivo = N'Agendada desde el portal.', origen = 'WEB'
           FROM tecnico.visita_estado_historial h JOIN tecnico.visita v ON v.id = h.visita_id
          WHERE h.visita_id = @visita AND v.cliente_id = @cliente`,
        params
      );
      await tx.ejecutar(
        `INSERT INTO tecnico.problema_visita_resolucion (problema_id, visita_id, agendado_por)
         SELECT @id, v.id, @usuario ${deLaVisita}
            AND NOT EXISTS (SELECT 1 FROM tecnico.problema_visita_resolucion x WHERE x.problema_id = @id AND x.visita_id = @visita)`,
        params
      );
      if (p.estado !== "AGENDADO") {
        await tx.ejecutar(`UPDATE p SET estado = 'AGENDADO', resuelto_en = NULL ${DEL_CLIENTE}`, params);
        await historial(tx, params, "ESTADO", p.estado, "AGENDADO", `Visita ${v.folio} agendada para resolverlo.`);
      }
      const pt: Parametro[] = [...params, ["titulo", sql.NVarChar(160), `Revisión de problema: ${p.tipo}`.slice(0, 160)], ["actor", sql.NVarChar(120), ctx.nombre.slice(0, 120)], ["texto", sql.NVarChar(300), `Visita agendada para resolver un problema levantado en ${p.folio}.`]];
      await tx.ejecutar(`INSERT INTO portal.trabajo (visita_id, cliente_id, estado, duracion_min, origen, titulo, agendado_por) SELECT v.id, v.cliente_id, 'prop', 60, 'prob', @titulo, @usuario ${deLaVisita}`, pt);
      await tx.ejecutar(`INSERT INTO portal.trabajo_evento (visita_id, cliente_id, tipo, texto, actor) SELECT v.id, v.cliente_id, 'AGENDADO', @texto, @actor ${deLaVisita}`, pt);
      return { folio: v.folio, fecha, tipo: p.tipo, sucursal: p.sucursal };
    });
    await anotar(ctx, `agendaste la visita <b>${esc(r.folio)}</b> para resolver un problema en <b>${esc(r.sucursal)}</b>`, `/panel/visitas?folio=${encodeURIComponent(r.folio)}`);
    return bien({ folio: r.folio, fecha: r.fecha });
  });
}

export function reposProblemasSql(): { problemas: ProblemasRepo } {
  return {
    problemas: {
      async listarProblemas(ctx) {
        soloAdmin(ctx);
        try {
          return await listar(ctx);
        } catch (err) {
          if (!faltaObjetoOPermiso(err)) throw err;
          log.warn("sql.problemas.lectura", { usuarioId: ctx.cuentaId, err });
          return [];
        }
      },
      async listarTiposProblema(ctx) {
        soloAdmin(ctx);
        const f = await consultar<{ nombre: string }>(AMBITO_ADMIN, `SELECT nombre FROM tecnico.catalogo_problema WHERE activo = 1 ORDER BY orden, nombre`);
        return f.map((x) => x.nombre);
      },
      async actualizarProblema(ctx, id, cambios) {
        soloAdmin(ctx);
        return actualizar(ctx, id, cambios);
      },
      async agendarVisitaProblema(ctx, id) {
        soloAdmin(ctx);
        return agendar(ctx, id);
      },
    },
  };
}
