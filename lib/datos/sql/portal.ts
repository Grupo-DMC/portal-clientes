import "server-only";
import sql from "mssql";
import { ambitoCliente, consultar, enTransaccion } from "@/lib/data/contexto";
import { logoDe } from "@/lib/server/logoCliente";
import type { Parametro } from "@/lib/data/sql";
import type { Contexto } from "../contratos/comun";
import type { Cliente, EstadoProblema, EstadoSucursal, EstadoTrabajo, EstadoVisita, Evidencia, Garantia, Sucursal, Trabajo, Visita, VisitaDetalle } from "../contratos/modulos";
import type { FiltrosVisitas, Repos } from "../repos";
import { rutEnmascarado, rutNormalizado, rutParaMostrar } from "../reglas/rut";
import { claveMall, credencialesOcultas, normalizar } from "../reglas/texto";
import { bien, F, fallo, filtroAlcance, idNum, MIN, num, sid } from "./comun";
import { hoyChile } from "./tiempo";

// Clientes, sucursales, visitas y trabajos planificados del portal, desde DMC_Core.
//
// TODAS las consultas de este archivo:
//   - corren en el ámbito del cliente de la sesión (lib/data/contexto.ts: la base
//     recibe cliente_id con sp_set_session_context y su RLS filtra),
//   - y además filtran ellas mismas por cliente_id y por el alcance de la cuenta.
// El cliente sale del Contexto (la sesión), nunca de un argumento del front.

/** Cliente de la sesión (o el que mira el admin en la vista cliente). null = no hay cliente: no se consulta nada. */
const clienteDe = (ctx: Contexto): number | null => idNum(ctx.clienteId);

/** ¿La sucursal está en el alcance de la cuenta? */
const enAlcance = (ctx: Contexto, sucursalId: string) => !ctx.sucursales || ctx.sucursales.has(sucursalId);

// ── Clientes ────────────────────────────────────────────────────────────────
interface FilaCliente {
  id: string; nombre: string | null; razon: string; rut: string; activo: boolean; plan: boolean | null;
  marcas: string | null; sucursales: number; cuentas: number; visitas_anio: number; ultima: string | null;
}

export async function leerCliente(ctx: Contexto): Promise<Cliente | null> {
  const cli = clienteDe(ctx);
  if (!cli) return null;
  const [f] = await consultar<FilaCliente>(
    ambitoCliente(cli),
    `SELECT c.id, c.nombre_fantasia AS nombre, c.razon_social AS razon, c.rut, c.activo, c.plan_calibracion AS [plan],
            (SELECT STRING_AGG(m.nombre, '|') WITHIN GROUP (ORDER BY m.nombre) FROM clientes.marca m WHERE m.cliente_id = c.id AND m.activo = 1) AS marcas,
            (SELECT COUNT(*) FROM clientes.sucursal s WHERE s.cliente_id = c.id AND s.activo = 1) AS sucursales,
            (SELECT COUNT(*) FROM seguridad.usuario_cliente u WHERE u.cliente_id = c.id AND u.activo = 1) AS cuentas,
            (SELECT COUNT(*) FROM tecnico.visita v WHERE v.cliente_id = c.id AND v.activo = 1 AND v.estado = 'COMPLETADA'
                AND v.fecha_programada >= DATEFROMPARTS(YEAR(SYSDATETIME()), 1, 1)) AS visitas_anio,
            (SELECT ${F("MAX(v.fecha_programada)")} FROM tecnico.visita v WHERE v.cliente_id = c.id AND v.activo = 1 AND v.estado = 'COMPLETADA') AS ultima
       FROM clientes.cliente c
      WHERE c.id = @cliente`,
    [["cliente", sql.BigInt, cli]]
  );
  if (!f) return null;
  return {
    id: sid(f.id),
    nombre: f.nombre || f.razon,
    razonSocial: f.razon,
    rut: f.rut,
    marcas: f.marcas ? f.marcas.split("|") : [],
    sucursales: num(f.sucursales),
    cuentas: num(f.cuentas),
    visitasAnio: num(f.visitas_anio),
    ultimaVisita: f.ultima,
    planCalibracion: Boolean(f.plan),
    prueba: false,
    estado: f.activo ? "activo" : "inactivo",
    // Logo guardado desde el panel (clientes.cliente_logo), leído en el ámbito del cliente. Sin logo: la inicial.
    logo: await logoDe(ambitoCliente(cli), cli).catch(() => null),
  };
}

