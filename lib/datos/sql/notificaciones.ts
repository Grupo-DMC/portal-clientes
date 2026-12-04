import "server-only";
import sql from "mssql";
import { ambitoCliente, ambitoDe, consultar, ejecutar, type Ambito } from "@/lib/data/contexto";
import type { Parametro } from "@/lib/data/sql";
import { log } from "@/lib/log";
import { EV_MIO, noLeidasDe, normalizarPreferencias, type ModoNotif } from "@/lib/notificaciones/comun";
import type { Contexto, Permiso } from "../contratos/comun";
import type { BandejaNotif, Notificacion, PreferenciasNotif } from "../contratos/modulos";
import type { Repos } from "../repos";
import { iniciales } from "../reglas/texto";
import { bien, FH, fallo, filtroAlcance, idNum, num, sid, VISITA_COHERENTE } from "./comun";

// La campana (portal.notificacion, notificacion_lectura y notificacion_preferencia).
//
//   Cliente: los avisos de SU empresa (destino CLIENTE) dentro de las sucursales que ve
//   la cuenta, más sus propios «Mis cambios». Admin: los avisos para el equipo DMC
//   (destino ADMIN, de cualquier cliente) y sus «Mis cambios».
//
// Los avisos de visitas no los genera sys_tecnicos: al abrir la campana se anotan, una
// sola vez cada uno (clave natural `ref`), los hechos reales recientes del cliente:
// visitas completadas y problemas en los últimos 7 días, y fechas que DMC propone.
// Nada se inventa: sin hechos, la campana sale vacía. Una visita con sucursal de otro
// cliente (VISITA_COHERENTE, comun.ts) no genera avisos, y un aviso cuya sucursal no es
// del cliente no se muestra.

export const modoNotif = (ctx: Contexto): ModoNotif => (ctx.tipo === "admin" && !ctx.vistaCliente ? "admin" : "cliente");

/** Qué permiso necesita ver cada evento (los que no están, los ve todo el que tenga la campana). */
const PERMISO_EVENTO: Record<string, Permiso> = {
  completa: "vis", inicia: "vis", agenda: "vis", reagenda: "vis", problema: "vis", trabajo: "vis",
  ticket: "tk", respuesta: "tk", cotizacion: "cot", usuarios: "cred",
};

/** Cuenta de la sesión como (tipo, id numérico): «c12» → ('C', 12). */
function cuentaDe(ctx: Contexto): { tipo: "C" | "E"; id: number } | null {
  const m = /^([ce])(\d{1,15})$/.exec(ctx.cuentaId);
  return m ? { tipo: m[1] === "c" ? "C" : "E", id: Number(m[2]) } : null;
}

const ULTIMA_SINCRONIZACION = new Map<number, number>();

