import "server-only";
import sql from "mssql";
import { AMBITO_ADMIN, ambitoCliente, consultar, ejecutar } from "@/lib/data/contexto";
import type { Parametro } from "@/lib/data/sql";
import { log } from "@/lib/log";
import { guardarLogo, LogoNoDisponible, logosDelPanel, prepararLogo, quitarLogo } from "@/lib/server/logoCliente";
import type { Contexto, Resultado } from "../contratos/comun";
import type { CambioPropio, ClienteAdm, ContadoresAdmin, ContadoresCliente, DashboardAdm, MallAdm, PerfilAdm, SucursalAdm } from "../contratos/modulos";
import { SinPermiso } from "../errores";
import type { CambiosCuenta, DatosCuentaAdm, Repos } from "../repos";
import { credencialesOcultas, nombreLocal } from "../reglas/texto";
import { contarComercialAdmin, contarComercialCliente } from "./comercial";
import { bien, F, FH, fallo, filtroAlcance, idNum, mensajeBd, MIN, NO_CONECTADA, num, sid, VISITA_COHERENTE } from "./comun";
import { cuentasDelPanel } from "./cuentas";
import { reposNotificacionesSql } from "./notificaciones";
import { catalogoRegiones } from "./regiones";
import { contarTicketsVigentesSql } from "./tickets";
import { hoyChile } from "./tiempo";
import { contarTrabajosPidenFechaSql } from "./trabajosAdm";

// Contadores de la barra lateral y la administración (equipo DMC) sobre DMC_Core.
// Las lecturas del panel van en ámbito «admin» (es_admin = 1): solo con sesión de equipo
// verificada, fuera de la vista cliente. Cada método vuelve a exigirlo.
//
// Lo que no tiene fuente real responde vacío (lecturas) o con un fallo claro (escrituras),
// nunca con datos de ejemplo:
//   malls (escritura)        llega con la migración 022 (maestros editables).
//   perfil del equipo        foto, teléfono, cargo y dos pasos: migración 020.
//   solicitudes de clave     migración 019.

const soloAdmin = (ctx: Contexto) => {
  if (ctx.tipo !== "admin" || ctx.vistaCliente) throw new SinPermiso();
};

/** Escapa texto para el html de «Mis cambios» (<b> es el único marcado). */
const esc = (s: string) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Id numérico de la cuenta del equipo DMC de la sesión («e45» → 45). */
const idEquipo = (ctx: Contexto): number | null => {
  const m = /^e(\d{1,15})$/.exec(ctx.cuentaId);
  return m ? idNum(m[1]) : null;
};

// ── Navegación ──────────────────────────────────────────────────────────────
const CERO_CLIENTE: ContadoresCliente = { sucursales: 0, visitas: 0, ticketsAbiertos: 0, trabajosSemana: 0, comercialPendiente: 0 };
const CERO_ADMIN: ContadoresAdmin = { ticketsVigentes: 0, trabajosPidenFecha: 0, problemasAbiertos: 0, comercialPendiente: 0, clientes: 0, sucursales: 0, malls: 0, cuentas: 0 };

export function reposNavegacionSql(): Repos["navegacion"] {
  return {
    async contadoresCliente(ctx) {
      const cli = idNum(ctx.clienteId);
      if (!cli) return CERO_CLIENTE;
      const params: Parametro[] = [["cliente", sql.BigInt, cli]];
      // El mismo filtro de alcance para varias columnas, con un solo parámetro.
      const sonda = filtroAlcance(ctx, "§", params);
      const alc = (col: string) => sonda.replace("§", col);
      // Solo visitas coherentes (su sucursal es del cliente), igual que la lista del portal.
      const coherente = ` AND ${VISITA_COHERENTE()}`;
      // Cada uno responde 0 por su cuenta si falta su migración.
      const [tickets, comercial] = await Promise.all([contarTicketsVigentesSql(ctx), contarComercialCliente(ctx)]);
      try {
        const [f] = await consultar<{ sucursales: number; visitas: number; trabajos: number }>(
          ambitoCliente(cli),
          `SELECT (SELECT COUNT(*) FROM clientes.sucursal s WHERE s.cliente_id = @cliente AND s.activo = 1${alc("s.id")}) AS sucursales,
                  (SELECT COUNT(*) FROM tecnico.visita v WHERE v.cliente_id = @cliente AND v.activo = 1${coherente}${alc("v.sucursal_id")}) AS visitas,
                  (SELECT COUNT(*) FROM tecnico.visita v WHERE v.cliente_id = @cliente AND v.activo = 1 AND v.estado = 'PROGRAMADA'
                      AND v.fecha_programada >= CAST(SYSDATETIME() AS date) AND v.fecha_programada < DATEADD(day, 7, CAST(SYSDATETIME() AS date))${coherente}${alc("v.sucursal_id")}) AS trabajos`,
          params
        );
        return { sucursales: num(f?.sucursales), visitas: num(f?.visitas), ticketsAbiertos: tickets, trabajosSemana: num(f?.trabajos), comercialPendiente: comercial };
      } catch (err) {
        // Los números del menú son accesorios: si fallan, el menú sigue sin ellos.
        log.warn("sql.contadoresCliente", { usuarioId: ctx.cuentaId, err });
        return { ...CERO_CLIENTE, ticketsAbiertos: tickets, comercialPendiente: comercial };
      }
    },
    async contadoresAdmin(ctx) {
      if (ctx.tipo !== "admin" || ctx.vistaCliente) return CERO_ADMIN;
      const [tickets, trabajos, comercial] = await Promise.all([contarTicketsVigentesSql(ctx), contarTrabajosPidenFechaSql(ctx), contarComercialAdmin(ctx)]);
      const propios = { ticketsVigentes: tickets, trabajosPidenFecha: trabajos, comercialPendiente: comercial };
      try {
        const [f] = await consultar<{ clientes: number; sucursales: number; malls: number; cuentas: number; problemas: number }>(
          AMBITO_ADMIN,
          `SELECT (SELECT COUNT(*) FROM clientes.cliente WHERE activo = 1) AS clientes,
                  (SELECT COUNT(*) FROM clientes.sucursal WHERE activo = 1) AS sucursales,
                  (SELECT COUNT(*) FROM clientes.mall WHERE activo = 1) AS malls,
                  (SELECT COUNT(*) FROM seguridad.usuario_cliente WHERE activo = 1) AS cuentas,
                  (SELECT COUNT(*) FROM tecnico.problema p JOIN tecnico.visita v ON v.id = p.visita_id WHERE v.activo = 1 AND p.estado <> 'RESUELTO') AS problemas`
        );
        return { ...propios, problemasAbiertos: num(f?.problemas), clientes: num(f?.clientes), sucursales: num(f?.sucursales), malls: num(f?.malls), cuentas: num(f?.cuentas) };
      } catch (err) {
        log.warn("sql.contadoresAdmin", { usuarioId: ctx.cuentaId, err });
        return { ...CERO_ADMIN, ...propios };
      }
    },
  };
}