/** Plan de garantía: meses de la sucursal (o del cliente) contados desde la instalación (plan §9.2 P23). null = sin datos. */
async function leerGarantia(ctx: Contexto): Promise<Garantia | null> {
  const cli = clienteDe(ctx);
  if (!cli) return null;
  const params: Parametro[] = [["cliente", sql.BigInt, cli]];
  const alcance = filtroAlcance(ctx, "s.id", params);
  const [g] = await consultar<{ n: number; inicio: string | null; fin: string | null; minimo: number | null; maximo: number | null; plan: boolean | null }>(
    ambitoCliente(cli),
    `SELECT COUNT(*) AS n, ${F("MIN(s.fecha_instalacion)")} AS inicio,
            ${F("MAX(DATEADD(month, COALESCE(s.garantia_meses, c.garantia_meses), s.fecha_instalacion))")} AS fin,
            MIN(COALESCE(s.garantia_meses, c.garantia_meses)) AS minimo, MAX(COALESCE(s.garantia_meses, c.garantia_meses)) AS maximo,
            MAX(CAST(c.plan_calibracion AS int)) AS [plan]
       FROM clientes.sucursal s
       JOIN clientes.cliente c ON c.id = s.cliente_id
      WHERE s.cliente_id = @cliente AND s.activo = 1 AND s.fecha_instalacion IS NOT NULL
        AND COALESCE(s.garantia_meses, c.garantia_meses) IS NOT NULL${alcance}`,
    params
  );
  if (!g || !num(g.n) || !g.inicio || !g.fin) return null;
  const meses = g.minimo === g.maximo ? `${num(g.maximo)} meses` : `${num(g.minimo)} a ${num(g.maximo)} meses`;
  return {
    nombre: "Garantía de instalación",
    inicio: g.inicio,
    fin: g.fin,
    cobertura: `Garantía de ${meses} desde la instalación de cada sucursal${g.plan ? ", con plan de calibración" : ""}.`,
    sucursales: num(g.n),
  };
}

// ── Sucursales ──────────────────────────────────────────────────────────────
interface FilaSucursal {
  id: string; cliente_id: string; nombre: string; marca: string; codigo: string | null; mall: string | null;
  direccion: string | null; direccion_mall: string | null; comuna: string; region: string; ultima: string | null; problemas: number;
}

const SELECT_SUCURSAL = `SELECT s.id, s.cliente_id, s.nombre, m.nombre AS marca, s.codigo, ml.nombre AS mall,
       s.direccion, ml.direccion AS direccion_mall, s.comuna, s.region,
       (SELECT ${F("MAX(v.fecha_programada)")} FROM tecnico.visita v WHERE v.sucursal_id = s.id AND v.activo = 1 AND v.estado = 'COMPLETADA') AS ultima,
       (SELECT COUNT(*) FROM tecnico.problema p JOIN tecnico.visita v ON v.id = p.visita_id
         WHERE v.sucursal_id = s.id AND v.activo = 1 AND p.estado <> 'RESUELTO') AS problemas
  FROM clientes.sucursal s
  JOIN clientes.marca m ON m.id = s.marca_id
  LEFT JOIN clientes.mall ml ON ml.id = s.mall_id`;

function aSucursal(f: FilaSucursal): Sucursal {
  const estado: EstadoSucursal = num(f.problemas) > 0 ? "observaciones" : "operativa";
  return {
    id: sid(f.id),
    clienteId: sid(f.cliente_id),
    nombre: f.nombre,
    marca: f.marca,
    codigo: f.codigo ?? "",
    mall: f.mall,
    direccion: f.direccion || f.direccion_mall || "",
    comuna: f.comuna,
    region: f.region,
    estado,
    ultimaVisita: f.ultima,
    // Los tickets no tienen fuente en la base todavía (tickets.* está vacío y es de sys_tickets).
    ticketsAbiertos: 0,
    ticketsAlta: 0,
  };
}