/** Anota los hechos reales recientes del cliente como avisos (a lo más una vez por minuto y cliente). */
async function sincronizarAvisos(cli: number): Promise<void> {
  const ahora = Date.now();
  if (ahora - (ULTIMA_SINCRONIZACION.get(cli) ?? 0) < 60_000) return;
  ULTIMA_SINCRONIZACION.set(cli, ahora);
  const p: Parametro[] = [["cliente", sql.BigInt, cli]];
  try {
    await ejecutar(
      ambitoCliente(cli),
      `INSERT INTO portal.notificacion (cliente_id, sucursal_id, ref, destino, evento, actor_nombre, html, sub, etiqueta, enlace, creado_en)
       SELECT v.cliente_id, v.sucursal_id, CONCAT('vis:', v.folio), 'CLIENTE', 'completa', t.nombre_completo,
              CONCAT(N'completó la visita <b>', v.folio, N'</b>'), s.nombre, N'Visitas', CONCAT('/portal/visitas/', v.folio),
              COALESCE(e.hora_termino, CAST(v.fecha_programada AS datetime2(0)))
         FROM tecnico.visita v
         JOIN tecnico.tecnico t ON t.id = v.tecnico_id
         JOIN clientes.sucursal s ON s.id = v.sucursal_id
         LEFT JOIN tecnico.visita_ejecucion e ON e.visita_id = v.id
        WHERE v.cliente_id = @cliente AND v.activo = 1 AND v.estado = 'COMPLETADA' AND ${VISITA_COHERENTE()}
          AND v.fecha_programada >= DATEADD(day, -7, CAST(SYSDATETIME() AS date))
          AND NOT EXISTS (SELECT 1 FROM portal.notificacion n WHERE n.cliente_id = v.cliente_id AND n.destino = 'CLIENTE' AND n.evento = 'completa' AND n.ref = CONCAT('vis:', v.folio));

       INSERT INTO portal.notificacion (cliente_id, sucursal_id, ref, destino, evento, actor_nombre, html, sub, etiqueta, enlace, creado_en)
       SELECT v.cliente_id, v.sucursal_id, CONCAT('prob:', v.folio), 'CLIENTE', 'problema', t.nombre_completo,
              CONCAT(N'registró ', pr.n, CASE WHEN pr.n = 1 THEN N' problema' ELSE N' problemas' END, N' en la visita <b>', v.folio, N'</b>'),
              s.nombre, N'Visitas', CONCAT('/portal/visitas/', v.folio), COALESCE(e.hora_termino, CAST(v.fecha_programada AS datetime2(0)))
         FROM tecnico.visita v
         JOIN tecnico.tecnico t ON t.id = v.tecnico_id
         JOIN clientes.sucursal s ON s.id = v.sucursal_id
         LEFT JOIN tecnico.visita_ejecucion e ON e.visita_id = v.id
         CROSS APPLY (SELECT COUNT(*) AS n FROM tecnico.problema p WHERE p.visita_id = v.id) pr
        WHERE v.cliente_id = @cliente AND v.activo = 1 AND v.estado = 'COMPLETADA' AND pr.n > 0 AND ${VISITA_COHERENTE()}
          AND v.fecha_programada >= DATEADD(day, -7, CAST(SYSDATETIME() AS date))
          AND NOT EXISTS (SELECT 1 FROM portal.notificacion n WHERE n.cliente_id = v.cliente_id AND n.destino = 'CLIENTE' AND n.evento = 'problema' AND n.ref = CONCAT('prob:', v.folio));

       INSERT INTO portal.notificacion (cliente_id, sucursal_id, ref, destino, evento, actor_nombre, actor_clase, html, sub, detalle, etiqueta, enlace)
       SELECT v.cliente_id, v.sucursal_id, CONCAT('tp:', v.id), 'CLIENTE', 'trabajo', N'Grupo DMC', 'sis',
              CONCAT(N'propone el <b>', CONVERT(varchar(10), v.fecha_programada, 105), N'</b> para ', cm.nombre), s.nombre,
              N'Confírmala o pide otra fecha.', N'Trabajos', CONCAT('/portal/trabajos-planificados?id=', v.id)
         FROM tecnico.visita v
         JOIN clientes.sucursal s ON s.id = v.sucursal_id
         JOIN tecnico.catalogo_motivo cm ON cm.codigo = v.motivo_codigo
         LEFT JOIN portal.trabajo tr ON tr.visita_id = v.id
        WHERE v.cliente_id = @cliente AND v.activo = 1 AND v.estado = 'PROGRAMADA' AND ISNULL(tr.estado, 'prop') = 'prop' AND ${VISITA_COHERENTE()}
          AND v.fecha_programada >= CAST(SYSDATETIME() AS date) AND v.fecha_programada <= DATEADD(day, 30, CAST(SYSDATETIME() AS date))
          AND NOT EXISTS (SELECT 1 FROM portal.notificacion n WHERE n.cliente_id = v.cliente_id AND n.destino = 'CLIENTE' AND n.evento = 'trabajo' AND n.ref = CONCAT('tp:', v.id));`,
      p
    );
  } catch (err) {
    // Dos pestañas a la vez pueden chocar con el índice único: el aviso ya está anotado.
    const n = (err as { number?: number })?.number;
    if (n !== 2601 && n !== 2627) log.warn("sql.notificaciones.sincronizar", { aviso: "no se pudieron anotar los avisos", err });
  }
}

interface FilaNotif {
  id: string; evento: string; actor_nombre: string; actor_clase: string; html: string; sub: string; detalle: string;
  etiqueta: string; origen: string; enlace: string | null; fecha: string; leida: number; permiso_ok?: number;
}