// ── Administración: lecturas ────────────────────────────────────────────────
/** Logos guardados por cliente; si la tabla falta o falla, sin logos (es accesorio). */
async function logosSeguros(): Promise<Map<string, string>> {
  try {
    return await logosDelPanel();
  } catch (err) {
    log.warn("sql.logos", { aviso: "sin logos", err });
    return new Map();
  }
}

async function clientesAdm(): Promise<ClienteAdm[]> {
  const [filas, logos] = await Promise.all([
    consultar<{
      id: string; nombre: string | null; razon: string; rut: string; activo: boolean; plan: boolean | null; garantia: number | null; notas: string | null;
      marcas: string | null; sucursales: number; cuentas: number; visitas_anio: number; ultima: string | null;
    }>(
      AMBITO_ADMIN,
      `SELECT c.id, c.nombre_fantasia AS nombre, c.razon_social AS razon, c.rut, c.activo, c.plan_calibracion AS [plan], c.garantia_meses AS garantia, c.notas,
              (SELECT STRING_AGG(m.nombre, '|') WITHIN GROUP (ORDER BY m.nombre) FROM clientes.marca m WHERE m.cliente_id = c.id AND m.activo = 1) AS marcas,
              (SELECT COUNT(*) FROM clientes.sucursal s WHERE s.cliente_id = c.id AND s.activo = 1) AS sucursales,
              (SELECT COUNT(*) FROM seguridad.usuario_cliente u WHERE u.cliente_id = c.id AND u.activo = 1) AS cuentas,
              (SELECT COUNT(*) FROM tecnico.visita v WHERE v.cliente_id = c.id AND v.activo = 1 AND v.estado = 'COMPLETADA' AND v.fecha_programada >= DATEFROMPARTS(YEAR(SYSDATETIME()), 1, 1)) AS visitas_anio,
              (SELECT ${F("MAX(v.fecha_programada)")} FROM tecnico.visita v WHERE v.cliente_id = c.id AND v.activo = 1 AND v.estado = 'COMPLETADA') AS ultima
         FROM clientes.cliente c
        ORDER BY c.activo DESC, c.nombre_fantasia`
    ),
    logosSeguros(),
  ]);
  return filas.map((f) => ({
    id: sid(f.id),
    nombre: f.nombre || f.razon,
    razonSocial: f.razon,
    rut: f.rut,
    marcas: f.marcas ? f.marcas.split("|") : [],
    sucursales: num(f.sucursales),
    cuentas: num(f.cuentas),
    visitasAnio: num(f.visitas_anio),
    ultimaVisita: f.ultima,
    planCalibracion: f.plan == null ? null : Boolean(f.plan),
    garantiaMeses: f.garantia == null ? null : num(f.garantia),
    // Registros de prueba: llegan con la migración 022 (portal.registro_prueba). Hasta entonces, ninguno.
    prueba: false,
    estado: f.activo ? "activo" : "inactivo",
    logo: logos.get(sid(f.id)) ?? null,
    notas: f.notas ?? "",
  }));
}