async function leerSucursales(ctx: Contexto, id?: number): Promise<Sucursal[]> {
  const cli = clienteDe(ctx);
  if (!cli) return [];
  const params: Parametro[] = [["cliente", sql.BigInt, cli]];
  let donde = "WHERE s.cliente_id = @cliente AND s.activo = 1";
  if (id !== undefined) {
    donde += " AND s.id = @id";
    params.push(["id", sql.BigInt, id]);
  }
  donde += filtroAlcance(ctx, "s.id", params);
  const filas = await consultar<FilaSucursal>(ambitoCliente(cli), `${SELECT_SUCURSAL} ${donde} ORDER BY s.nombre`, params);
  return filas.map(aSucursal);
}

// ── Visitas ─────────────────────────────────────────────────────────────────
interface FilaVisita {
  id: string; folio: string; sucursal_id: string; cliente_id: string; fecha: string; estado_bd: string;
  ini_prog: number | null; ini: number | null; fin: number | null; tiene_acta: number;
  motivo: string; tec_id: string; tec: string; ay_id: string | null; ay: string | null;
  fotos: number; videos: number; observaciones: string | null; solicitado: string | null;
  r_nombre: string | null; r_cargo: string | null;
  f_nombre: string | null; f_rut: string | null;
}

/**
 * Estado de la visita para el cliente. La base tiene PROGRAMADA, EN_CURSO, COMPLETADA, PENDIENTE,
 * REAGENDADA, CANCELADA y CANCELADA_ADMIN. PENDIENTE solo cuenta como realizada si ya tiene acta
 * (visita_ejecucion); REAGENDADA sigue programada. [Decisión a validar: informe de cierre.]
 */
export function estadoVisita(bd: string, tieneActa: boolean): EstadoVisita {
  switch (bd) {
    case "COMPLETADA":
      return "completada";
    case "EN_CURSO":
      return "en curso";
    case "CANCELADA":
    case "CANCELADA_ADMIN":
      return "cancelada";
    case "PENDIENTE":
      return tieneActa ? "completada" : "programada";
    default:
      return "programada";
  }
}

const ESTADO_PROBLEMA: Record<string, EstadoProblema> = { ABIERTO: "abierto", AGENDADO: "agendado", PENDIENTE: "repuesto", RESUELTO: "resuelto" };

const SELECT_VISITA = `SELECT v.id, v.folio, v.sucursal_id, v.cliente_id, ${F("v.fecha_programada")} AS fecha, v.estado AS estado_bd,
       ${MIN("v.hora_programada")} AS ini_prog, ${MIN("e.hora_inicio")} AS ini, ${MIN("e.hora_termino")} AS fin,
       CASE WHEN e.visita_id IS NULL THEN 0 ELSE 1 END AS tiene_acta,
       cm.nombre AS motivo, t.id AS tec_id, t.nombre_completo AS tec, ta.id AS ay_id, ta.nombre_completo AS ay,
       (SELECT COUNT(*) FROM tecnico.visita_foto f WHERE f.visita_id = v.id AND f.activo = 1 AND f.interno = 0 AND f.contenido IS NOT NULL) AS fotos,
       (SELECT COUNT(*) FROM tecnico.visita_video vv WHERE vv.visita_id = v.id AND vv.activo = 1 AND vv.interno = 0 AND vv.subida_completa = 1) AS videos,
       e.observaciones, v.trabajo_solicitado AS solicitado, e.responsable_nombre AS r_nombre, e.responsable_cargo AS r_cargo,
       (SELECT TOP 1 fi.nombre FROM tecnico.visita_firma fi WHERE fi.visita_id = v.id AND fi.rol = 'TIENDA' ORDER BY fi.firmado_en DESC) AS f_nombre,
       (SELECT TOP 1 fi.rut FROM tecnico.visita_firma fi WHERE fi.visita_id = v.id AND fi.rol = 'TIENDA' ORDER BY fi.firmado_en DESC) AS f_rut
  FROM tecnico.visita v
  JOIN tecnico.tecnico t ON t.id = v.tecnico_id
  LEFT JOIN tecnico.tecnico ta ON ta.id = v.tecnico_ayudante_id
  JOIN tecnico.catalogo_motivo cm ON cm.codigo = v.motivo_codigo
  LEFT JOIN tecnico.visita_ejecucion e ON e.visita_id = v.id`;

