import "server-only";
import bcrypt from "bcryptjs";
import { randomInt, randomUUID } from "node:crypto";
import sql from "mssql";
import { AMBITO_ADMIN, AMBITO_LOGIN, ambitoCliente, ambitoDe, consultar, ejecutar, enTransaccion, escribirYLeer } from "@/lib/data/contexto";
import type { Parametro } from "@/lib/data/sql";
import { log } from "@/lib/log";
import { mantenimientoDmc } from "@/lib/mantenimiento";
import type { Alcance, Contexto, Permiso, Resultado } from "../contratos/comun";
import { PERMISOS } from "../contratos/comun";
import type { CuentaDemo, CuentaPortal, EstadoCuenta, Perfil, RolPortal, SesionAbierta } from "../contratos/modulos";
import type { CambiosCuenta, DatosCuenta, DatosCuentaAdm, Repos } from "../repos";
import { correoValido, evaluarClave, telDigitos, telFormato, usuarioValido } from "../reglas/texto";
import { bien, F, fallo, idNum, NO_CONECTADA, num, sid } from "./comun";

// Cuentas del portal, sesiones, perfil y auditoría, sobre DMC_Core.
//
//   Ids de cuenta que ve el resto de la app: «c123» (seguridad.usuario_cliente.id)
//   y «e45» (seguridad.usuario.id, equipo DMC). Es lo que va en la cookie (`d`).
//
//   Cada cliente tiene sus propios roles (portal.rol); una cuenta solo puede tener
//   un rol de SU cliente (llave foránea compuesta). El alcance (todo, regiones o
//   sucursales) sale de portal.cuenta_region / portal.cuenta_sucursal.
//
// Eliminar una cuenta es una baja lógica (activo = 0 y motivo «Eliminada desde el
// portal»): la app no tiene DELETE sobre seguridad.usuario_cliente.

const ELIMINADA = "Eliminada desde el portal";
const ROLES_PANEL = ["ADMIN", "COORDINADOR"];
const BCRYPT_COSTO = 12;

export const idCuentaCliente = (n: number | string) => `c${n}`;
export const idCuentaEquipo = (n: number | string) => `e${n}`;

function parsearCuenta(id: string): { tipo: "c" | "e"; n: number } | null {
  const m = /^([ce])(\d{1,15})$/.exec(String(id ?? ""));
  if (!m) return null;
  const n = Number(m[2]);
  return Number.isSafeInteger(n) && n > 0 ? { tipo: m[1] as "c" | "e", n } : null;
}

/** Id numérico de la cuenta de cliente de la sesión, o null si la sesión no es de un cliente. */
function cuentaClienteDe(ctx: Contexto): number | null {
  const p = parsearCuenta(ctx.cuentaId);
  return p?.tipo === "c" ? p.n : null;
}

/** Contraseña temporal de 12 caracteres con mayúscula, minúscula, número y símbolo. */
function claveTemporal(): string {
  const A = "ABCDEFGHJKLMNPQRSTUVWXYZ", a = "abcdefghijkmnpqrstuvwxyz", n = "23456789", s = "#$%&*+?!", todo = A + a + n + s;
  const r = (m: string) => m[randomInt(m.length)];
  const c = [r(A), r(a), r(n), r(s)];
  while (c.length < 12) c.push(r(todo));
  for (let i = c.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [c[i], c[j]] = [c[j], c[i]];
  }
  return c.join("");
}

// ── Cuenta de la sesión ─────────────────────────────────────────────────────
interface FilaBase {
  id: string; cliente_id: string; email: string; nombre: string | null; activo: boolean; motivo: string | null; ultimo: string | null;
  cli: string | null; cli_activo: boolean; rol_id: string | null; alcance_tipo: string | null; usuario: string | null; telefono: string | null;
}

/** Datos de la cuenta de cliente. Se lee en ámbito de login: todavía no se sabe de qué cliente es. */
async function baseCliente(id: number): Promise<FilaBase | null> {
  const [f] = await consultar<FilaBase>(
    AMBITO_LOGIN,
    `SELECT u.id, u.cliente_id, u.email, u.nombre, u.activo, u.motivo_inactivo AS motivo, ${F("u.ultimo_acceso_en")} AS ultimo,
            COALESCE(c.nombre_fantasia, c.razon_social) AS cli, c.activo AS cli_activo,
            pc.rol_id, pc.alcance_tipo, pc.usuario, pc.telefono
       FROM seguridad.usuario_cliente u
       JOIN clientes.cliente c ON c.id = u.cliente_id
       LEFT JOIN portal.cuenta pc ON pc.cuenta_id = u.id
      WHERE u.id = @id`,
    [["id", sql.BigInt, id]]
  );
  return f ?? null;
}

async function textoAlcance(cli: number, tipo: string, regiones: string[], sucursales: number[]): Promise<string> {
  if (tipo === "regiones") return regiones.length === 1 ? `Región ${regiones[0]}` : `${regiones.length} regiones`;
  if (tipo === "sucursales") {
    if (sucursales.length === 1) {
      const [s] = await consultar<{ nombre: string }>(ambitoCliente(cli), `SELECT nombre FROM clientes.sucursal WHERE id = @s AND cliente_id = @cliente`, [["s", sql.BigInt, sucursales[0]], ["cliente", sql.BigInt, cli]]);
      return s?.nombre ?? "1 sucursal";
    }
    return `${sucursales.length} sucursales`;
  }
  return "Todas las tiendas";
}

async function alcanceDe(cli: number, cuenta: number, tipo: string): Promise<Alcance> {
  if (tipo === "regiones") {
    const r = await consultar<{ region: string }>(ambitoCliente(cli), `SELECT region FROM portal.cuenta_region WHERE cuenta_id = @c AND cliente_id = @cliente ORDER BY region`, [["c", sql.BigInt, cuenta], ["cliente", sql.BigInt, cli]]);
    return { t: "regiones", v: r.map((x) => x.region) };
  }
  if (tipo === "sucursales") {
    const r = await consultar<{ sucursal_id: string }>(ambitoCliente(cli), `SELECT sucursal_id FROM portal.cuenta_sucursal WHERE cuenta_id = @c AND cliente_id = @cliente ORDER BY sucursal_id`, [["c", sql.BigInt, cuenta], ["cliente", sql.BigInt, cli]]);
    return { t: "sucursales", v: r.map((x) => sid(x.sucursal_id)) };
  }
  return { t: "todo", v: [] };
}

async function cuentaDeSesion(cuentaId: string): ReturnType<Repos["cuentas"]["cuentaDeSesion"]> {
  const p = parsearCuenta(cuentaId);
  if (!p) return null;

  if (p.tipo === "e") {
    const [u] = await consultar<{ id: string; email: string; nombre: string | null; activo: boolean; roles: string | null }>(
      AMBITO_ADMIN,
      `SELECT u.id, u.email, u.nombre, u.activo, (SELECT STRING_AGG(r.rol, ',') FROM seguridad.usuario_rol r WHERE r.usuario_id = u.id) AS roles
         FROM seguridad.usuario u WHERE u.id = @id`,
      [["id", sql.BigInt, p.n]]
    );
    if (!u) return null;
    const entra = mantenimientoDmc() || (u.roles ?? "").split(",").some((r) => ROLES_PANEL.includes(r));
    const cuenta: CuentaDemo = { id: idCuentaEquipo(u.id), tipo: "admin", nombre: u.nombre ?? u.email, rolTexto: (u.roles ?? "").split(",").includes("ADMIN") ? "Administrador DMC" : "Coordinación DMC", correo: u.email, usuario: null, clienteNombre: null, alcanceTexto: "Todos los clientes" };
    return { cuenta, clienteId: null, rolId: null, alcance: null, permisos: [], estado: u.activo && entra ? "activa" : "suspendida" };
  }

  const b = await baseCliente(p.n);
  if (!b) return null;
  const cli = num(b.cliente_id);
  let permisos: string[] = [];
  let rolCodigo: string | null = null;
  let rolNombre = "";
  let alcance: Alcance = { t: "todo", v: [] };
  let invitada = false;
  if (b.rol_id) {
    const rol = idNum(b.rol_id)!;
    const [r, perm, alc, inv] = await Promise.all([
      consultar<{ codigo: string; nombre: string }>(ambitoCliente(cli), `SELECT codigo, nombre FROM portal.rol WHERE id = @r AND cliente_id = @cliente`, [["r", sql.BigInt, rol], ["cliente", sql.BigInt, cli]]),
      consultar<{ permiso: string }>(ambitoCliente(cli), `SELECT permiso FROM portal.rol_permiso WHERE rol_id = @r AND cliente_id = @cliente`, [["r", sql.BigInt, rol], ["cliente", sql.BigInt, cli]]),
      alcanceDe(cli, p.n, b.alcance_tipo ?? "todo"),
      consultar<{ n: number }>(
        ambitoCliente(cli),
        `SELECT COUNT(*) AS n FROM portal.cuenta_token WHERE cuenta_id = @c AND cliente_id = @cliente AND tipo = 'INVITACION' AND usado_en IS NULL AND expira_en > SYSDATETIME()`,
        [["c", sql.BigInt, p.n], ["cliente", sql.BigInt, cli]]
      ),
    ]);
    rolCodigo = r[0]?.codigo ?? null;
    rolNombre = r[0]?.nombre ?? "";
    permisos = perm.map((x) => x.permiso);
    alcance = alc;
    invitada = num(inv[0]?.n) > 0 && !b.ultimo;
  }
  const texto = await textoAlcance(cli, alcance.t, alcance.t === "regiones" ? alcance.v : [], alcance.t === "sucursales" ? alcance.v.map(Number) : []);
  const estado = !b.activo || !b.cli_activo ? "suspendida" : invitada ? "invitada" : "activa";
  const cuenta: CuentaDemo = { id: idCuentaCliente(b.id), tipo: "cliente", nombre: b.nombre ?? b.email, rolTexto: rolNombre, correo: b.email, usuario: b.usuario, clienteNombre: b.cli, alcanceTexto: texto };
  return { cuenta, clienteId: sid(b.cliente_id), rolId: rolCodigo, alcance: b.rol_id ? alcance : null, permisos, estado };
}