async function sucursalesAdm(): Promise<SucursalAdm[]> {
  const [filas, abiertos, fechas] = await Promise.all([
    consultar<{
      id: string; cliente_id: string; nombre: string; marca: string; codigo: string | null; mall_id: string | null; mall: string | null; direccion: string | null;
      comuna: string; region: string; telefono: string | null; instalacion: string | null; remota: boolean | null; garantia: number | null; plan: boolean | null;
      activo: boolean; notas: string | null; ultima: string | null; vence: string | null; problemas: number;
    }>(
      AMBITO_ADMIN,
      `SELECT s.id, s.cliente_id, s.nombre, m.nombre AS marca, s.codigo, s.mall_id, ml.nombre AS mall, s.direccion, s.comuna, s.region, s.telefono,
              ${F("s.fecha_instalacion")} AS instalacion, s.remota, COALESCE(s.garantia_meses, c.garantia_meses) AS garantia, s.plan_calibracion AS [plan],
              s.activo, s.notas,
              (SELECT ${F("MAX(v.fecha_programada)")} FROM tecnico.visita v WHERE v.sucursal_id = s.id AND v.activo = 1 AND v.estado = 'COMPLETADA') AS ultima,
              ${F("CASE WHEN s.fecha_instalacion IS NOT NULL AND COALESCE(s.garantia_meses, c.garantia_meses) IS NOT NULL THEN DATEADD(month, COALESCE(s.garantia_meses, c.garantia_meses), s.fecha_instalacion) END")} AS vence,
              (SELECT COUNT(*) FROM tecnico.problema p JOIN tecnico.visita v ON v.id = p.visita_id WHERE v.sucursal_id = s.id AND v.activo = 1 AND p.estado <> 'RESUELTO') AS problemas
         FROM clientes.sucursal s
         JOIN clientes.cliente c ON c.id = s.cliente_id
         JOIN clientes.marca m ON m.id = s.marca_id
         LEFT JOIN clientes.mall ml ON ml.id = s.mall_id
        ORDER BY s.activo DESC, s.nombre`
    ),
    consultar<{ sucursal_id: string; tipo: string; folio: string; fecha: string; nota: string | null }>(
      AMBITO_ADMIN,
      `SELECT v.sucursal_id, cp.nombre AS tipo, v.folio, ${F("v.fecha_programada")} AS fecha, p.descripcion AS nota
         FROM tecnico.problema p JOIN tecnico.visita v ON v.id = p.visita_id JOIN tecnico.catalogo_problema cp ON cp.codigo = p.tipo_codigo
        WHERE v.activo = 1 AND p.estado <> 'RESUELTO' ORDER BY v.fecha_programada DESC`
    ),
    consultar<{ sucursal_id: string; fecha: string }>(
      AMBITO_ADMIN,
      `SELECT v.sucursal_id, ${F("v.fecha_programada")} AS fecha FROM tecnico.visita v
        WHERE v.activo = 1 AND v.estado = 'COMPLETADA' AND v.fecha_programada >= DATEFROMPARTS(YEAR(SYSDATETIME()), 1, 1)`
    ),
  ]);
  const prob = new Map<string, SucursalAdm["problemas"]>();
  for (const p of abiertos) (prob.get(sid(p.sucursal_id)) ?? prob.set(sid(p.sucursal_id), []).get(sid(p.sucursal_id))!).push({ tipo: p.tipo, folio: p.folio, fecha: p.fecha, nota: credencialesOcultas(p.nota ?? "") });
  const vis = new Map<string, string[]>();
  for (const v of fechas) (vis.get(sid(v.sucursal_id)) ?? vis.set(sid(v.sucursal_id), []).get(sid(v.sucursal_id))!).push(v.fecha);
  return filas.map((f) => ({
    id: sid(f.id),
    clienteId: sid(f.cliente_id),
    nombre: f.nombre,
    marca: f.marca,
    codigo: f.codigo ?? "",
    mallId: f.mall_id == null ? null : sid(f.mall_id),
    mall: f.mall,
    direccion: f.direccion ?? "",
    comuna: f.comuna ?? "",
    region: f.region ?? "",
    telefono: f.telefono ?? "",
    instalacion: f.instalacion,
    remota: f.remota == null ? null : Boolean(f.remota),
    garantiaMeses: f.garantia == null ? null : num(f.garantia),
    planPropio: f.plan == null ? null : Boolean(f.plan),
    estado: !f.activo ? "inactiva" : num(f.problemas) > 0 ? "observaciones" : "activa",
    notas: f.notas ?? "",
    ultimaVisita: f.ultima,
    visitasAnio: (vis.get(sid(f.id)) ?? []).length,
    visitasFechas: vis.get(sid(f.id)) ?? [],
    garantiaHasta: f.vence,
    problemas: prob.get(sid(f.id)) ?? [],
  }));
}

// ── Malls (clientes.mall: compartidos entre clientes, sin cliente_id) ───────
async function mallsAdm(): Promise<MallAdm[]> {
  const [malls, sucursales] = await Promise.all([
    consultar<{ id: string; nombre: string; direccion: string | null; comuna: string | null; region: string | null; activo: boolean; problemas: number; visitas: number }>(
      AMBITO_ADMIN,
      `SELECT ml.id, ml.nombre, ml.direccion, ml.comuna, ml.region, ml.activo,
              (SELECT COUNT(*) FROM tecnico.problema p JOIN tecnico.visita v ON v.id = p.visita_id JOIN clientes.sucursal s ON s.id = v.sucursal_id
                WHERE s.mall_id = ml.id AND v.activo = 1 AND p.estado <> 'RESUELTO') AS problemas,
              (SELECT COUNT(*) FROM tecnico.visita v JOIN clientes.sucursal s ON s.id = v.sucursal_id
                WHERE s.mall_id = ml.id AND v.activo = 1 AND v.estado = 'COMPLETADA' AND v.fecha_programada >= DATEFROMPARTS(YEAR(SYSDATETIME()), 1, 1)) AS visitas
         FROM clientes.mall ml
        ORDER BY ml.activo DESC, ml.nombre`
    ),
    consultar<{ id: string; mall_id: string; cliente_id: string }>(AMBITO_ADMIN, `SELECT s.id, s.mall_id, s.cliente_id FROM clientes.sucursal s WHERE s.mall_id IS NOT NULL ORDER BY s.nombre`),
  ]);
  const porMall = new Map<string, { sucursales: string[]; clientes: Set<string> }>();
  for (const s of sucursales) {
    const k = sid(s.mall_id);
    const m = porMall.get(k) ?? porMall.set(k, { sucursales: [], clientes: new Set() }).get(k)!;
    m.sucursales.push(sid(s.id));
    m.clientes.add(sid(s.cliente_id));
  }
  return malls.map((m) => {
    const d = porMall.get(sid(m.id));
    return {
      id: sid(m.id),
      nombre: m.nombre,
      // Otras formas de escribir el nombre: llegan con portal.mall_alias (migración 022).
      alias: [],
      direccion: m.direccion || null,
      comuna: m.comuna ?? "",
      region: m.region ?? "",
      estado: m.activo ? "activo" : "inactivo",
      sucursales: d?.sucursales ?? [],
      clientes: d ? [...d.clientes] : [],
      problemas: num(m.problemas),
      visitasAnio: num(m.visitas),
    };
  });
}