function aVisita(ctx: Contexto, f: FilaVisita, trabajos: string[], problemas: { tipo: string; estado: string }[]): Visita {
  const tieneActa = num(f.tiene_acta) === 1;
  const ini = f.ini ?? f.ini_prog ?? 0;
  const fin = f.fin ?? (tieneActa ? ini : ini + 60);
  const rut = f.f_rut ? (rutNormalizado(f.f_rut) ?? f.f_rut) : "";
  return {
    folio: f.folio,
    sucursalId: sid(f.sucursal_id),
    clienteId: sid(f.cliente_id),
    fecha: f.fecha,
    inicio: num(ini),
    termino: num(fin),
    motivo: f.motivo,
    tecnico: { id: sid(f.tec_id), nombre: f.tec },
    ayudante: f.ay_id ? { id: sid(f.ay_id), nombre: f.ay ?? "" } : null,
    trabajos,
    problemas,
    firma: f.f_nombre ? { nombre: f.f_nombre, cargo: f.r_cargo ?? "", rut: rutParaMostrar({ completo: rut || null, enmascarado: rutEnmascarado(rut) }, ctx.rutCompleto) } : null,
    fotos: num(f.fotos),
    videos: num(f.videos),
    notas: credencialesOcultas(f.observaciones ?? ""),
    estado: estadoVisita(f.estado_bd, tieneActa),
  };
}

/** Trabajos y problemas de las visitas del cliente, agrupados por visita. */
async function hijasDeVisitas(cli: number, ids: string[]) {
  const trabajos = new Map<string, string[]>();
  const problemas = new Map<string, { tipo: string; estado: string }[]>();
  if (!ids.length) return { trabajos, problemas };
  const params: Parametro[] = [["cliente", sql.BigInt, cli], ["ids", sql.NVarChar(sql.MAX), JSON.stringify(ids.map(Number))]];
  const [tr, pr] = await Promise.all([
    consultar<{ visita_id: string; nombre: string }>(
      ambitoCliente(cli),
      `SELECT vt.visita_id, ct.nombre
         FROM tecnico.visita_trabajo vt
         JOIN tecnico.visita v ON v.id = vt.visita_id
         JOIN tecnico.catalogo_trabajo ct ON ct.codigo = vt.trabajo_codigo
        WHERE v.cliente_id = @cliente AND v.activo = 1 AND vt.activo = 1
          AND vt.visita_id IN (SELECT CAST([value] AS bigint) FROM OPENJSON(@ids))
        ORDER BY vt.visita_id, vt.orden`,
      params
    ),
    consultar<{ visita_id: string; tipo: string; estado: string }>(
      ambitoCliente(cli),
      `SELECT p.visita_id, cp.nombre AS tipo, p.estado
         FROM tecnico.problema p
         JOIN tecnico.visita v ON v.id = p.visita_id
         JOIN tecnico.catalogo_problema cp ON cp.codigo = p.tipo_codigo
        WHERE v.cliente_id = @cliente AND v.activo = 1
          AND p.visita_id IN (SELECT CAST([value] AS bigint) FROM OPENJSON(@ids))
        ORDER BY p.visita_id, p.orden`,
      params
    ),
  ]);
  for (const t of tr) (trabajos.get(sid(t.visita_id)) ?? trabajos.set(sid(t.visita_id), []).get(sid(t.visita_id))!).push(t.nombre);
  for (const p of pr) (problemas.get(sid(p.visita_id)) ?? problemas.set(sid(p.visita_id), []).get(sid(p.visita_id))!).push({ tipo: p.tipo, estado: ESTADO_PROBLEMA[p.estado] ?? "abierto" });
  return { trabajos, problemas };
}