/** Ids de sucursal que ve un alcance dentro de su cliente (null = todas). */
async function sucursalesDeAlcance(clienteId: string, alcance: Alcance): Promise<string[] | null> {
  const cli = idNum(clienteId);
  if (!cli) return [];
  if (!alcance || alcance.t === "todo") return null;
  if (alcance.t === "regiones") {
    if (!alcance.v.length) return [];
    const r = await consultar<{ id: string }>(
      ambitoCliente(cli),
      `SELECT id FROM clientes.sucursal WHERE cliente_id = @cliente AND activo = 1 AND region IN (SELECT [value] FROM OPENJSON(@regiones))`,
      [["cliente", sql.BigInt, cli], ["regiones", sql.NVarChar(sql.MAX), JSON.stringify(alcance.v)]]
    );
    return r.map((x) => sid(x.id));
  }
  const ids = alcance.v.map(idNum).filter((n): n is number => n !== null);
  if (!ids.length) return [];
  const r = await consultar<{ id: string }>(
    ambitoCliente(cli),
    `SELECT id FROM clientes.sucursal WHERE cliente_id = @cliente AND activo = 1 AND id IN (SELECT CAST([value] AS bigint) FROM OPENJSON(@ids))`,
    [["cliente", sql.BigInt, cli], ["ids", sql.NVarChar(sql.MAX), JSON.stringify(ids)]]
  );
  return r.map((x) => sid(x.id));
}

// ── Listas de cuentas y roles ───────────────────────────────────────────────
interface FilaCuentaLista {
  id: string; cliente_id: string; nombre: string | null; email: string; activo: boolean; ultimo: string | null; creada: string | null;
  usuario: string | null; telefono: string | null; rol: string | null; alcance_tipo: string | null; por_dmc: boolean | null; creada_por: string | null; invitada: number;
}

async function listarCuentasDe(ctx: Contexto, clienteFiltro?: number | null): Promise<CuentaPortal[]> {
  const ambito = ambitoDe(ctx);
  const cli = ambito.k === "cliente" ? ambito.clienteId : (clienteFiltro ?? null);
  const params: Parametro[] = [["eliminada", sql.NVarChar(200), ELIMINADA]];
  let donde = "WHERE ISNULL(u.motivo_inactivo, N'') <> @eliminada";
  if (cli) {
    donde += " AND u.cliente_id = @cliente";
    params.push(["cliente", sql.BigInt, cli]);
  }
  const filas = await consultar<FilaCuentaLista>(
    ambito,
    `SELECT u.id, u.cliente_id, u.nombre, u.email, u.activo, ${F("u.ultimo_acceso_en")} AS ultimo, ${F("u.creado_en")} AS creada,
            pc.usuario, pc.telefono, r.codigo AS rol, pc.alcance_tipo, pc.creada_por_dmc AS por_dmc, pc.creada_por,
            CASE WHEN u.ultimo_acceso_en IS NULL AND EXISTS (SELECT 1 FROM portal.cuenta_token t WHERE t.cuenta_id = u.id AND t.tipo = 'INVITACION' AND t.usado_en IS NULL AND t.expira_en > SYSDATETIME()) THEN 1 ELSE 0 END AS invitada
       FROM seguridad.usuario_cliente u
       LEFT JOIN portal.cuenta pc ON pc.cuenta_id = u.id
       LEFT JOIN portal.rol r ON r.id = pc.rol_id
      ${donde}
      ORDER BY u.activo DESC, u.nombre`,
    params
  );
  if (!filas.length) return [];

  const porCliente = new Set(filas.map((f) => num(f.cliente_id)));
  const regiones = new Map<string, string[]>();
  const sucursales = new Map<string, string[]>();
  const bitacora = new Map<string, { fecha: string; texto: string }[]>();
  for (const c of porCliente) {
    const [rg, sc, bt] = await Promise.all([
      consultar<{ cuenta_id: string; region: string }>(ambito, `SELECT cuenta_id, region FROM portal.cuenta_region WHERE cliente_id = @cliente ORDER BY region`, [["cliente", sql.BigInt, c]]),
      consultar<{ cuenta_id: string; sucursal_id: string }>(ambito, `SELECT cuenta_id, sucursal_id FROM portal.cuenta_sucursal WHERE cliente_id = @cliente ORDER BY sucursal_id`, [["cliente", sql.BigInt, c]]),
      consultar<{ cuenta_id: string; fecha: string; texto: string }>(ambito, `SELECT TOP 300 cuenta_id, ${F("fecha")} AS fecha, texto FROM portal.cuenta_bitacora WHERE cliente_id = @cliente ORDER BY fecha DESC, id DESC`, [["cliente", sql.BigInt, c]]),
    ]);
    for (const x of rg) (regiones.get(sid(x.cuenta_id)) ?? regiones.set(sid(x.cuenta_id), []).get(sid(x.cuenta_id))!).push(x.region);
    for (const x of sc) (sucursales.get(sid(x.cuenta_id)) ?? sucursales.set(sid(x.cuenta_id), []).get(sid(x.cuenta_id))!).push(sid(x.sucursal_id));
    for (const x of bt) {
      const l = bitacora.get(sid(x.cuenta_id)) ?? bitacora.set(sid(x.cuenta_id), []).get(sid(x.cuenta_id))!;
      if (l.length < 8) l.push({ fecha: x.fecha, texto: x.texto });
    }
  }
  return filas.map((f): CuentaPortal => {
    const tipo = f.alcance_tipo ?? "todo";
    const estado: EstadoCuenta = !f.activo ? "suspendida" : num(f.invitada) ? "invitada" : "activa";
    return {
      id: idCuentaCliente(f.id),
      clienteId: sid(f.cliente_id),
      nombre: f.nombre ?? f.email,
      correo: f.email,
      usuario: f.usuario,
      telefono: f.telefono ? telFormato(telDigitos(f.telefono).slice(2)) : "",
      rolId: f.rol ?? "",
      alcance: tipo === "regiones" ? { t: "regiones", v: regiones.get(sid(f.id)) ?? [] } : tipo === "sucursales" ? { t: "sucursales", v: sucursales.get(sid(f.id)) ?? [] } : { t: "todo", v: [] },
      estado,
      creadaPorDmc: Boolean(f.por_dmc),
      creadaPor: f.creada_por ?? "",
      creada: f.creada ?? "",
      ultimoIngreso: f.ultimo,
      bitacora: bitacora.get(sid(f.id)) ?? [],
    };
  });
}