export function reposMallsSql(): Repos["malls"] {
  return {
    async listarMalls(ctx) {
      soloAdmin(ctx);
      return mallsAdm();
    },
    // Editar malls (y sus alias) llega con la migración 022 (maestros editables).
    crearMall: async () => fallo(NO_CONECTADA),
    actualizarMall: async () => fallo(NO_CONECTADA),
    desactivarMall: async () => fallo(NO_CONECTADA),
    activarMall: async () => fallo(NO_CONECTADA),
  };
}

// ── Dashboard ───────────────────────────────────────────────────────────────
const MES3 = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const TRAMOS_EDAD: [string, string][] = [["0 a 7 días", "#C39BD3"], ["8 a 30 días", "#6A1F7E"], ["31 a 90 días", "#F2A600"], ["Más de 90 días", "#B3261E"]];
/** Tipos de problema que se muestran con nombre; el resto suma en «Otro». */
const TIPOS_VISIBLES = 7;

async function dashboardAdm(ctx: Contexto): Promise<DashboardAdm> {
  const hoy = hoyChile();
  const [anio, mes] = hoy.split("-").map(Number);
  const pHoy: Parametro[] = [["hoy", sql.Date, hoy]];
  const yo = idEquipo(ctx);
  const nombreCli = "COALESCE(NULLIF(c.nombre_fantasia, N''), c.razon_social)";

  const [totales, meses, tipos, top, edad, prox, probs, actTec, actMia] = await Promise.all([
    consultar<{ activos: number; inactivos: number; sucursales: number; malls: number; cuentas: number; problemas: number }>(
      AMBITO_ADMIN,
      `SELECT (SELECT COUNT(*) FROM clientes.cliente WHERE activo = 1) AS activos,
              (SELECT COUNT(*) FROM clientes.cliente WHERE activo = 0) AS inactivos,
              (SELECT COUNT(*) FROM clientes.sucursal WHERE activo = 1) AS sucursales,
              (SELECT COUNT(*) FROM clientes.mall ml WHERE ml.activo = 1 AND EXISTS (SELECT 1 FROM clientes.sucursal s WHERE s.mall_id = ml.id AND s.activo = 1)) AS malls,
              (SELECT COUNT(*) FROM seguridad.usuario_cliente WHERE activo = 1) AS cuentas,
              (SELECT COUNT(*) FROM tecnico.problema p JOIN tecnico.visita v ON v.id = p.visita_id WHERE v.activo = 1 AND p.estado <> 'RESUELTO') AS problemas`
    ),
    // Visitas realizadas por mes, los últimos 12 meses (hasta hoy).
    consultar<{ a: number; m: number; n: number }>(
      AMBITO_ADMIN,
      `SELECT YEAR(v.fecha_programada) AS a, MONTH(v.fecha_programada) AS m, COUNT(*) AS n
         FROM tecnico.visita v
        WHERE v.activo = 1 AND v.estado = 'COMPLETADA'
          AND v.fecha_programada >= DATEADD(month, -11, DATEFROMPARTS(YEAR(@hoy), MONTH(@hoy), 1)) AND v.fecha_programada <= @hoy
        GROUP BY YEAR(v.fecha_programada), MONTH(v.fecha_programada)`,
      pHoy
    ),
    // Problemas abiertos por tipo.
    consultar<{ tipo: string; n: number }>(
      AMBITO_ADMIN,
      `SELECT cp.nombre AS tipo, COUNT(*) AS n
         FROM tecnico.problema p JOIN tecnico.visita v ON v.id = p.visita_id JOIN tecnico.catalogo_problema cp ON cp.codigo = p.tipo_codigo
        WHERE v.activo = 1 AND p.estado <> 'RESUELTO'
        GROUP BY cp.nombre
        ORDER BY COUNT(*) DESC, cp.nombre`
    ),
    // Clientes con más visitas realizadas este mes.
    consultar<{ nombre: string; n: number }>(
      AMBITO_ADMIN,
      `SELECT TOP 7 ${nombreCli} AS nombre, COUNT(*) AS n
         FROM tecnico.visita v JOIN clientes.cliente c ON c.id = v.cliente_id
        WHERE v.activo = 1 AND v.estado = 'COMPLETADA' AND v.fecha_programada >= DATEFROMPARTS(YEAR(@hoy), MONTH(@hoy), 1) AND v.fecha_programada <= @hoy
        GROUP BY c.id, c.nombre_fantasia, c.razon_social
        ORDER BY COUNT(*) DESC, ${nombreCli}`,
      pHoy
    ),
    // Antigüedad de los problemas abiertos (desde la fecha de la visita que los registró).
    consultar<{ t0: number; t1: number; t2: number; t3: number }>(
      AMBITO_ADMIN,
      `SELECT SUM(CASE WHEN d <= 7 THEN 1 ELSE 0 END) AS t0, SUM(CASE WHEN d BETWEEN 8 AND 30 THEN 1 ELSE 0 END) AS t1,
              SUM(CASE WHEN d BETWEEN 31 AND 90 THEN 1 ELSE 0 END) AS t2, SUM(CASE WHEN d > 90 THEN 1 ELSE 0 END) AS t3
         FROM (SELECT DATEDIFF(day, v.fecha_programada, @hoy) AS d
                 FROM tecnico.problema p JOIN tecnico.visita v ON v.id = p.visita_id
                WHERE v.activo = 1 AND p.estado <> 'RESUELTO') x`,
      pHoy
    ),
    // Próximas visitas: hoy y los 7 días siguientes.
    consultar<{ dias: number; minutos: number | null; cliente: string; sucursal: string; tecnico: string | null; motivo: string | null; estado: string }>(
      AMBITO_ADMIN,
      `SELECT TOP 60 DATEDIFF(day, @hoy, v.fecha_programada) AS dias, ${MIN("v.hora_programada")} AS minutos, ${nombreCli} AS cliente, s.nombre AS sucursal,
              t.nombre_completo AS tecnico, cm.nombre AS motivo, v.estado
         FROM tecnico.visita v
         JOIN clientes.cliente c ON c.id = v.cliente_id
         JOIN clientes.sucursal s ON s.id = v.sucursal_id
         LEFT JOIN tecnico.tecnico t ON t.id = v.tecnico_id
         LEFT JOIN tecnico.catalogo_motivo cm ON cm.codigo = v.motivo_codigo
        WHERE v.activo = 1 AND v.estado NOT IN ('COMPLETADA', 'CANCELADA', 'CANCELADA_ADMIN')
          AND v.fecha_programada >= @hoy AND v.fecha_programada <= DATEADD(day, 7, @hoy)
        ORDER BY v.fecha_programada, CASE WHEN v.hora_programada IS NULL THEN 1 ELSE 0 END, v.hora_programada, v.id`,
      pHoy
    ),
    // Problemas abiertos de las 6 visitas más recientes que los tienen.
    consultar<{ visita: string; folio: string; fecha: string; cliente: string; sucursal: string; tipo: string; nota: string | null }>(
      AMBITO_ADMIN,
      `SELECT v.id AS visita, v.folio, ${F("v.fecha_programada")} AS fecha, ${nombreCli} AS cliente, s.nombre AS sucursal, cp.nombre AS tipo, p.descripcion AS nota
         FROM tecnico.problema p
         JOIN tecnico.visita v ON v.id = p.visita_id
         JOIN clientes.cliente c ON c.id = v.cliente_id
         JOIN clientes.sucursal s ON s.id = v.sucursal_id
         JOIN tecnico.catalogo_problema cp ON cp.codigo = p.tipo_codigo
        WHERE v.activo = 1 AND p.estado <> 'RESUELTO'
          AND v.id IN (SELECT TOP 6 v2.id FROM tecnico.visita v2
                        WHERE v2.activo = 1 AND EXISTS (SELECT 1 FROM tecnico.problema p2 WHERE p2.visita_id = v2.id AND p2.estado <> 'RESUELTO')
                        ORDER BY v2.fecha_programada DESC, v2.id DESC)
        ORDER BY v.fecha_programada DESC, v.id DESC, p.orden`
    ),
    // Actividad de hoy de los técnicos: visitas iniciadas y completadas.
    consultar<{ cuando: string; hora: string; quien: string | null; folio: string; completa: number }>(
      AMBITO_ADMIN,
      `SELECT ${FH("e.hora_inicio")} AS cuando, CONVERT(varchar(5), e.hora_inicio, 108) AS hora, t.nombre_completo AS quien, v.folio, 0 AS completa
         FROM tecnico.visita_ejecucion e JOIN tecnico.visita v ON v.id = e.visita_id LEFT JOIN tecnico.tecnico t ON t.id = v.tecnico_id
        WHERE v.activo = 1 AND e.hora_inicio >= @hoy AND e.hora_inicio < DATEADD(day, 1, @hoy)
       UNION ALL
       SELECT ${FH("e.hora_termino")}, CONVERT(varchar(5), e.hora_termino, 108), t.nombre_completo, v.folio, 1
         FROM tecnico.visita_ejecucion e JOIN tecnico.visita v ON v.id = e.visita_id LEFT JOIN tecnico.tecnico t ON t.id = v.tecnico_id
        WHERE v.activo = 1 AND v.estado = 'COMPLETADA' AND e.hora_termino >= @hoy AND e.hora_termino < DATEADD(day, 1, @hoy)`,
      pHoy
    ),
    // Lo que hizo hoy la cuenta de la sesión desde el panel («Mis cambios»).
    yo
      ? consultar<{ cuando: string; hora: string; html: string }>(
          AMBITO_ADMIN,
          `SELECT TOP 30 ${FH("n.creado_en")} AS cuando, CONVERT(varchar(5), n.creado_en, 108) AS hora, n.html
             FROM portal.notificacion n
            WHERE n.evento = 'mio' AND n.autor_tipo = 'E' AND n.autor_id = @yo AND n.creado_en >= @hoy AND n.creado_en < DATEADD(day, 1, @hoy)
            ORDER BY n.creado_en DESC, n.id DESC`,
          [...pHoy, ["yo", sql.BigInt, yo]]
        )
      : Promise.resolve([]),
  ]);

  // 12 meses terminando en el actual, con 0 donde no hubo visitas.
  const porMes = new Map(meses.map((m) => [`${num(m.a)}-${num(m.m)}`, num(m.n)]));
  const serie: [string, number][] = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Date.UTC(anio, mes - 1 - i, 1));
    serie.push([MES3[d.getUTCMonth()], porMes.get(`${d.getUTCFullYear()}-${d.getUTCMonth() + 1}`) ?? 0]);
  }

  // Tipos: los más frecuentes con nombre y el resto en «Otro».
  const listaTipos: [string, number][] = tipos.filter((t) => t.tipo !== "Otro").slice(0, TIPOS_VISIBLES).map((t) => [t.tipo, num(t.n)]);
  const nombrados = new Set(listaTipos.map((t) => t[0]));
  const otro = tipos.filter((t) => !nombrados.has(t.tipo)).reduce((a, t) => a + num(t.n), 0);
  if (otro > 0) listaTipos.push(["Otro", otro]);

  const e = edad[0];
  const tramos = [e?.t0, e?.t1, e?.t2, e?.t3].map((n) => num(n ?? 0) || 0);

  // Problemas agrupados por visita, en el orden de la consulta.
  const grupos = new Map<string, DashboardAdm["probs"][number]>();
  for (const p of probs) {
    const k = sid(p.visita);
    const g = grupos.get(k);
    if (g) {
      if (!g[4].includes(p.tipo)) g[4].push(p.tipo);
      if (!g[5] && p.nota) g[5] = credencialesOcultas(p.nota);
    } else grupos.set(k, [p.folio, p.fecha, p.cliente, nombreLocal(p.sucursal, [p.cliente]), [p.tipo], credencialesOcultas(p.nota ?? "")]);
  }

  const act = [
    ...actTec.map((a) => ({ cuando: a.cuando, fila: [a.hora, a.quien ?? "Técnico", `${a.completa ? "completó" : "inició"} la visita <b>${esc(a.folio)}</b>`, "técnico"] as [string, string, string, string] })),
    ...actMia.map((a) => ({ cuando: a.cuando, fila: [a.hora, ctx.nombre, a.html, "yo"] as [string, string, string, string] })),
  ]
    .sort((a, b) => b.cuando.localeCompare(a.cuando))
    .slice(0, 15)
    .map((a) => a.fila);

  const t = totales[0];
  return {
    correo: ctx.correo,
    clientesActivos: num(t?.activos ?? 0),
    clientesInactivos: num(t?.inactivos ?? 0),
    sucursales: num(t?.sucursales ?? 0),
    malls: num(t?.malls ?? 0),
    cuentas: num(t?.cuentas ?? 0),
    problemas: num(t?.problemas ?? 0),
    meses: serie,
    tipos: listaTipos,
    top: top.map((x) => [x.nombre, num(x.n)]),
    edad: TRAMOS_EDAD.map(([nombre, color], i) => [nombre, tramos[i], color]),
    prox: prox.map((p) => [num(p.dias), p.minutos == null ? null : num(p.minutos), p.cliente, nombreLocal(p.sucursal, [p.cliente]), p.tecnico ?? "", p.motivo ?? "", p.estado === "EN_CURSO" ? "en_curso" : null]),
    probs: [...grupos.values()],
    act,
  };
}

