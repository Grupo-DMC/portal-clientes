import "server-only";
import sql from "mssql";
import { AMBITO_ADMIN, ambitoCliente, consultar } from "@/lib/data/contexto";
import type { Parametro } from "@/lib/data/sql";
import type { Contexto } from "../contratos/comun";
import type { ClienteAdm, PerfilAdm, SucursalAdm } from "../contratos/modulos";
import { SinPermiso } from "../errores";
import type { Repos } from "../repos";
import { F, FH, fallo, filtroAlcance, idNum, num, sid } from "./comun";
import { hoyChile } from "./tiempo";

// Contadores de la barra lateral y lecturas de la administración (equipo DMC).
// Las lecturas del panel van en ámbito «admin» (es_admin = 1): solo con sesión de equipo
// verificada, fuera de la vista cliente. Cada método vuelve a exigirlo.

const soloAdmin = (ctx: Contexto) => {
  if (ctx.tipo !== "admin" || ctx.vistaCliente) throw new SinPermiso();
};

// ── Navegación ──────────────────────────────────────────────────────────────
export function reposNavegacionSql(): Repos["navegacion"] {
  return {
    async contadoresCliente(ctx) {
      const cli = idNum(ctx.clienteId);
      if (!cli) return { sucursales: 0, visitas: 0, ticketsAbiertos: 0, trabajosSemana: 0, comercialPendiente: 0 };
      const params: Parametro[] = [["cliente", sql.BigInt, cli]];
      // El mismo filtro de alcance para varias columnas, con un solo parámetro.
      const sonda = filtroAlcance(ctx, "§", params);
      const alc = (col: string) => sonda.replace("§", col);
      const [f] = await consultar<{ sucursales: number; visitas: number; trabajos: number }>(
        ambitoCliente(cli),
        `SELECT (SELECT COUNT(*) FROM clientes.sucursal s WHERE s.cliente_id = @cliente AND s.activo = 1${alc("s.id")}) AS sucursales,
                (SELECT COUNT(*) FROM tecnico.visita v WHERE v.cliente_id = @cliente AND v.activo = 1${alc("v.sucursal_id")}) AS visitas,
                (SELECT COUNT(*) FROM tecnico.visita v WHERE v.cliente_id = @cliente AND v.activo = 1 AND v.estado = 'PROGRAMADA'
                    AND v.fecha_programada >= CAST(SYSDATETIME() AS date) AND v.fecha_programada < DATEADD(day, 7, CAST(SYSDATETIME() AS date))${alc("v.sucursal_id")}) AS trabajos`,
        params
      );
      // Tickets, cotizaciones y despachos no tienen fuente real todavía: 0, no un número inventado.
      return { sucursales: num(f?.sucursales), visitas: num(f?.visitas), ticketsAbiertos: 0, trabajosSemana: num(f?.trabajos), comercialPendiente: 0 };
    },
    async contadoresAdmin(ctx) {
      soloAdmin(ctx);
      const [f] = await consultar<{ clientes: number; sucursales: number; malls: number; cuentas: number; problemas: number; pidenFecha: number }>(
        AMBITO_ADMIN,
        `SELECT (SELECT COUNT(*) FROM clientes.cliente WHERE activo = 1) AS clientes,
                (SELECT COUNT(*) FROM clientes.sucursal WHERE activo = 1) AS sucursales,
                (SELECT COUNT(*) FROM clientes.mall WHERE activo = 1) AS malls,
                (SELECT COUNT(*) FROM seguridad.usuario_cliente WHERE activo = 1) AS cuentas,
                (SELECT COUNT(*) FROM tecnico.problema p JOIN tecnico.visita v ON v.id = p.visita_id WHERE v.activo = 1 AND p.estado <> 'RESUELTO') AS problemas,
                (SELECT COUNT(*) FROM portal.trabajo tr JOIN tecnico.visita v ON v.id = tr.visita_id
                  WHERE tr.estado = 'repr' AND v.activo = 1 AND v.estado = 'PROGRAMADA' AND v.fecha_programada >= CAST(SYSDATETIME() AS date)) AS pidenFecha`
      );
      return { ticketsVigentes: 0, trabajosPidenFecha: num(f?.pidenFecha), problemasAbiertos: num(f?.problemas), comercialPendiente: 0, clientes: num(f?.clientes), sucursales: num(f?.sucursales), malls: num(f?.malls), cuentas: num(f?.cuentas) };
    },
  };
}