async function listarRolesDe(ctx: Contexto): Promise<RolPortal[]> {
  const ambito = ambitoDe(ctx);
  const cli = idNum(ctx.clienteId);
  // Sin cliente solo pregunta el equipo DMC (panel): ve los roles de todos los clientes.
  if (!cli && ambito.k !== "admin") return [];
  const donde = cli ? "WHERE cliente_id = @cliente" : "WHERE 1 = 1";
  const params: Parametro[] = cli ? [["cliente", sql.BigInt, cli]] : [];
  const [todos, permisos] = await Promise.all([
    consultar<{ id: string; codigo: string; nombre: string; descripcion: string; alcance: string; es_base: boolean }>(
      ambito,
      `SELECT id, codigo, nombre, descripcion, alcance, es_base FROM portal.rol ${donde} AND activo = 1 ORDER BY es_base DESC, cliente_id, id`,
      params
    ),
    consultar<{ rol_id: string; permiso: string }>(ambito, `SELECT rol_id, permiso FROM portal.rol_permiso ${donde}`, params),
  ]);
  // Los roles base se repiten en cada cliente con el mismo código: uno por código.
  const vistos = new Set<string>();
  const roles = todos.filter((r) => !vistos.has(r.codigo) && Boolean(vistos.add(r.codigo)));
  return roles.map((r) => ({
    id: r.codigo,
    nombre: r.nombre,
    descripcion: r.descripcion,
    alcance: r.alcance as RolPortal["alcance"],
    permisos: permisos.filter((p) => sid(p.rol_id) === sid(r.id) && (PERMISOS as readonly string[]).includes(p.permiso)).map((p) => p.permiso as Permiso),
    base: Boolean(r.es_base),
  }));
}

// ── Gestión de cuentas de la empresa del cliente ────────────────────────────
async function bitacoraDe(tx: { ejecutar: (t: string, p?: Parametro[]) => Promise<unknown> }, cli: number, cuenta: number, texto: string, actor: string) {
  await tx.ejecutar(`INSERT INTO portal.cuenta_bitacora (cuenta_id, cliente_id, texto, actor) VALUES (@c, @cliente, @texto, @actor)`, [
    ["c", sql.BigInt, cuenta], ["cliente", sql.BigInt, cli], ["texto", sql.NVarChar(300), texto.slice(0, 300)], ["actor", sql.NVarChar(120), actor],
  ]);
}

/** Cuenta de la propia empresa y dentro del alcance de quien pregunta. */
async function cuentaPropia(ctx: Contexto, id: string): Promise<{ cli: number; n: number; fila: CuentaPortal } | { error: string }> {
  const p = parsearCuenta(id);
  const cli = idNum(ctx.clienteId);
  if (!p || p.tipo !== "c" || !cli) return { error: "No encontramos esa cuenta." };
  if (idCuentaCliente(p.n) === ctx.cuentaId) return { error: "Tu propia cuenta se cambia en Mi perfil." };
  const fila = (await listarCuentasDe(ctx, cli)).find((c) => c.id === id);
  if (!fila || fila.clienteId !== String(cli)) return { error: "No encontramos esa cuenta." };
  // Un jefe de zona solo toca cuentas de tiendas que él ve.
  if (ctx.sucursales && fila.alcance.t === "sucursales" && !fila.alcance.v.every((s) => ctx.sucursales!.has(s))) return { error: "No encontramos esa cuenta." };
  if (ctx.sucursales && fila.alcance.t !== "sucursales") return { error: "No encontramos esa cuenta." };
  return { cli, n: p.n, fila };
}

async function crearCuenta(ctx: Contexto, x: DatosCuenta) {
  const cli = idNum(ctx.clienteId);
  if (!cli) return fallo("No hay un cliente para crear la cuenta.");
  if (x.entrega === "inv") return fallo("El envío de invitaciones por correo todavía no está conectado. Elige «Generar contraseña temporal».");
  const roles = await listarRolesDe(ctx);
  const rol = roles.find((r) => r.id === x.rol);
  if (!rol || rol.id === "r-adm") return fallo("Elige un tipo de cuenta válido.");

  const campos: Record<string, string> = {};
  const loc = rol.id === "r-local";
  const usuario = (x.usuario ?? "").trim().toLowerCase();
  const nombre = (x.nombre ?? "").trim().replace(/\s+/g, " ");
  const correo = x.correo.trim().toLowerCase();
  const tel = telDigitos(x.telefono ?? "");
  if (loc && !usuarioValido(usuario)) campos.usuario = "Usa de 4 a 40 letras, números, punto o guion, sin espacios.";
  if (!loc && nombre.length < 3) campos.nombre = "Escribe nombre y apellido.";
  if (!correoValido(correo)) campos.correo = "Revisa el formato del correo.";
  if (tel && tel.length !== 9) campos.telefono = "Debe tener 9 dígitos.";

  let alcance: Alcance = { t: "todo", v: [] };
  if (rol.alcance === "una") {
    const s = idNum(x.tienda);
    if (!s || (ctx.sucursales && !ctx.sucursales.has(String(s)))) campos.tienda = "Elige la tienda.";
    else alcance = { t: "sucursales", v: [String(s)] };
  } else if (rol.alcance !== "todo") {
    const regs = (x.regiones ?? []).map((g) => String(g)).filter(Boolean);
    if (!regs.length) campos.regiones = "Marca al menos una región.";
    alcance = { t: "regiones", v: regs };
  } else if (ctx.sucursales) return fallo("Solo un administrador con todas las tiendas crea cuentas con todas las tiendas.");
  if (Object.keys(campos).length) return fallo("Revisa los datos marcados.", campos);

  try {
    const r = await insertarCuenta(ctx, cli, { rol: rol.id, loc, usuario, nombre: loc ? `Local ${usuario}` : nombre, correo, tel, alcance, porDmc: false });
    return bien({ id: idCuentaCliente(r.id), claveTemporal: r.clave });
  } catch (e) {
    if (e instanceof ErrorCampo) return fallo("Revisa los datos marcados.", e.campos);
    log.error("sql.crearCuenta", { usuarioId: ctx.cuentaId, err: e });
    return fallo("No pudimos crear la cuenta. Inténtalo de nuevo.");
  }
}

interface CuentaNueva {
  rol: string;
  /** Cuenta de local: entra con usuario. */
  loc: boolean;
  usuario: string;
  nombre: string;
  correo: string;
  /** 9 dígitos o "". */
  tel: string;
  alcance: Alcance;
  porDmc: boolean;
}

/**
 * Crea la cuenta (seguridad.usuario_cliente + portal.cuenta + alcance + bitácora) con una
 * contraseña temporal, en una transacción en el ámbito del cliente. Lanza ErrorCampo si choca
 * con otra cuenta. Devuelve el id y la clave (que se muestra UNA vez; se guarda solo su hash).
 */
async function insertarCuenta(ctx: Contexto, cli: number, x: CuentaNueva): Promise<{ id: number; clave: string }> {
  const clave = claveTemporal();
  const hash = await bcrypt.hash(clave, BCRYPT_COSTO);
  const { rol, loc, usuario, nombre, correo, tel, alcance } = x;
  await exigirCuentaLibre({ correo, nombre, usuario: loc ? usuario : null });
  const id = await enTransaccion(ambitoCliente(cli), async (tx) => {
    // La tienda ya tiene una cuenta de ese tipo (una por tienda para local y jefe de tienda).
    if (alcance.t === "sucursales" && (rol === "r-local" || rol === "r-tienda")) {
      const ocupada = await tx.consultar<{ n: number }>(
        `SELECT COUNT(*) AS n FROM portal.cuenta_sucursal cs JOIN portal.cuenta c ON c.cuenta_id = cs.cuenta_id AND c.cliente_id = cs.cliente_id
           JOIN portal.rol r ON r.id = c.rol_id JOIN seguridad.usuario_cliente u ON u.id = c.cuenta_id
          WHERE cs.cliente_id = @cliente AND cs.sucursal_id = @s AND r.codigo = @rol AND u.activo = 1`,
        [["cliente", sql.BigInt, cli], ["s", sql.BigInt, Number(alcance.v[0])], ["rol", sql.VarChar(30), rol]]
      );
      if (num(ocupada[0]?.n) > 0) throw new ErrorCampo({ tienda: `Esa tienda ya tiene ${loc ? "cuenta de local" : "jefe de tienda"}.` });
    }
    const nuevo = await tx.consultar<{ id: string }>(
      `INSERT INTO seguridad.usuario_cliente (cliente_id, email, nombre, password_hash, activo, debe_cambiar_password)
       OUTPUT inserted.id
       VALUES (@cliente, @email, @nombre, @hash, 1, 1)`,
      [["cliente", sql.BigInt, cli], ["email", sql.NVarChar(254), correo], ["nombre", sql.NVarChar(120), nombre], ["hash", sql.NVarChar(255), hash]]
    );
    const cuenta = num(nuevo[0].id);
    await tx.ejecutar(
      `INSERT INTO portal.cuenta (cuenta_id, cliente_id, rol_id, usuario, telefono, alcance_tipo, creada_por_dmc, creada_por)
       SELECT @c, @cliente, r.id, @usuario, @tel, @alc, @dmc, @por FROM portal.rol r WHERE r.cliente_id = @cliente AND r.codigo = @rol`,
      [
        ["c", sql.BigInt, cuenta], ["cliente", sql.BigInt, cli], ["usuario", sql.NVarChar(40), loc ? usuario : null],
        ["tel", sql.VarChar(12), tel.length === 9 ? `+56${tel}` : null], ["alc", sql.VarChar(10), alcance.t], ["dmc", sql.Bit, x.porDmc], ["por", sql.NVarChar(120), ctx.nombre], ["rol", sql.VarChar(30), rol],
      ]
    );
    if (alcance.t === "regiones") {
      for (const g of alcance.v) await tx.ejecutar(`INSERT INTO portal.cuenta_region (cuenta_id, cliente_id, region) VALUES (@c, @cliente, @r)`, [["c", sql.BigInt, cuenta], ["cliente", sql.BigInt, cli], ["r", sql.NVarChar(80), g]]);
    } else if (alcance.t === "sucursales") {
      for (const s of alcance.v) await tx.ejecutar(`INSERT INTO portal.cuenta_sucursal (cuenta_id, cliente_id, sucursal_id) VALUES (@c, @cliente, @s)`, [["c", sql.BigInt, cuenta], ["cliente", sql.BigInt, cli], ["s", sql.BigInt, Number(s)]]);
    }
    await bitacoraDe(tx, cli, cuenta, `Cuenta creada por ${ctx.nombre} con contraseña temporal`, ctx.nombre);
    return cuenta;
  });
  return { id, clave };
}