async function leerVisitas(ctx: Contexto, f: FiltrosVisitas = {}, folio?: string): Promise<{ filas: FilaVisita[]; visitas: Visita[] }> {
  const cli = clienteDe(ctx);
  if (!cli) return { filas: [], visitas: [] };
  const params: Parametro[] = [["cliente", sql.BigInt, cli]];
  let donde = "WHERE v.cliente_id = @cliente AND v.activo = 1";
  if (folio !== undefined) {
    donde += " AND v.folio = @folio";
    params.push(["folio", sql.VarChar(16), folio.slice(0, 16)]);
  }
  if (f.anio != null && Number.isInteger(f.anio)) {
    donde += " AND YEAR(v.fecha_programada) = @anio";
    params.push(["anio", sql.Int, f.anio]);
  }
  const sucursal = f.sucursal ? idNum(f.sucursal) : null;
  if (f.sucursal && sucursal === null) return { filas: [], visitas: [] };
  if (sucursal !== null) {
    donde += " AND v.sucursal_id = @sucursal";
    params.push(["sucursal", sql.BigInt, sucursal]);
  }
  const tecnico = f.tecnico ? idNum(f.tecnico) : null;
  if (tecnico !== null) {
    donde += " AND (v.tecnico_id = @tecnico OR v.tecnico_ayudante_id = @tecnico)";
    params.push(["tecnico", sql.BigInt, tecnico]);
  }
  if (f.desde && /^\d{4}-\d{2}-\d{2}$/.test(f.desde)) {
    donde += " AND v.fecha_programada >= @desde";
    params.push(["desde", sql.Date, f.desde]);
  }
  if (f.hasta && /^\d{4}-\d{2}-\d{2}$/.test(f.hasta)) {
    donde += " AND v.fecha_programada <= @hasta";
    params.push(["hasta", sql.Date, f.hasta]);
  }
  donde += filtroAlcance(ctx, "v.sucursal_id", params);

  const filas = await consultar<FilaVisita>(ambitoCliente(cli), `${SELECT_VISITA} ${donde} ORDER BY v.fecha_programada, v.hora_programada, v.id`, params);
  const { trabajos, problemas } = await hijasDeVisitas(cli, filas.map((x) => sid(x.id)));
  let visitas = filas.map((x) => aVisita(ctx, x, trabajos.get(sid(x.id)) ?? [], problemas.get(sid(x.id)) ?? []));

  // Filtros que dependen del estado calculado o de la sucursal (región, comuna, mall, texto libre).
  if (f.estado) visitas = visitas.filter((v) => v.estado === f.estado);
  if (f.region || f.comuna || f.mall || f.q) {
    const suc = new Map((await leerSucursales(ctx)).map((s) => [s.id, s]));
    const q = normalizar((f.q ?? "").trim());
    visitas = visitas.filter((v) => {
      const s = suc.get(v.sucursalId);
      return (
        (!f.region || s?.region === f.region) &&
        (!f.comuna || s?.comuna === f.comuna) &&
        (!f.mall || (!!s?.mall && claveMall(s.mall) === f.mall)) &&
        (!q || normalizar([v.folio, s?.nombre, s?.mall, s?.comuna, v.tecnico.nombre, v.ayudante?.nombre, v.motivo].filter(Boolean).join(" ")).includes(q))
      );
    });
  }
  const permitidos = new Set(visitas.map((v) => v.folio));
  return { filas: filas.filter((x) => permitidos.has(x.folio)), visitas };
}

async function leerEvidencia(ctx: Contexto, visitaId: string): Promise<Evidencia[]> {
  const cli = clienteDe(ctx);
  const id = idNum(visitaId);
  if (!cli || !id) return [];
  const params: Parametro[] = [["cliente", sql.BigInt, cli], ["visita", sql.BigInt, id]];
  const [fotos, videos] = await Promise.all([
    consultar<{ id: string; etiqueta: string | null }>(
      ambitoCliente(cli),
      `SELECT f.id, f.etiqueta FROM tecnico.visita_foto f JOIN tecnico.visita v ON v.id = f.visita_id
        WHERE v.cliente_id = @cliente AND v.id = @visita AND v.activo = 1 AND f.activo = 1 AND f.interno = 0 AND f.contenido IS NOT NULL
        ORDER BY f.orden, f.id`,
      params
    ),
    consultar<{ id: string; etiqueta: string | null; duracion_seg: number | null }>(
      ambitoCliente(cli),
      `SELECT vv.id, vv.etiqueta, vv.duracion_seg FROM tecnico.visita_video vv JOIN tecnico.visita v ON v.id = vv.visita_id
        WHERE v.cliente_id = @cliente AND v.id = @visita AND v.activo = 1 AND vv.activo = 1 AND vv.interno = 0 AND vv.subida_completa = 1
        ORDER BY vv.orden, vv.id`,
      params
    ),
  ]);
  const dos = (n: number) => String(n).padStart(2, "0");
  return [
    ...fotos.map((f, i) => ({ id: `foto:${sid(f.id)}`, tipo: "foto" as const, nombre: f.etiqueta?.trim() || `Foto ${dos(i + 1)}.jpg`, duracion: null })),
    ...videos.map((v, i) => ({ id: `video:${sid(v.id)}`, tipo: "video" as const, nombre: v.etiqueta?.trim() || `Video ${dos(i + 1)}.mp4`, duracion: v.duracion_seg == null ? null : num(v.duracion_seg) })),
  ];
}