// ── Administración: lecturas ────────────────────────────────────────────────
async function clientesAdm(): Promise<ClienteAdm[]> {
  const filas = await consultar<{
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
  );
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
    prueba: false,
    estado: f.activo ? "activo" : "inactivo",
    logo: null,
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
  for (const p of abiertos) (prob.get(sid(p.sucursal_id)) ?? prob.set(sid(p.sucursal_id), []).get(sid(p.sucursal_id))!).push({ tipo: p.tipo, folio: p.folio, fecha: p.fecha, nota: p.nota ?? "" });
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
    comuna: f.comuna,
    region: f.region,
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

const SIN_ADMIN = "Esta acción del panel todavía no está conectada a la base de datos real.";

export function reposPanelSql(listarCuentas: Repos["panel"]["listarCuentas"], listarRoles: Repos["panel"]["listarRoles"]): Repos["panel"] {
  return {
    async dashboard(ctx) {
      soloAdmin(ctx);
      // El dashboard del admin (gráficos, próximas visitas, actividad) llega en su etapa: no se rellena con ceros.
      throw new SinPermiso("El dashboard de administración todavía no está conectado a la base de datos real.");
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
      const f = await consultar<{ comuna: string; region: string }>(AMBITO_ADMIN, `SELECT DISTINCT comuna, region FROM clientes.sucursal WHERE comuna IS NOT NULL ORDER BY comuna`);
      return Object.fromEntries(f.map((x) => [x.comuna, x.region]));
    },
    async regiones(ctx) {
      soloAdmin(ctx);
      const f = await consultar<{ region: string }>(AMBITO_ADMIN, `SELECT DISTINCT region FROM clientes.sucursal WHERE region IS NOT NULL ORDER BY region`);
      return f.map((x) => x.region);
    },
    listarCuentas: async (ctx) => {
      soloAdmin(ctx);
      return listarCuentas(ctx);
    },
    listarRoles: async (ctx) => {
      soloAdmin(ctx);
      return listarRoles(ctx);
    },
    listarSolicitudes: async (ctx) => {
      soloAdmin(ctx);
      return [];
    },
    crearCuenta: async () => fallo(SIN_ADMIN),
    actualizarCuenta: async () => fallo(SIN_ADMIN),
    enviarEnlaceClave: async () => fallo(SIN_ADMIN),
    generarClaveTemporal: async () => fallo(SIN_ADMIN),
    suspenderCuenta: async () => fallo(SIN_ADMIN),
    reactivarCuenta: async () => fallo(SIN_ADMIN),
    eliminarCuenta: async () => fallo(SIN_ADMIN),
    atenderSolicitud: async () => fallo(SIN_ADMIN),
    async perfil(ctx): Promise<PerfilAdm> {
      soloAdmin(ctx);
      const id = idNum(ctx.cuentaId.replace(/^e/, ""));
      if (!id) throw new SinPermiso();
      const [f] = await consultar<{ nombre: string | null; email: string; telefono: string | null; creado: string | null; acceso: string | null }>(
        AMBITO_ADMIN,
        `SELECT u.nombre, u.email, u.telefono, ${F("u.creado_en")} AS creado, ${FH("u.ultimo_acceso_en")} AS acceso FROM seguridad.usuario u WHERE u.id = @id`,
        [["id", sql.BigInt, id]]
      );
      return {
        nombre: f?.nombre ?? ctx.nombre, correo: f?.email ?? ctx.correo, usuario: "", telefono: f?.telefono ?? "", cargo: "", foto: null,
        rol: "Administrador DMC", alcance: "Todos los clientes", creada: f?.creado ?? hoyChile(), ingreso: f?.acceso ?? "", dosPasos: false, avisos: [],
      };
    },
    guardarPerfil: async () => fallo(SIN_ADMIN),
    guardarAviso: async () => fallo(SIN_ADMIN),
    dosPasos: async () => fallo(SIN_ADMIN),
    misCambios: async () => [],
    registrarCambio: async () => undefined,
  };
}