// ── Mi cuenta (admin) ───────────────────────────────────────────────────────
/** Avisos por correo del equipo DMC (prototipo: AP_NTF), con su valor por defecto. */
const AVISOS_ADMIN = [
  { k: "clave", t: "Contraseñas pedidas", s: "Cuando alguien de un cliente pide recuperar su acceso", on: true },
  { k: "prob", t: "Problemas nuevos", s: "Cuando una visita deja un problema abierto", on: true },
  { k: "ctas", t: "Cuentas creadas por clientes", s: "Cuando un administrador del cliente crea una cuenta", on: false },
  { k: "sem", t: "Resumen semanal", s: "Los lunes a las 8:00, con lo más importante de la semana", on: true },
];

async function avisosGuardados(id: number): Promise<Record<string, boolean>> {
  const [f] = await consultar<{ avisos: string | null }>(
    AMBITO_ADMIN,
    `SELECT avisos_correo AS avisos FROM portal.notificacion_preferencia WHERE cuenta_tipo = 'E' AND cuenta_id = @id AND modo = 'admin'`,
    [["id", sql.BigInt, id]]
  );
  try {
    const v = f?.avisos ? (JSON.parse(f.avisos) as unknown) : {};
    return v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([, b]) => typeof b === "boolean")) : {};
  } catch {
    return {};
  }
}