class ErrorCampo extends Error {
  constructor(public campos: Record<string, string>) {
    super("campos");
  }
}

/**
 * Correo y usuario son únicos en TODO el portal, y en ámbito de cliente el Row-Level Security
 * oculta las cuentas de los demás: se cuentan en ámbito de login (solo abre las tablas de
 * cuentas). `cuenta` es la que se está editando. Lanza ErrorCampo (también si no caben en
 * seguridad.usuario_cliente). Si dos altas se cruzan, el índice único igual lo impide.
 */
async function exigirCuentaLibre(x: { correo: string; nombre: string; usuario?: string | null; cuenta?: number }): Promise<void> {
  if (x.correo.length > 160) throw new ErrorCampo({ correo: "El correo es demasiado largo (máximo 160 caracteres)." });
  if (x.nombre.length > 120) throw new ErrorCampo({ nombre: "El nombre es demasiado largo (máximo 120 caracteres)." });
  const [f] = await consultar<{ correo: number; usuario: number }>(
    AMBITO_LOGIN,
    `SELECT (SELECT COUNT(*) FROM seguridad.usuario_cliente WHERE email = @email AND id <> @c) + (SELECT COUNT(*) FROM seguridad.usuario WHERE email = @email) AS correo,
            (SELECT COUNT(*) FROM portal.cuenta WHERE usuario = @u AND cuenta_id <> @c) AS usuario`,
    [["email", sql.NVarChar(160), x.correo], ["u", sql.NVarChar(40), x.usuario ?? null], ["c", sql.BigInt, x.cuenta ?? 0]]
  );
  if (num(f?.correo) > 0) throw new ErrorCampo({ correo: "Ese correo ya tiene una cuenta en el portal." });
  if (num(f?.usuario) > 0) throw new ErrorCampo({ usuario: "Ese usuario ya existe." });
}

/** Mismos elementos, sin importar el orden. */
const mismos = (x: readonly string[], y: readonly string[]) => x.length === y.length && [...x].sort().join("|") === [...y].sort().join("|");

async function actualizarCuenta(ctx: Contexto, id: string, cambios: CambiosCuenta): Promise<Resultado<{ aviso?: string }>> {
  const c = await cuentaPropia(ctx, id);
  if ("error" in c) return fallo(c.error);
  const { cli, n, fila } = c;
  try {
    if ("rol" in cambios) {
      const roles = await listarRolesDe(ctx);
      const rol = roles.find((r) => r.id === cambios.rol);
      // Solo el equipo DMC (desde el panel) asigna el rol de administrador del cliente.
      if (!rol || (rol.id === "r-adm" && ctx.tipo !== "admin")) return fallo("Elige un tipo de cuenta válido.");
      // Sin cambios no hay bitácora ni aviso (como el prototipo).
      if (rol.id === fila.rolId) return bien({});
      // Un tipo que ve todo deja la cuenta con todas las tiendas; si lo que ve no calza con el nuevo tipo, se pide elegirlo.
      const aTodo = rol.alcance === "todo" && fila.alcance.t !== "todo";
      await enTransaccion(ambitoCliente(cli), async (tx) => {
        await tx.ejecutar(`UPDATE pc SET rol_id = r.id FROM portal.cuenta pc JOIN portal.rol r ON r.cliente_id = pc.cliente_id AND r.codigo = @rol WHERE pc.cuenta_id = @c AND pc.cliente_id = @cliente`, [["rol", sql.VarChar(30), rol.id], ["c", sql.BigInt, n], ["cliente", sql.BigInt, cli]]);
        if (aTodo) {
          await tx.ejecutar(`DELETE FROM portal.cuenta_region WHERE cuenta_id = @c AND cliente_id = @cliente`, [["c", sql.BigInt, n], ["cliente", sql.BigInt, cli]]);
          await tx.ejecutar(`DELETE FROM portal.cuenta_sucursal WHERE cuenta_id = @c AND cliente_id = @cliente`, [["c", sql.BigInt, n], ["cliente", sql.BigInt, cli]]);
          await tx.ejecutar(`UPDATE portal.cuenta SET alcance_tipo = 'todo' WHERE cuenta_id = @c AND cliente_id = @cliente`, [["c", sql.BigInt, n], ["cliente", sql.BigInt, cli]]);
        }
        await bitacoraDe(tx, cli, n, `${ctx.nombre} cambió el tipo de cuenta a ${rol.nombre}`, ctx.nombre);
      });
      const unaOk = fila.alcance.t === "sucursales" && fila.alcance.v.length === 1;
      if ((rol.alcance === "una" && !unaOk) || (rol.alcance === "varias" && fila.alcance.t === "todo")) return bien({ aviso: rol.alcance === "una" ? "Ahora elige su tienda" : "Ahora elige sus tiendas" });
      return bien({ aviso: "Tipo de cuenta actualizado" });
    }
    if ("alcance" in cambios) {
      const a = cambios.alcance;
      if (ctx.sucursales && a.t !== "sucursales") return fallo("Solo un administrador con todas las tiendas asigna tiendas o regiones completas.");
      if (a.t === "sucursales" && ctx.sucursales && !a.v.every((s) => ctx.sucursales!.has(String(s)))) return fallo("Elige solo tiendas que tú ves.");
      if (fila.alcance.t === a.t && mismos(fila.alcance.v, a.v.map(String))) return bien({});
      await enTransaccion(ambitoCliente(cli), async (tx) => {
        await tx.ejecutar(`DELETE FROM portal.cuenta_region WHERE cuenta_id = @c AND cliente_id = @cliente`, [["c", sql.BigInt, n], ["cliente", sql.BigInt, cli]]);
        await tx.ejecutar(`DELETE FROM portal.cuenta_sucursal WHERE cuenta_id = @c AND cliente_id = @cliente`, [["c", sql.BigInt, n], ["cliente", sql.BigInt, cli]]);
        await tx.ejecutar(`UPDATE portal.cuenta SET alcance_tipo = @t WHERE cuenta_id = @c AND cliente_id = @cliente`, [["t", sql.VarChar(10), a.t], ["c", sql.BigInt, n], ["cliente", sql.BigInt, cli]]);
        if (a.t === "regiones") for (const g of a.v) await tx.ejecutar(`INSERT INTO portal.cuenta_region (cuenta_id, cliente_id, region) VALUES (@c, @cliente, @r)`, [["c", sql.BigInt, n], ["cliente", sql.BigInt, cli], ["r", sql.NVarChar(80), String(g)]]);
        if (a.t === "sucursales") for (const s of a.v) await tx.ejecutar(`INSERT INTO portal.cuenta_sucursal (cuenta_id, cliente_id, sucursal_id) VALUES (@c, @cliente, @s)`, [["c", sql.BigInt, n], ["cliente", sql.BigInt, cli], ["s", sql.BigInt, idNum(s) ?? 0]]);
        await bitacoraDe(tx, cli, n, `${ctx.nombre} cambió las tiendas que ve la cuenta`, ctx.nombre);
      });
      return bien({ aviso: "Tiendas actualizadas" });
    }
    const d = cambios.datos;
    const campos: Record<string, string> = {};
    const correo = d.correo.trim().toLowerCase();
    const tel = telDigitos(d.telefono ?? "");
    if (!correoValido(correo)) campos.correo = "Revisa el formato del correo.";
    if (tel && tel.length !== 9) campos.telefono = "Debe tener 9 dígitos.";
    if (d.usuario !== undefined && c.fila.usuario && !usuarioValido(d.usuario.trim())) campos.usuario = "Usa de 4 a 40 letras, números, punto o guion, sin espacios.";
    if (Object.keys(campos).length) return fallo("Revisa los datos marcados.", campos);
    const nombreNuevo = d.nombre?.trim().replace(/\s+/g, " ") || fila.nombre;
    const usuarioNuevo = d.usuario?.trim().toLowerCase() || fila.usuario || "";
    if (nombreNuevo === fila.nombre && correo === fila.correo && (tel ? telFormato(tel) : "") === fila.telefono && usuarioNuevo === (fila.usuario ?? "")) return bien({});
    await exigirCuentaLibre({ correo, nombre: nombreNuevo, usuario: d.usuario?.trim().toLowerCase() || null, cuenta: n });
    await enTransaccion(ambitoCliente(cli), async (tx) => {
      await tx.ejecutar(`UPDATE seguridad.usuario_cliente SET email = @email, nombre = COALESCE(@nombre, nombre) WHERE id = @c AND cliente_id = @cliente`, [
        ["email", sql.NVarChar(254), correo], ["nombre", sql.NVarChar(120), d.nombre?.trim() || null], ["c", sql.BigInt, n], ["cliente", sql.BigInt, cli],
      ]);
      await tx.ejecutar(`UPDATE portal.cuenta SET telefono = @tel, usuario = COALESCE(@usuario, usuario) WHERE cuenta_id = @c AND cliente_id = @cliente`, [
        ["tel", sql.VarChar(12), tel.length === 9 ? `+56${tel}` : null], ["usuario", sql.NVarChar(40), d.usuario?.trim().toLowerCase() || null], ["c", sql.BigInt, n], ["cliente", sql.BigInt, cli],
      ]);
      await bitacoraDe(tx, cli, n, `${ctx.nombre} editó los datos de la cuenta`, ctx.nombre);
    });
    return bien({ aviso: correo !== fila.correo ? "Datos guardados. Desde ahora entra con el correo nuevo." : "Datos guardados" });
  } catch (e) {
    if (e instanceof ErrorCampo) return fallo("Revisa los datos marcados.", e.campos);
    log.error("sql.actualizarCuenta", { usuarioId: ctx.cuentaId, err: e });
    return fallo("No pudimos guardar el cambio. Inténtalo de nuevo.");
  }
}