// ── Trabajos planificados ───────────────────────────────────────────────────
interface FilaTrabajo {
  id: string; folio: string; sucursal_id: string; cliente_id: string; fecha: string; hora: string | null;
  motivo: string; tec_id: string; tec: string; ay_id: string | null; ay: string | null;
  estado: string | null; duracion_min: number | null; pedido_fecha: string | null; pedido_motivo: string | null;
}

async function leerTrabajos(ctx: Contexto, rango?: { desde?: string; hasta?: string }, soloId?: number): Promise<Trabajo[]> {
  const cli = clienteDe(ctx);
  if (!cli) return [];
  const params: Parametro[] = [["cliente", sql.BigInt, cli]];
  let donde = "WHERE v.cliente_id = @cliente AND v.activo = 1 AND v.estado = 'PROGRAMADA'";
  if (soloId !== undefined) {
    donde += " AND v.id = @id";
    params.push(["id", sql.BigInt, soloId]);
  } else if (rango?.desde && /^\d{4}-\d{2}-\d{2}$/.test(rango.desde)) {
    donde += " AND v.fecha_programada >= @desde";
    params.push(["desde", sql.Date, rango.desde]);
  } else {
    donde += " AND v.fecha_programada >= CAST(SYSDATETIME() AS date)";
  }
  if (rango?.hasta && /^\d{4}-\d{2}-\d{2}$/.test(rango.hasta)) {
    donde += " AND v.fecha_programada <= @hasta";
    params.push(["hasta", sql.Date, rango.hasta]);
  }
  donde += filtroAlcance(ctx, "v.sucursal_id", params);

  const filas = await consultar<FilaTrabajo>(
    ambitoCliente(cli),
    `SELECT v.id, v.folio, v.sucursal_id, v.cliente_id, ${F("v.fecha_programada")} AS fecha, CONVERT(varchar(8), v.hora_programada, 108) AS hora,
            cm.nombre AS motivo, t.id AS tec_id, t.nombre_completo AS tec, ta.id AS ay_id, ta.nombre_completo AS ay,
            tr.estado, tr.duracion_min, ${F("tr.pedido_fecha")} AS pedido_fecha, tr.pedido_motivo
       FROM tecnico.visita v
       JOIN tecnico.tecnico t ON t.id = v.tecnico_id
       LEFT JOIN tecnico.tecnico ta ON ta.id = v.tecnico_ayudante_id
       JOIN tecnico.catalogo_motivo cm ON cm.codigo = v.motivo_codigo
       LEFT JOIN portal.trabajo tr ON tr.visita_id = v.id
      ${donde}
      ORDER BY v.fecha_programada, v.hora_programada, v.id`,
    params
  );
  const { trabajos } = await hijasDeVisitas(cli, filas.map((x) => sid(x.id)));
  return filas.map((f) => ({
    id: sid(f.id),
    clienteId: sid(f.cliente_id),
    sucursalId: sid(f.sucursal_id),
    origen: "plan" as const,
    referencia: f.folio,
    titulo: f.motivo,
    tareas: trabajos.get(sid(f.id)) ?? [],
    // Sin hora programada la visita es de «todo el día»: se entrega a las 00:00.
    inicio: `${f.fecha}T${f.hora ?? "00:00:00"}`,
    duracion: f.duracion_min == null ? 60 : num(f.duracion_min),
    tecnico: { id: sid(f.tec_id), nombre: f.tec },
    apoyo: f.ay_id ? { id: sid(f.ay_id), nombre: f.ay ?? "" } : null,
    estado: (f.estado ?? "prop") as EstadoTrabajo,
    pedido: f.pedido_fecha && f.pedido_motivo ? { fecha: f.pedido_fecha, motivo: f.pedido_motivo } : null,
    ticketId: null,
  }));
}