async function perfilAdm(ctx: Contexto): Promise<PerfilAdm> {
  const id = idEquipo(ctx);
  if (!id) throw new SinPermiso();
  const [[f], avisos, foto] = await Promise.all([
    consultar<{ nombre: string | null; email: string; telefono: string | null; creado: string | null; acceso: string | null; roles: string | null }>(
      AMBITO_ADMIN,
      `SELECT u.nombre, u.email, u.telefono, ${F("u.creado_en")} AS creado, ${FH("u.ultimo_acceso_en")} AS acceso,
              (SELECT STRING_AGG(r.rol, ',') FROM seguridad.usuario_rol r WHERE r.usuario_id = u.id) AS roles
         FROM seguridad.usuario u WHERE u.id = @id`,
      [["id", sql.BigInt, id]]
    ),
    avisosGuardados(id).catch((err) => {
      log.warn("sql.perfilAdm.avisos", { usuarioId: ctx.cuentaId, err });
      return {} as Record<string, boolean>;
    }),
    // La foto del equipo (seguridad.usuario_foto, la de sys_tecnicos): se lee; cambiarla llega con la migración 020.
    consultar<{ mime: string; contenido: Buffer }>(AMBITO_ADMIN, `SELECT mime, contenido FROM seguridad.usuario_foto WHERE usuario_id = @id`, [["id", sql.BigInt, id]])
      .then((r) => (r[0]?.contenido ? `data:${r[0].mime};base64,${Buffer.from(r[0].contenido).toString("base64")}` : null))
      .catch(() => null),
  ]);
  const roles = (f?.roles ?? "").split(",");
  const tel = String(f?.telefono ?? "").replace(/\D/g, "").replace(/^56(?=\d{9}$)/, "");
  return {
    nombre: f?.nombre || ctx.nombre,
    correo: f?.email ?? ctx.correo,
    usuario: "",
    telefono: tel.length === 9 ? `${tel[0]} ${tel.slice(1, 5)} ${tel.slice(5)}` : (f?.telefono ?? ""),
    cargo: "",
    foto,
    rol: roles.includes("ADMIN") ? "Administrador DMC" : roles.includes("COORDINADOR") ? "Coordinación DMC" : "Equipo DMC",
    alcance: "Todos los clientes",
    creada: f?.creado ?? "",
    ingreso: f?.acceso ?? "",
    dosPasos: false,
    avisos: AVISOS_ADMIN.map((a) => ({ k: a.k, t: a.t, s: a.s, on: avisos[a.k] ?? a.on })),
  };
}