async function cambiarActivo(ctx: Contexto, id: string, activo: boolean, motivo: string, texto: string) {
  const c = await cuentaPropia(ctx, id);
  if ("error" in c) return fallo(c.error);
  try {
    await enTransaccion(ambitoCliente(c.cli), async (tx) => {
      await tx.ejecutar(
        `UPDATE seguridad.usuario_cliente SET activo = @activo, motivo_inactivo = @motivo, sesion_version = sesion_version + @sube WHERE id = @c AND cliente_id = @cliente`,
        [["activo", sql.Bit, activo], ["motivo", sql.NVarChar(200), activo ? null : motivo], ["sube", sql.Int, activo ? 0 : 1], ["c", sql.BigInt, c.n], ["cliente", sql.BigInt, c.cli]]
      );
      if (!activo) await tx.ejecutar(`UPDATE portal.sesion SET revocada_en = SYSDATETIME() WHERE cuenta_tipo = 'C' AND cuenta_id = @c AND cliente_id = @cliente AND revocada_en IS NULL`, [["c", sql.BigInt, c.n], ["cliente", sql.BigInt, c.cli]]);
      await bitacoraDe(tx, c.cli, c.n, `${ctx.nombre} ${texto}`, ctx.nombre);
    });
    return bien(null);
  } catch (e) {
    log.error("sql.cambiarActivo", { usuarioId: ctx.cuentaId, err: e });
    return fallo("No pudimos guardar el cambio. Inténtalo de nuevo.");
  }
}

// ── Perfil ──────────────────────────────────────────────────────────────────
async function obtenerPerfil(ctx: Contexto): Promise<Perfil> {
  const n = cuentaClienteDe(ctx);
  const info = await cuentaDeSesion(ctx.cuentaId);
  const base: Perfil = { nombre: ctx.nombre, correo: ctx.correo, telefono: "", cargo: "", rolTexto: info?.cuenta.rolTexto ?? "", alcanceTexto: info?.cuenta.alcanceTexto ?? "", foto: null, dosPasos: false, avisos: { visitas: false, tickets: false, garantia: false } };
  const cli = idNum(ctx.clienteId);
  if (!n || !cli) return base;
  const [d] = await consultar<{ telefono: string | null; cargo: string | null; avisos: string | null }>(
    ambitoCliente(cli),
    `SELECT pc.telefono, pc.cargo, (SELECT TOP 1 avisos_correo FROM portal.notificacion_preferencia WHERE cuenta_tipo = 'C' AND cuenta_id = @c AND modo = 'cliente') AS avisos
       FROM seguridad.usuario_cliente u LEFT JOIN portal.cuenta pc ON pc.cuenta_id = u.id
      WHERE u.id = @c AND u.cliente_id = @cliente`,
    [["c", sql.BigInt, n], ["cliente", sql.BigInt, cli]]
  );
  let avisos: Record<string, boolean> = {};
  try {
    avisos = d?.avisos ? (JSON.parse(d.avisos) as Record<string, boolean>) : {};
  } catch {
    avisos = {};
  }
  const [foto] = await consultar<{ mime: string; contenido: Buffer }>(
    ambitoCliente(cli),
    `SELECT mime, contenido FROM seguridad.usuario_cliente_foto WHERE usuario_cliente_id = @c`,
    [["c", sql.BigInt, n]]
  );
  return {
    ...base,
    telefono: d?.telefono ? telFormato(telDigitos(d.telefono).slice(2)) : "",
    cargo: d?.cargo ?? "",
    foto: foto ? `data:${foto.mime};base64,${Buffer.from(foto.contenido).toString("base64")}` : null,
    avisos: { visitas: false, tickets: false, garantia: false, ...avisos },
  };
}

async function generarClaveTemporal(ctx: Contexto, id: string): Promise<Resultado<{ clave: string }>> {
  const c = await cuentaPropia(ctx, id);
  if ("error" in c) return fallo(c.error);
  if (c.fila.estado === "suspendida") return fallo("La cuenta está suspendida: reactívala primero.");
  const clave = claveTemporal();
  const hash = await bcrypt.hash(clave, BCRYPT_COSTO);
  try {
    await enTransaccion(ambitoCliente(c.cli), async (tx) => {
      await tx.ejecutar(`UPDATE seguridad.usuario_cliente SET password_hash = @hash, debe_cambiar_password = 1, sesion_version = sesion_version + 1 WHERE id = @c AND cliente_id = @cliente`, [["hash", sql.NVarChar(255), hash], ["c", sql.BigInt, c.n], ["cliente", sql.BigInt, c.cli]]);
      await tx.ejecutar(`UPDATE portal.sesion SET revocada_en = SYSDATETIME() WHERE cuenta_tipo = 'C' AND cuenta_id = @c AND cliente_id = @cliente AND revocada_en IS NULL`, [["c", sql.BigInt, c.n], ["cliente", sql.BigInt, c.cli]]);
      await bitacoraDe(tx, c.cli, c.n, `${ctx.nombre} generó una contraseña temporal`, ctx.nombre);
    });
  } catch (e) {
    log.error("sql.generarClaveTemporal", { usuarioId: ctx.cuentaId, err: e });
    return fallo("No pudimos generar la contraseña. Inténtalo de nuevo.");
  }
  return bien({ clave });
}

// ── Cuentas desde el panel (equipo DMC) ─────────────────────────────────────
// El panel administra cuentas de cualquier cliente reutilizando la gestión de la
// empresa: se arma un Contexto «del cliente de esa cuenta» (todas sus tiendas) y las
// escrituras corren en el ámbito de ESE cliente, como si las hiciera su administrador.