/** Id numérico de la cuenta de la sesión («c123»). */
const cuentaNum = (ctx: Contexto): number | null => idNum(ctx.cuentaId.replace(/^c/, ""));

async function accionTrabajo(ctx: Contexto, id: string, cambio: "conf" | "repr", pedido?: { fecha: string; motivo: string }) {
  const cli = clienteDe(ctx);
  const visita = idNum(id);
  const cuenta = cuentaNum(ctx);
  if (!cli || !visita || !cuenta) return fallo("No encontramos ese trabajo.");
  const [t] = await leerTrabajos(ctx, undefined, visita);
  // Una visita de otro cliente o fuera del alcance de la cuenta no aparece: responde como si no existiera.
  if (!t || !enAlcance(ctx, t.sucursalId)) return fallo("No encontramos ese trabajo.");
  if (cambio === "repr" && (!pedido?.fecha || pedido.fecha < hoyChile())) return fallo("Elige una fecha desde hoy.", { fecha: "Elige una fecha desde hoy." });

  await enTransaccion(ambitoCliente(cli), async (tx) => {
    const p: Parametro[] = [
      ["visita", sql.BigInt, visita], ["cliente", sql.BigInt, cli], ["cuenta", sql.BigInt, cuenta], ["estado", sql.VarChar(4), cambio],
      ["pfecha", sql.Date, cambio === "repr" ? pedido?.fecha || null : null], ["pmotivo", sql.NVarChar(300), cambio === "repr" ? pedido?.motivo ?? null : null],
    ];
    const n = await tx.ejecutar(
      `UPDATE portal.trabajo SET estado = @estado, actualizado_en = SYSDATETIME(),
              confirmado_en = CASE WHEN @estado = 'conf' THEN SYSDATETIME() ELSE NULL END,
              confirmado_por = CASE WHEN @estado = 'conf' THEN @cuenta ELSE NULL END,
              pedido_fecha = @pfecha, pedido_motivo = @pmotivo,
              pedido_en = CASE WHEN @estado = 'repr' THEN SYSDATETIME() ELSE NULL END,
              pedido_por = CASE WHEN @estado = 'repr' THEN @cuenta ELSE NULL END
        WHERE visita_id = @visita AND cliente_id = @cliente`,
      p
    );
    if (!n.filas) {
      await tx.ejecutar(
        `INSERT INTO portal.trabajo (visita_id, cliente_id, estado, confirmado_en, confirmado_por, pedido_fecha, pedido_motivo, pedido_en, pedido_por)
         VALUES (@visita, @cliente, @estado, CASE WHEN @estado = 'conf' THEN SYSDATETIME() END, CASE WHEN @estado = 'conf' THEN @cuenta END,
                 @pfecha, @pmotivo, CASE WHEN @estado = 'repr' THEN SYSDATETIME() END, CASE WHEN @estado = 'repr' THEN @cuenta END)`,
        p
      );
    }
    await tx.ejecutar(
      `INSERT INTO portal.trabajo_evento (visita_id, cliente_id, tipo, texto, actor)
       VALUES (@visita, @cliente, @tipo, @texto, @actor)`,
      [
        ["visita", sql.BigInt, visita], ["cliente", sql.BigInt, cli],
        ["tipo", sql.VarChar(14), cambio === "conf" ? "CONFIRMADO" : "PIDE_FECHA"],
        ["texto", sql.NVarChar(300), cambio === "conf" ? "El cliente confirmó la fecha." : `El cliente pide otra fecha: ${pedido?.motivo ?? ""}`.slice(0, 300)],
        ["actor", sql.NVarChar(120), ctx.nombre],
      ]
    );
    if (cambio === "repr") {
      // Aviso para el equipo DMC (evento «repr» de la campana del admin).
      await tx.ejecutar(
        `INSERT INTO portal.notificacion (cliente_id, destino, evento, actor_nombre, html, sub, enlace)
         VALUES (@cliente, 'ADMIN', 'repr', @actor, @html, @sub, '/panel/trabajos-planificados')`,
        [
          ["cliente", sql.BigInt, cli], ["actor", sql.NVarChar(120), ctx.nombre],
          ["html", sql.NVarChar(1000), `<b>${t.referencia}</b>: un cliente pide otra fecha`],
          ["sub", sql.NVarChar(300), (pedido?.motivo ?? "").slice(0, 300)],
        ]
      );
    }
  });
  return bien(null);
}