async function listar(ctx: Contexto): Promise<Notificacion[]> {
  const cuenta = cuentaDe(ctx);
  if (!cuenta) return [];
  const modo = modoNotif(ctx);
  const ambito: Ambito = ambitoDe(ctx);
  const params: Parametro[] = [["tipo", sql.Char(1), cuenta.tipo], ["cuenta", sql.BigInt, cuenta.id]];
  let donde: string;
  if (modo === "admin") {
    donde = `WHERE (n.destino = 'ADMIN' AND n.evento <> 'mio') OR (n.evento = 'mio' AND n.autor_tipo = @tipo AND n.autor_id = @cuenta)`;
  } else {
    const cli = idNum(ctx.clienteId);
    if (!cli) return [];
    await sincronizarAvisos(cli);
    params.push(["cliente", sql.BigInt, cli]);
    donde = `WHERE n.cliente_id = @cliente AND n.destino = 'CLIENTE' AND (n.evento <> 'mio' OR (n.autor_tipo = @tipo AND n.autor_id = @cuenta))`;
    // Avisos ya anotados de una visita con sucursal de otro cliente: no se muestran.
    donde += ` AND (n.sucursal_id IS NULL OR ${VISITA_COHERENTE("n")})`;
    donde += filtroAlcance(ctx, "n.sucursal_id", params).replace(/^ AND (.+)$/, " AND (n.sucursal_id IS NULL OR $1)");
  }
  const filas = await consultar<FilaNotif>(
    ambito,
    `SELECT TOP 100 n.id, n.evento, n.actor_nombre, n.actor_clase, n.html, n.sub, n.detalle, n.etiqueta, n.origen, n.enlace, ${FH("n.creado_en")} AS fecha,
            CASE WHEN n.evento = 'mio' OR EXISTS (SELECT 1 FROM portal.notificacion_lectura l WHERE l.notificacion_id = n.id AND l.cuenta_tipo = @tipo AND l.cuenta_id = @cuenta) THEN 1 ELSE 0 END AS leida
       FROM portal.notificacion n
       ${donde}
      ORDER BY n.creado_en DESC, n.id DESC`,
    params
  );
  return filas
    .filter((f) => {
      const necesita = PERMISO_EVENTO[f.evento];
      return modo === "admin" || !necesita || ctx.vistaCliente || ctx.permisos.includes(necesita);
    })
    .map((f): Notificacion => {
      const yo = f.evento === EV_MIO;
      return {
        id: sid(f.id),
        evento: f.evento,
        actor: yo ? { nombre: "Tú", iniciales: "TÚ", clase: "yo" } : { nombre: f.actor_nombre, iniciales: f.actor_clase === "sis" ? "DMC" : iniciales(f.actor_nombre).slice(0, 2), clase: f.actor_clase as "" | "sis" },
        html: f.html,
        sub: f.sub,
        detalle: f.detalle,
        fecha: f.fecha,
        etiqueta: f.etiqueta,
        origen: f.origen,
        leida: num(f.leida) === 1,
        enlace: f.enlace,
      };
    });
}

async function preferencias(ctx: Contexto): Promise<PreferenciasNotif> {
  const modo = modoNotif(ctx);
  const cuenta = cuentaDe(ctx);
  if (!cuenta) return normalizarPreferencias(modo, undefined);
  const [f] = await consultar<{ propios: boolean; navegador: boolean; sonido: boolean; eventos: string }>(
    ambitoDe(ctx),
    `SELECT propios, navegador, sonido, eventos FROM portal.notificacion_preferencia WHERE cuenta_tipo = @tipo AND cuenta_id = @cuenta AND modo = @modo`,
    [["tipo", sql.Char(1), cuenta.tipo], ["cuenta", sql.BigInt, cuenta.id], ["modo", sql.VarChar(7), modo]]
  );
  if (!f) return normalizarPreferencias(modo, undefined);
  let ev: unknown = {};
  try {
    ev = JSON.parse(f.eventos);
  } catch {
    ev = {};
  }
  return normalizarPreferencias(modo, { propios: Boolean(f.propios), navegador: Boolean(f.navegador), sonido: Boolean(f.sonido), ev });
}