/** Contexto del admin acotado al cliente elegido (todas sus tiendas). */
const ctxDelCliente = (ctx: Contexto, cli: number): Contexto => ({ ...ctx, clienteId: String(cli), sucursales: null });

/** Cliente de una cuenta del portal («c123»), leído en ámbito admin. */
async function clienteDeCuenta(id: string): Promise<number | null> {
  const p = parsearCuenta(id);
  if (!p || p.tipo !== "c") return null;
  const [f] = await consultar<{ cliente_id: string }>(
    AMBITO_ADMIN,
    `SELECT cliente_id FROM seguridad.usuario_cliente WHERE id = @id AND ISNULL(motivo_inactivo, N'') <> @eliminada`,
    [["id", sql.BigInt, p.n], ["eliminada", sql.NVarChar(200), ELIMINADA]]
  );
  return f ? idNum(f.cliente_id) : null;
}

/** Corre una acción de cuenta del panel en el contexto del cliente de esa cuenta. */
async function enClienteDeCuenta<T>(ctx: Contexto, id: string, fn: (c: Contexto) => Promise<Resultado<T>>): Promise<Resultado<T>> {
  const cli = await clienteDeCuenta(id);
  if (!cli) return fallo("No encontramos esa cuenta.");
  return fn(ctxDelCliente(ctx, cli));
}

/** Nueva cuenta creada por el equipo DMC para un cliente. */
async function crearCuentaAdm(ctx: Contexto, x: DatosCuentaAdm): Promise<Resultado<{ id: string; claveTemporal?: string }>> {
  const campos: Record<string, string> = {};
  const cli = idNum(x.clienteId);
  const [c] = cli
    ? await consultar<{ activo: boolean }>(AMBITO_ADMIN, `SELECT activo FROM clientes.cliente WHERE id = @cliente`, [["cliente", sql.BigInt, cli]])
    : [];
  if (!cli || !c || !c.activo) return fallo("Revisa los datos marcados.", { clienteId: "Elige el cliente." });
  if (x.entrega === "inv") return fallo("El envío de invitaciones por correo todavía no está conectado. Elige «Generar contraseña temporal».");
  const cctx = ctxDelCliente(ctx, cli);
  const rol = (await listarRolesDe(cctx)).find((r) => r.id === x.rol);
  const nombre = String(x.nombre ?? "").trim().replace(/\s+/g, " ");
  const correo = String(x.correo ?? "").trim().toLowerCase();
  const tel = telDigitos(x.telefono ?? "");
  if (!rol) campos.rol = "Elige el rol.";
  if (nombre.length < 3) campos.nombre = "Escribe nombre y apellido.";
  if (!correoValido(correo)) campos.correo = "Revisa el formato del correo.";
  if (tel && tel.length !== 9) campos.telefono = "Debe tener 9 dígitos.";

  // Qué ve: se valida contra las sucursales activas de ESE cliente.
  let alcance: Alcance = { t: "todo", v: [] };
  if (rol) {
    const a = x.alcance ?? { t: "todo", v: [] };
    if (rol.alcance === "todo") alcance = { t: "todo", v: [] };
    else if (a.t === "todo") {
      if (rol.alcance !== "libre") campos.alcance = rol.alcance === "una" ? "Un jefe de tienda o cuenta de local ve una sola tienda: marca solo una sucursal." : "Elige regiones o sucursales.";
    } else {
      const sucs = await consultar<{ id: string; region: string | null }>(ambitoCliente(cli), `SELECT id, region FROM clientes.sucursal WHERE cliente_id = @cliente AND activo = 1`, [["cliente", sql.BigInt, cli]]);
      const pedidos = [...new Set((a.v ?? []).map(String))];
      const v = a.t === "regiones" ? pedidos.filter((g) => sucs.some((s) => s.region === g)) : pedidos.filter((id) => sucs.some((s) => sid(s.id) === id));
      if (!v.length) campos.alcance = a.t === "regiones" ? "Marca al menos una región." : "Marca al menos una sucursal.";
      else if (rol.alcance === "una" && (a.t !== "sucursales" || v.length !== 1)) campos.alcance = `Un ${rol.nombre.toLowerCase()} ve una sola tienda: marca solo una sucursal.`;
      else alcance = { t: a.t === "regiones" ? "regiones" : "sucursales", v };
    }
  }
  if (Object.keys(campos).length || !rol) return fallo("Revisa los datos marcados.", campos);

  try {
    const r = await insertarCuenta(cctx, cli, { rol: rol.id, loc: false, usuario: "", nombre, correo, tel, alcance, porDmc: true });
    return bien({ id: idCuentaCliente(r.id), claveTemporal: r.clave });
  } catch (e) {
    if (e instanceof ErrorCampo) return fallo("Revisa los datos marcados.", e.campos.tienda ? { ...e.campos, alcance: e.campos.tienda } : e.campos);
    log.error("sql.crearCuentaAdm", { usuarioId: ctx.cuentaId, err: e });
    return fallo("No pudimos crear la cuenta. Inténtalo de nuevo.");
  }
}

/** Gestión de cuentas del portal desde el panel. Quien llama ya verificó que es admin. */
export const cuentasDelPanel = {
  crearCuenta: crearCuentaAdm,
  actualizarCuenta: (ctx: Contexto, id: string, cambios: CambiosCuenta) => enClienteDeCuenta(ctx, id, (c) => actualizarCuenta(c, id, cambios)),
  generarClaveTemporal: (ctx: Contexto, id: string) => enClienteDeCuenta(ctx, id, (c) => generarClaveTemporal(c, id)),
  suspenderCuenta: (ctx: Contexto, id: string) => enClienteDeCuenta(ctx, id, (c) => cambiarActivo(c, id, false, "Suspendida desde el panel", "suspendió la cuenta")),
  reactivarCuenta: (ctx: Contexto, id: string) => enClienteDeCuenta(ctx, id, (c) => cambiarActivo(c, id, true, "", "reactivó la cuenta")),
  eliminarCuenta: (ctx: Contexto, id: string) => enClienteDeCuenta(ctx, id, (c) => cambiarActivo(c, id, false, ELIMINADA, "eliminó la cuenta")),
  /** Nombre de la cuenta (para «Mis cambios»), o "". */
  async nombreDe(id: string): Promise<string> {
    const p = parsearCuenta(id);
    if (!p || p.tipo !== "c") return "";
    const [f] = await consultar<{ nombre: string | null; email: string }>(AMBITO_ADMIN, `SELECT nombre, email FROM seguridad.usuario_cliente WHERE id = @id`, [["id", sql.BigInt, p.n]]);
    return f ? (f.nombre ?? f.email) : "";
  },
};

// ── Contraseña del equipo DMC (seguridad.usuario) ───────────────────────────
/** Cambia la contraseña de la cuenta del equipo DMC de la sesión, verificando la actual (bcrypt, como el login). */
async function cambiarContrasenaEquipo(ctx: Contexto, n: number, actual: string, nueva: string): Promise<Resultado> {
  if (!actual) return fallo("Escribe tu contraseña actual.", { actual: "Escribe tu contraseña actual." });
  if (!evaluarClave(nueva, nueva).cumple) return fallo("La nueva contraseña no cumple todas las reglas.", { nueva: "La nueva contraseña no cumple todas las reglas." });
  if (nueva === actual) return fallo("Debe ser distinta de la actual.", { nueva: "Debe ser distinta de la actual." });
  const [u] = await consultar<{ password_hash: string | null; activo: boolean }>(AMBITO_ADMIN, `SELECT password_hash, activo FROM seguridad.usuario WHERE id = @id`, [["id", sql.BigInt, n]]);
  if (!u || !u.activo) return fallo("Tu sesión terminó. Vuelve a ingresar.");
  if (!u.password_hash || !(await bcrypt.compare(actual, u.password_hash))) return fallo("La contraseña actual no es correcta.", { actual: "La contraseña actual no es correcta." });
  const hash = await bcrypt.hash(nueva, BCRYPT_COSTO);
  try {
    await enTransaccion(AMBITO_ADMIN, async (tx) => {
      // sesion_version sube como en el cambio obligatorio del login: cierra las sesiones abiertas en otras apps.
      await tx.ejecutar(`UPDATE seguridad.usuario SET password_hash = @hash, debe_cambiar_password = 0, sesion_version = sesion_version + 1 WHERE id = @id AND activo = 1`, [["hash", sql.NVarChar(255), hash], ["id", sql.BigInt, n]]);
      // Y cierra las demás sesiones del portal de esta cuenta (no la actual).
      await tx.ejecutar(
        `UPDATE portal.sesion SET revocada_en = SYSDATETIME() WHERE cuenta_tipo = 'E' AND cuenta_id = @id AND revocada_en IS NULL AND id <> @actual`,
        [["id", sql.BigInt, n], ["actual", sql.UniqueIdentifier, ctx.sesionId]]
      );
    });
  } catch (e) {
    log.error("sql.cambiarContrasenaEquipo", { usuarioId: ctx.cuentaId, err: e });
    return fallo("No pudimos cambiar la contraseña. Inténtalo de nuevo.");
  }
  return bien(null);
}