// ── Repos ───────────────────────────────────────────────────────────────────
export function reposPortalSql(): Pick<Repos, "clientes" | "sucursales" | "visitas" | "trabajos"> & { leerEvidencia: typeof leerEvidencia; leerVisitas: typeof leerVisitas } {
  return {
    leerEvidencia,
    leerVisitas,
    clientes: {
      obtenerCliente: leerCliente,
      obtenerGarantia: leerGarantia,
      crearCliente: async () => fallo("Crear clientes se activa con PORTAL_MAESTROS_EDITABLE y todavía no está conectado."),
      actualizarCliente: async () => fallo("Editar clientes se activa con PORTAL_MAESTROS_EDITABLE y todavía no está conectado."),
      desactivarCliente: async () => fallo("Editar clientes se activa con PORTAL_MAESTROS_EDITABLE y todavía no está conectado."),
      activarCliente: async () => fallo("Editar clientes se activa con PORTAL_MAESTROS_EDITABLE y todavía no está conectado."),
      subirLogoCliente: async () => fallo("El logo todavía no está conectado."),
      quitarLogoCliente: async () => fallo("El logo todavía no está conectado."),
    },
    sucursales: {
      listarSucursales: (ctx) => leerSucursales(ctx),
      async detalleSucursal(ctx, id) {
        const n = idNum(id);
        return n ? ((await leerSucursales(ctx, n))[0] ?? null) : null;
      },
      crearSucursal: async () => fallo("Editar sucursales se activa con PORTAL_MAESTROS_EDITABLE y todavía no está conectado."),
      actualizarSucursal: async () => fallo("Editar sucursales se activa con PORTAL_MAESTROS_EDITABLE y todavía no está conectado."),
      desactivarSucursal: async () => fallo("Editar sucursales se activa con PORTAL_MAESTROS_EDITABLE y todavía no está conectado."),
      activarSucursal: async () => fallo("Editar sucursales se activa con PORTAL_MAESTROS_EDITABLE y todavía no está conectado."),
    },
    visitas: {
      async listarVisitas(ctx, filtros = {}) {
        return (await leerVisitas(ctx, filtros)).visitas;
      },
      async detalleVisita(ctx, folio): Promise<VisitaDetalle | null> {
        const { filas, visitas } = await leerVisitas(ctx, {}, String(folio));
        const v = visitas[0];
        const f = filas[0];
        if (!v || !f) return null;
        const evidencia = await leerEvidencia(ctx, sid(f.id));
        return {
          ...v,
          solicitado: credencialesOcultas(f.solicitado ?? ""),
          origen: v.motivo === "Visita de calibración" ? "Plan de calibración" : "Coordinado por Grupo DMC",
          observaciones: credencialesOcultas(f.observaciones ?? ""),
          evidencia,
        };
      },
      async listarEvidencia(ctx, folio) {
        const { filas } = await leerVisitas(ctx, {}, String(folio));
        return filas[0] ? leerEvidencia(ctx, sid(filas[0].id)) : [];
      },
    },
    trabajos: {
      listarTrabajos: (ctx, rango) => leerTrabajos(ctx, rango),
      confirmarTrabajo: (ctx, id) => accionTrabajo(ctx, id, "conf"),
      pedirOtraFecha: (ctx, id, pedido) => accionTrabajo(ctx, id, "repr", pedido),
      agendarTrabajo: async () => fallo("Agendar trabajos se activa con PORTAL_AGENDA_EDITABLE y todavía no está conectado."),
      marcarConfirmado: async () => fallo("Esta acción del panel todavía no está conectada."),
      reprogramarTrabajo: async () => fallo("Reprogramar se activa con PORTAL_AGENDA_EDITABLE y todavía no está conectado."),
      cancelarTrabajo: async () => fallo("Cancelar se activa con PORTAL_AGENDA_EDITABLE y todavía no está conectado."),
    },
  };
}