async function guardarAvisoAdm(ctx: Contexto, clave: string, activo: boolean): Promise<Resultado> {
  const id = idEquipo(ctx);
  if (!id) return fallo("Tu sesión terminó. Vuelve a ingresar.");
  if (!AVISOS_ADMIN.some((a) => a.k === clave)) return fallo("Ese aviso no existe.");
  try {
    const actual = await avisosGuardados(id);
    const nuevo = { ...Object.fromEntries(AVISOS_ADMIN.map((a) => [a.k, actual[a.k] ?? a.on])), [clave]: activo };
    await ejecutar(
      AMBITO_ADMIN,
      `UPDATE portal.notificacion_preferencia SET avisos_correo = @json, actualizado_en = SYSDATETIME() WHERE cuenta_tipo = 'E' AND cuenta_id = @id AND modo = 'admin';
       IF @@ROWCOUNT = 0 INSERT INTO portal.notificacion_preferencia (cuenta_tipo, cuenta_id, modo, cliente_id, avisos_correo) VALUES ('E', @id, 'admin', NULL, @json);`,
      [["json", sql.NVarChar(500), JSON.stringify(nuevo)], ["id", sql.BigInt, id]]
    );
    return bien(null);
  } catch (err) {
    log.error("sql.guardarAvisoAdm", { usuarioId: ctx.cuentaId, err });
    return fallo(mensajeBd());
  }
}

async function misCambiosAdm(ctx: Contexto): Promise<CambioPropio[]> {
  const id = idEquipo(ctx);
  if (!id) return [];
  const filas = await consultar<{ id: string; html: string; fecha: string; enlace: string | null }>(
    AMBITO_ADMIN,
    `SELECT TOP 50 n.id, n.html, ${FH("n.creado_en")} AS fecha, n.enlace
       FROM portal.notificacion n
      WHERE n.evento = 'mio' AND n.autor_tipo = 'E' AND n.autor_id = @id
      ORDER BY n.creado_en DESC, n.id DESC`,
    [["id", sql.BigInt, id]]
  );
  return filas.map((f) => ({ id: sid(f.id), html: f.html, fecha: f.fecha, enlace: f.enlace }));
}

// ── Logo del cliente (clientes.cliente_logo) ────────────────────────────────
/** Logo de los clientes desde el panel: se guarda como WebP cuadrado de 256 px (lib/server/logoCliente.ts). */
export function logoClienteSql(): Pick<Repos["clientes"], "subirLogoCliente" | "quitarLogoCliente"> {
  const notificaciones = reposNotificacionesSql();
  const clienteAdm = async (id: string) => {
    const n = idNum(id);
    if (!n) return null;
    const [c] = await consultar<{ nombre: string }>(AMBITO_ADMIN, `SELECT COALESCE(NULLIF(nombre_fantasia, N''), razon_social) AS nombre FROM clientes.cliente WHERE id = @id`, [["id", sql.BigInt, n]]);
    return c ? { n, nombre: c.nombre } : null;
  };
  const traducir = (ctx: Contexto, err: unknown, que: string): Resultado => {
    if (err instanceof LogoNoDisponible) return fallo("El logo todavía no está disponible en la base de datos.");
    log.error(`sql.${que}`, { usuarioId: ctx.cuentaId, err });
    return fallo(mensajeBd());
  };
  const cambio = (ctx: Contexto, html: string, enlace: string) => notificaciones.registrarCambio(ctx, html, enlace).catch((err) => log.warn("sql.logo.registrarCambio", { usuarioId: ctx.cuentaId, err }));
  return {
    async subirLogoCliente(ctx, id, img) {
      if (ctx.tipo !== "admin" || ctx.vistaCliente) return fallo("No tienes permiso para esto.");
      try {
        const c = await clienteAdm(id);
        if (!c) return fallo("No encontramos ese cliente.");
        const webp = await prepararLogo(img.bytes);
        if (!webp) return fallo("Usa una imagen PNG, JPG, WEBP o SVG de hasta 3 MB.");
        await guardarLogo(c.n, webp, idEquipo(ctx));
        await cambio(ctx, `cambiaste el logo de <b>${esc(c.nombre)}</b>`, `/panel/clientes/${c.n}`);
        return bien(null);
      } catch (err) {
        return traducir(ctx, err, "subirLogoCliente");
      }
    },
    async quitarLogoCliente(ctx, id) {
      if (ctx.tipo !== "admin" || ctx.vistaCliente) return fallo("No tienes permiso para esto.");
      try {
        const c = await clienteAdm(id);
        if (!c) return fallo("No encontramos ese cliente.");
        if (await quitarLogo(c.n)) await cambio(ctx, `quitaste el logo de <b>${esc(c.nombre)}</b>`, `/panel/clientes/${c.n}`);
        return bien(null);
      } catch (err) {
        return traducir(ctx, err, "quitarLogoCliente");
      }
    },
  };
}

// ── Repo del panel ──────────────────────────────────────────────────────────
const SIN_CORREO = "El envío de correos todavía no está conectado. Genera una contraseña temporal.";