async function marcar(ctx: Contexto, id: number | null) {
  const cuenta = cuentaDe(ctx);
  if (!cuenta) return fallo("Tu sesión terminó.");
  if (ctx.vistaCliente) return bien(null); // la vista cliente es de solo lectura
  const modo = modoNotif(ctx);
  const params: Parametro[] = [["tipo", sql.Char(1), cuenta.tipo], ["cuenta", sql.BigInt, cuenta.id]];
  let alcance = "";
  if (modo === "cliente") {
    const cli = idNum(ctx.clienteId);
    if (!cli) return fallo("No hay un cliente para esta sesión.");
    params.push(["cliente", sql.BigInt, cli]);
    alcance = "n.cliente_id = @cliente AND n.destino = 'CLIENTE'";
    const a = filtroAlcance(ctx, "n.sucursal_id", params);
    if (a) alcance += a.replace(/^ AND (.+)$/, " AND (n.sucursal_id IS NULL OR $1)");
  } else {
    alcance = "n.destino = 'ADMIN' AND n.cliente_id IS NOT NULL";
  }
  if (id !== null) {
    alcance += " AND n.id = @id";
    params.push(["id", sql.BigInt, id]);
  }
  await ejecutar(
    ambitoDe(ctx),
    `INSERT INTO portal.notificacion_lectura (notificacion_id, cliente_id, cuenta_tipo, cuenta_id)
     SELECT n.id, n.cliente_id, @tipo, @cuenta FROM portal.notificacion n
      WHERE ${alcance} AND n.evento <> 'mio'
        AND NOT EXISTS (SELECT 1 FROM portal.notificacion_lectura l WHERE l.notificacion_id = n.id AND l.cuenta_tipo = @tipo AND l.cuenta_id = @cuenta)`,
    params
  );
  return bien(null);
}

export function reposNotificacionesSql(): Repos["notificaciones"] {
  return {
    async bandeja(ctx): Promise<BandejaNotif> {
      const [lista, prefs] = await Promise.all([listar(ctx), preferencias(ctx)]);
      return { modo: modoNotif(ctx), lista, preferencias: prefs };
    },
    async noLeidas(ctx) {
      const [lista, prefs] = await Promise.all([listar(ctx), preferencias(ctx)]);
      return noLeidasDe(lista, prefs);
    },
    marcarLeida: (ctx, id) => {
      const n = idNum(id);
      return n ? marcar(ctx, n) : Promise.resolve(fallo("No encontramos ese aviso."));
    },
    marcarTodasLeidas: (ctx) => marcar(ctx, null),
    async guardarPreferencias(ctx, p) {
      const cuenta = cuentaDe(ctx);
      if (!cuenta) return fallo("Tu sesión terminó.");
      if (ctx.vistaCliente) return bien(null);
      const modo = modoNotif(ctx);
      const cli = cuenta.tipo === "C" ? idNum(ctx.clienteId) : null;
      if (cuenta.tipo === "C" && !cli) return fallo("No hay un cliente para esta sesión.");
      await ejecutar(
        ambitoDe(ctx),
        `UPDATE portal.notificacion_preferencia SET propios = @propios, navegador = @navegador, sonido = @sonido, eventos = @eventos, actualizado_en = SYSDATETIME()
          WHERE cuenta_tipo = @tipo AND cuenta_id = @cuenta AND modo = @modo;
         IF @@ROWCOUNT = 0
           INSERT INTO portal.notificacion_preferencia (cuenta_tipo, cuenta_id, modo, cliente_id, propios, navegador, sonido, eventos)
           VALUES (@tipo, @cuenta, @modo, @cliente, @propios, @navegador, @sonido, @eventos);`,
        [
          ["tipo", sql.Char(1), cuenta.tipo], ["cuenta", sql.BigInt, cuenta.id], ["modo", sql.VarChar(7), modo], ["cliente", sql.BigInt, cli],
          ["propios", sql.Bit, p.propios], ["navegador", sql.Bit, p.navegador], ["sonido", sql.Bit, p.sonido], ["eventos", sql.NVarChar(2000), JSON.stringify(p.ev)],
        ]
      );
      return bien(null);
    },
    async registrarCambio(ctx, html, enlace) {
      if (ctx.vistaCliente) return; // la vista cliente es de solo lectura
      const cuenta = cuentaDe(ctx);
      if (!cuenta) return;
      const modo = modoNotif(ctx);
      const cli = modo === "cliente" ? idNum(ctx.clienteId) : null;
      if (modo === "cliente" && !cli) return;
      await ejecutar(
        ambitoDe(ctx),
        `INSERT INTO portal.notificacion (cliente_id, destino, evento, actor_nombre, actor_clase, html, enlace, autor_tipo, autor_id)
         VALUES (@cliente, @destino, 'mio', N'Tú', 'yo', @html, @enlace, @tipo, @cuenta)`,
        [
          ["cliente", sql.BigInt, cli], ["destino", sql.VarChar(7), modo === "admin" ? "ADMIN" : "CLIENTE"], ["html", sql.NVarChar(1000), html.slice(0, 1000)],
          ["enlace", sql.VarChar(200), enlace], ["tipo", sql.Char(1), cuenta.tipo], ["cuenta", sql.BigInt, cuenta.id],
        ]
      );
    },
  };
}