// ── Repos ───────────────────────────────────────────────────────────────────
const SOLO_CLIENTE = "Esta acción es solo para cuentas de cliente.";
/** Cuenta del equipo DMC («e45»). */
const esEquipo = (ctx: Contexto) => parsearCuenta(ctx.cuentaId)?.tipo === "e";

export function reposCuentasSql(): Pick<Repos, "cuentas" | "perfil" | "sesiones" | "auditoria"> {
  return {
    cuentas: {
      async buscarParaLogin(identificador) {
        const id = identificador.trim().toLowerCase();
        if (!id) return null;
        const [f] = await consultar<{ id: string }>(
          AMBITO_LOGIN,
          `SELECT TOP 1 u.id FROM seguridad.usuario_cliente u LEFT JOIN portal.cuenta pc ON pc.cuenta_id = u.id WHERE u.email = @id OR pc.usuario = @id`,
          [["id", sql.NVarChar(254), id]]
        );
        return f ? ((await cuentaDeSesion(idCuentaCliente(f.id)))?.cuenta ?? null) : null;
      },
      listarCuentasDemo: async () => [],
      cuentaDeSesion,
      sucursalesDeAlcance,
      listarCuentas: (ctx) => listarCuentasDe(ctx),
      listarRoles: listarRolesDe,
      listarSolicitudesClave: async () => [],
      crearCuenta,
      actualizarCuenta,
      enviarEnlaceClave: async () => fallo("El envío de correos todavía no está conectado. Genera una contraseña temporal."),
      generarClaveTemporal,
      suspenderCuenta: (ctx, id) => cambiarActivo(ctx, id, false, "Suspendida desde el portal", "suspendió la cuenta"),
      reactivarCuenta: (ctx, id) => cambiarActivo(ctx, id, true, "", "reactivó la cuenta"),
      eliminarCuenta: (ctx, id) => cambiarActivo(ctx, id, false, ELIMINADA, "eliminó la cuenta"),
      guardarRol: async () => fallo("Crear o editar roles todavía no está conectado."),
      eliminarRol: async () => fallo("Crear o editar roles todavía no está conectado."),
      restaurarPermisosDmc: async () => fallo("Crear o editar roles todavía no está conectado."),
      // Sin correo conectado no se puede entregar un enlace: se dice la verdad en vez de simular el envío.
      pedirRestablecer: async () => ({ token: null }),
      tokenVigente: async () => false,
      restablecerClave: async () => fallo("El restablecimiento por correo todavía no está conectado. Pide a tu administrador una contraseña temporal."),
    },

    perfil: {
      obtenerPerfil,
      async actualizarPerfil(ctx, x) {
        if (esEquipo(ctx)) return fallo(NO_CONECTADA);
        const n = cuentaClienteDe(ctx);
        const cli = idNum(ctx.clienteId);
        if (!n || !cli) return fallo(SOLO_CLIENTE);
        const campos: Record<string, string> = {};
        const nombre = x.nombre.trim().replace(/\s+/g, " ");
        const correo = x.correo.trim().toLowerCase();
        const tel = telDigitos(x.telefono);
        if (nombre.length < 3) campos.nombre = "Escribe tu nombre y apellido.";
        if (!correoValido(correo)) campos.correo = "Revisa el formato del correo.";
        if (tel && tel.length !== 9) campos.telefono = "Debe tener 9 dígitos, por ejemplo 9 1234 5678 o 2 2345 6789.";
        if (Object.keys(campos).length) return fallo("Revisa los datos marcados.", campos);
        try {
          await exigirCuentaLibre({ correo, nombre, cuenta: n });
          await enTransaccion(ambitoCliente(cli), async (tx) => {
            await tx.ejecutar(`UPDATE seguridad.usuario_cliente SET nombre = @nombre, email = @email WHERE id = @c AND cliente_id = @cliente`, [["nombre", sql.NVarChar(120), nombre], ["email", sql.NVarChar(254), correo], ["c", sql.BigInt, n], ["cliente", sql.BigInt, cli]]);
            await tx.ejecutar(`UPDATE portal.cuenta SET telefono = @tel, cargo = COALESCE(@cargo, cargo) WHERE cuenta_id = @c AND cliente_id = @cliente`, [["tel", sql.VarChar(12), tel.length === 9 ? `+56${tel}` : null], ["cargo", sql.NVarChar(80), x.cargo?.trim() || null], ["c", sql.BigInt, n], ["cliente", sql.BigInt, cli]]);
          });
          return bien(null);
        } catch (e) {
          if (e instanceof ErrorCampo) return fallo("Revisa los datos marcados.", e.campos);
          log.error("sql.actualizarPerfil", { usuarioId: ctx.cuentaId, err: e });
          return fallo("No pudimos guardar tus datos. Inténtalo de nuevo.");
        }
      },
      async subirFoto(ctx, img) {
        // La foto del equipo DMC (seguridad.usuario_foto) todavía no tiene permiso de escritura.
        if (esEquipo(ctx)) return fallo(NO_CONECTADA);
        const n = cuentaClienteDe(ctx);
        const cli = idNum(ctx.clienteId);
        if (!n || !cli) return fallo(SOLO_CLIENTE);
        if (!["image/jpeg", "image/png", "image/webp"].includes(img.mime)) return fallo("Usa una imagen JPG, PNG o WEBP.");
        if (img.bytes.length > 1024 * 1024) return fallo("La imagen pesa más de 1 MB.");
        await ejecutar(
          ambitoCliente(cli),
          `UPDATE seguridad.usuario_cliente_foto SET mime = @mime, contenido = @bytes, actualizado_en = SYSDATETIME() WHERE usuario_cliente_id = @c;
           IF @@ROWCOUNT = 0 INSERT INTO seguridad.usuario_cliente_foto (usuario_cliente_id, mime, contenido) VALUES (@c, @mime, @bytes);`,
          [["c", sql.BigInt, n], ["mime", sql.VarChar(20), img.mime], ["bytes", sql.VarBinary(sql.MAX), Buffer.from(img.bytes)]]
        );
        return bien(null);
      },
      async quitarFoto(ctx) {
        if (esEquipo(ctx)) return fallo(NO_CONECTADA);
        const n = cuentaClienteDe(ctx);
        const cli = idNum(ctx.clienteId);
        if (!n || !cli) return fallo(SOLO_CLIENTE);
        await ejecutar(ambitoCliente(cli), `DELETE FROM seguridad.usuario_cliente_foto WHERE usuario_cliente_id = @c`, [["c", sql.BigInt, n]]);
        return bien(null);
      },
      async guardarAvisosCorreo(ctx, avisos) {
        const n = cuentaClienteDe(ctx);
        const cli = idNum(ctx.clienteId);
        if (!n || !cli) return fallo(SOLO_CLIENTE);
        const actual = (await obtenerPerfil(ctx)).avisos;
        const nuevo: Record<string, boolean> = { ...actual };
        for (const k of ["visitas", "tickets", "garantia"]) if (typeof avisos[k] === "boolean") nuevo[k] = avisos[k];
        await ejecutar(
          ambitoCliente(cli),
          `UPDATE portal.notificacion_preferencia SET avisos_correo = @json, actualizado_en = SYSDATETIME() WHERE cuenta_tipo = 'C' AND cuenta_id = @c AND modo = 'cliente';
           IF @@ROWCOUNT = 0 INSERT INTO portal.notificacion_preferencia (cuenta_tipo, cuenta_id, modo, cliente_id, avisos_correo) VALUES ('C', @c, 'cliente', @cliente, @json);`,
          [["json", sql.NVarChar(500), JSON.stringify(nuevo)], ["c", sql.BigInt, n], ["cliente", sql.BigInt, cli]]
        );
        return bien(null);
      },
      async cambiarContrasena(ctx, actual, nueva) {
        const e = parsearCuenta(ctx.cuentaId);
        if (e?.tipo === "e") {
          if (ctx.vistaCliente) return fallo("Estás viendo el portal como administrador: no se puede modificar nada.");
          return cambiarContrasenaEquipo(ctx, e.n, actual, nueva);
        }
        const n = cuentaClienteDe(ctx);
        const cli = idNum(ctx.clienteId);
        if (!n || !cli) return fallo(SOLO_CLIENTE);
        if (!actual) return fallo("Escribe tu contraseña actual.", { actual: "Escribe tu contraseña actual." });
        if (!evaluarClave(nueva, nueva).cumple) return fallo("La nueva contraseña no cumple todas las reglas.", { nueva: "La nueva contraseña no cumple todas las reglas." });
        if (nueva === actual) return fallo("Debe ser distinta de la actual.", { nueva: "Debe ser distinta de la actual." });
        const [u] = await consultar<{ password_hash: string }>(ambitoCliente(cli), `SELECT password_hash FROM seguridad.usuario_cliente WHERE id = @c AND cliente_id = @cliente`, [["c", sql.BigInt, n], ["cliente", sql.BigInt, cli]]);
        if (!u || !(await bcrypt.compare(actual, u.password_hash))) return fallo("La contraseña actual no es correcta.", { actual: "La contraseña actual no es correcta." });
        const hash = await bcrypt.hash(nueva, BCRYPT_COSTO);
        await enTransaccion(ambitoCliente(cli), async (tx) => {
          await tx.ejecutar(`UPDATE seguridad.usuario_cliente SET password_hash = @hash, debe_cambiar_password = 0, sesion_version = sesion_version + 1 WHERE id = @c AND cliente_id = @cliente`, [["hash", sql.NVarChar(255), hash], ["c", sql.BigInt, n], ["cliente", sql.BigInt, cli]]);
          // Cambiar la contraseña cierra las demás sesiones de la cuenta (no la actual).
          await tx.ejecutar(
            `UPDATE portal.sesion SET revocada_en = SYSDATETIME() WHERE cuenta_tipo = 'C' AND cuenta_id = @c AND cliente_id = @cliente AND revocada_en IS NULL AND id <> @actual`,
            [["c", sql.BigInt, n], ["cliente", sql.BigInt, cli], ["actual", sql.UniqueIdentifier, ctx.sesionId]]
          );
        });
        return bien(null);
      },
    },

    sesiones: {
      async crearSesion(cuentaId, dispositivo) {
        const p = parsearCuenta(cuentaId);
        if (!p) throw new Error("Cuenta inválida.");
        let cli: number | null = null;
        if (p.tipo === "c") {
          const b = await baseCliente(p.n);
          if (!b) throw new Error("Cuenta inexistente.");
          cli = num(b.cliente_id);
        }
        const id = randomUUID();
        await ejecutar(cli ? ambitoCliente(cli) : AMBITO_ADMIN, `INSERT INTO portal.sesion (id, cuenta_tipo, cuenta_id, cliente_id, dispositivo) VALUES (@id, @tipo, @c, @cliente, @disp)`, [
          ["id", sql.UniqueIdentifier, id], ["tipo", sql.Char(1), p.tipo === "c" ? "C" : "E"], ["c", sql.BigInt, p.n], ["cliente", sql.BigInt, cli], ["disp", sql.NVarChar(120), dispositivo.slice(0, 120)],
        ]);
        return id;
      },
      async sesionVigente(sesionId) {
        if (!/^[0-9a-f-]{36}$/i.test(sesionId)) return false;
        // El id es un UUID al azar: se busca por él en ámbito de login. Se anota el uso a lo más una vez por minuto.
        const r = await escribirYLeer<{ ok: number }>(
          AMBITO_LOGIN,
          `UPDATE portal.sesion SET ultimo_uso_en = SYSDATETIME() WHERE id = @id AND revocada_en IS NULL AND ultimo_uso_en < DATEADD(second, -60, SYSDATETIME());
           SELECT 1 AS ok FROM portal.sesion WHERE id = @id AND revocada_en IS NULL`,
          [["id", sql.UniqueIdentifier, sesionId]]
        );
        return r.length > 0;
      },
      async revocar(sesionId) {
        if (!/^[0-9a-f-]{36}$/i.test(sesionId)) return;
        await ejecutar(AMBITO_LOGIN, `UPDATE portal.sesion SET revocada_en = SYSDATETIME() WHERE id = @id AND revocada_en IS NULL`, [["id", sql.UniqueIdentifier, sesionId]]);
      },
      async listarSesiones(ctx): Promise<SesionAbierta[]> {
        const p = parsearCuenta(ctx.cuentaId);
        if (!p) return [];
        const filas = await consultar<{ id: string; dispositivo: string; ip: string | null; uso: string; minutos: number }>(
          ambitoDe(ctx),
          `SELECT CAST(id AS varchar(36)) AS id, dispositivo, ip, ${F("ultimo_uso_en")} AS uso, DATEDIFF(minute, ultimo_uso_en, SYSDATETIME()) AS minutos
             FROM portal.sesion WHERE cuenta_tipo = @tipo AND cuenta_id = @c AND revocada_en IS NULL ORDER BY ultimo_uso_en DESC`,
          [["tipo", sql.Char(1), p.tipo === "c" ? "C" : "E"], ["c", sql.BigInt, p.n]]
        );
        return filas
          .map((s): SesionAbierta => {
            const actual = s.id.toLowerCase() === ctx.sesionId.toLowerCase();
            const dias = Math.floor(num(s.minutos) / 1440);
            return { id: s.id, dispositivo: s.dispositivo || "Navegador", lugar: s.ip ?? "", cuando: actual ? "Activa ahora" : dias === 0 ? "Hoy" : `Hace ${dias} ${dias === 1 ? "día" : "días"}`, actual, icono: /iphone|android|móvil|celular/i.test(s.dispositivo) ? "tel" : "pc" };
          })
          .sort((a, b) => Number(b.actual) - Number(a.actual));
      },
      async cerrarSesion(ctx, id) {
        const p = parsearCuenta(ctx.cuentaId);
        if (!p || !/^[0-9a-f-]{36}$/i.test(id)) return fallo("Esa sesión ya no está abierta.");
        if (id.toLowerCase() === ctx.sesionId.toLowerCase()) return fallo("Para cerrar esta sesión usa «Cerrar sesión».");
        const r = await ejecutar(ambitoDe(ctx), `UPDATE portal.sesion SET revocada_en = SYSDATETIME() WHERE id = @id AND cuenta_tipo = @tipo AND cuenta_id = @c AND revocada_en IS NULL`, [
          ["id", sql.UniqueIdentifier, id], ["tipo", sql.Char(1), p.tipo === "c" ? "C" : "E"], ["c", sql.BigInt, p.n],
        ]);
        return r.filas ? bien(null) : fallo("Esa sesión ya no está abierta.");
      },
      async cerrarOtrasSesiones(ctx) {
        const p = parsearCuenta(ctx.cuentaId);
        if (!p) return fallo("Tu sesión terminó.");
        const r = await ejecutar(ambitoDe(ctx), `UPDATE portal.sesion SET revocada_en = SYSDATETIME() WHERE cuenta_tipo = @tipo AND cuenta_id = @c AND revocada_en IS NULL AND id <> @actual`, [
          ["tipo", sql.Char(1), p.tipo === "c" ? "C" : "E"], ["c", sql.BigInt, p.n], ["actual", sql.UniqueIdentifier, ctx.sesionId],
        ]);
        return bien({ cerradas: r.filas });
      },
    },

    auditoria: {
      // Mejor esfuerzo: la auditoría nunca debe tumbar la acción (ni el ingreso). Si la tabla
      // rechaza el INSERT, queda en el log del servidor para corregirlo.
      async registrar(e) {
        try {
          await ejecutar(AMBITO_ADMIN, `INSERT INTO seguridad.auditoria (usuario_email, accion, entidad, entidad_id, detalle) VALUES (@email, @accion, @entidad, @eid, @detalle)`, [
            ["email", sql.NVarChar(160), e.cuentaId], ["accion", sql.VarChar(40), e.accion], ["entidad", sql.VarChar(30), e.entidad], ["eid", sql.NVarChar(60), e.entidadId], ["detalle", sql.NVarChar(500), e.detalle.slice(0, 500)],
          ]);
        } catch (err) {
          log.warn("sql.auditoria", { aviso: "no se pudo registrar", err });
        }
      },
      listar: async () => ({ filas: [], total: 0 }),
    },
  };
}