export function reposPanelSql(listarCuentas: Repos["panel"]["listarCuentas"], listarRoles: Repos["panel"]["listarRoles"]): Repos["panel"] {
  const notificaciones = reposNotificacionesSql();

  /** «Mis cambios» del admin. Mejor esfuerzo: la acción ya se hizo y no debe fallar por esto. */
  const cambio = async (ctx: Contexto, html: string, enlace: string | null) => {
    try {
      await notificaciones.registrarCambio(ctx, html, enlace);
    } catch (err) {
      log.warn("sql.panel.registrarCambio", { usuarioId: ctx.cuentaId, err });
    }
  };

  /** Acción sobre una cuenta: exige admin, la ejecuta y deja la línea en «Mis cambios». */
  const sobreCuenta = async <T>(ctx: Contexto, id: string, fn: () => Promise<Resultado<T>>, texto: (nombre: string) => string, enlace: string | null = `/panel/cuentas?id=${id}`): Promise<Resultado<T>> => {
    soloAdmin(ctx);
    const r = await fn();
    if (r.ok) await cambio(ctx, texto(esc(await cuentasDelPanel.nombreDe(id).catch(() => ""))), enlace);
    return r;
  };

  return {
    async dashboard(ctx) {
      soloAdmin(ctx);
      return dashboardAdm(ctx);
    },
    async listarClientes(ctx) {
      soloAdmin(ctx);
      return clientesAdm();
    },
    async listarSucursales(ctx) {
      soloAdmin(ctx);
      return sucursalesAdm();
    },
    async comunas(ctx) {
      soloAdmin(ctx);
      const f = await consultar<{ comuna: string; region: string | null }>(
        AMBITO_ADMIN,
        `SELECT comuna, MAX(region) AS region FROM (
           SELECT comuna, region FROM clientes.sucursal WHERE comuna IS NOT NULL AND comuna <> N''
           UNION ALL
           SELECT comuna, region FROM clientes.mall WHERE comuna IS NOT NULL AND comuna <> N''
         ) x GROUP BY comuna ORDER BY comuna`
      );
      return Object.fromEntries(f.map((x) => [x.comuna, x.region ?? ""]));
    },
    async regiones(ctx) {
      soloAdmin(ctx);
      // Las 16 regiones de Chile siempre (para dar de alta en cualquiera), más las variantes escritas en los datos.
      const f = await consultar<{ region: string }>(
        AMBITO_ADMIN,
        `SELECT DISTINCT region FROM (SELECT region FROM clientes.sucursal UNION SELECT region FROM clientes.mall) x WHERE region IS NOT NULL AND region <> N''`
      ).catch((err) => {
        log.warn("sql.regiones", { usuarioId: ctx.cuentaId, err });
        return [] as { region: string }[];
      });
      return catalogoRegiones(f.map((x) => x.region));
    },
    listarCuentas: async (ctx) => {
      soloAdmin(ctx);
      return listarCuentas(ctx);
    },
    listarRoles: async (ctx) => {
      soloAdmin(ctx);
      return listarRoles(ctx);
    },
    // Solicitudes de contraseña: llegan con portal.solicitud_clave (migración 019).
    listarSolicitudes: async (ctx) => {
      soloAdmin(ctx);
      return [];
    },
    async crearCuenta(ctx, x: DatosCuentaAdm) {
      soloAdmin(ctx);
      const r = await cuentasDelPanel.crearCuenta(ctx, x);
      if (r.ok) await cambio(ctx, `creaste la cuenta de <b>${esc(String(x.nombre ?? "").trim())}</b>`, `/panel/cuentas?id=${r.datos.id}`);
      return r;
    },
    actualizarCuenta: (ctx, id, cambios: CambiosCuenta) =>
      sobreCuenta(ctx, id, () => cuentasDelPanel.actualizarCuenta(ctx, id, cambios), (n) =>
        "rol" in cambios ? `cambiaste el rol de <b>${n}</b>` : "alcance" in cambios ? `cambiaste lo que ve <b>${n}</b>` : `editaste los datos de <b>${n}</b>`
      ),
    enviarEnlaceClave: async (ctx) => {
      soloAdmin(ctx);
      return fallo(SIN_CORREO);
    },
    generarClaveTemporal: (ctx, id) => sobreCuenta(ctx, id, () => cuentasDelPanel.generarClaveTemporal(ctx, id), (n) => `generaste una contraseña temporal para <b>${n}</b>`),
    suspenderCuenta: (ctx, id) => sobreCuenta(ctx, id, () => cuentasDelPanel.suspenderCuenta(ctx, id), (n) => `suspendiste la cuenta de <b>${n}</b>`),
    reactivarCuenta: (ctx, id) => sobreCuenta(ctx, id, () => cuentasDelPanel.reactivarCuenta(ctx, id), (n) => `reactivaste la cuenta de <b>${n}</b>`),
    eliminarCuenta: (ctx, id) => sobreCuenta(ctx, id, () => cuentasDelPanel.eliminarCuenta(ctx, id), (n) => `eliminaste la cuenta de <b>${n}</b>`, null),
    atenderSolicitud: async (ctx) => {
      soloAdmin(ctx);
      return fallo(NO_CONECTADA);
    },
    async perfil(ctx) {
      soloAdmin(ctx);
      return perfilAdm(ctx);
    },
    // Nombre y correo del equipo son de sys_tecnicos (la app no tiene UPDATE sobre ellos); teléfono y cargo: migración 020.
    guardarPerfil: async (ctx) => {
      soloAdmin(ctx);
      return fallo(NO_CONECTADA);
    },
    async guardarAviso(ctx, clave, activo) {
      soloAdmin(ctx);
      return guardarAvisoAdm(ctx, clave, activo);
    },
    // Verificación en dos pasos: migración 020.
    dosPasos: async (ctx) => {
      soloAdmin(ctx);
      return fallo(NO_CONECTADA);
    },
    async misCambios(ctx) {
      soloAdmin(ctx);
      return misCambiosAdm(ctx);
    },
    async registrarCambio(ctx, html, enlace) {
      if (ctx.tipo !== "admin" || ctx.vistaCliente) return;
      await cambio(ctx, html, enlace);
    },
  };
}
