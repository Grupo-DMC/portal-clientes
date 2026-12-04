import "server-only";
import { randomInt } from "node:crypto";
import type { Contexto } from "../contratos/comun";
import type { ClienteAdm, CuentaPortal, MallAdm, RolPortal, SucursalAdm } from "../contratos/modulos";
import { SinPermiso } from "../errores";
import type { CambiosCuenta, DatosCliente, DatosCuentaAdm, DatosMall, DatosSucursal, Repos } from "../repos";
import { aFecha, aFechaHora, deTexto } from "../reglas/fechas";
import { rutLimpio, rutNormalizado, rutValido } from "../reglas/rut";
import { claveMall, correoValido, normalizar, plural, telDigitos, telFormato } from "../reglas/texto";
import { almacen, type Crudo } from "./almacen";
import { misCambiosDemo, registrarCambioDemo } from "./notificaciones";

// Implementación demo de la vista de administración (primera mitad: dashboard,
// clientes y su ficha, sucursales, malls, cuentas del portal y Mi cuenta).
// Trabaja sobre los mismos datos del prototipo que lee el portal del cliente
// (CLIENTES_ADM, SUC_ADM, MALLS_ADM, CUENTAS_P, SOLIC, ADM): lo que el admin
// crea o edita aquí lo ve el cliente en su portal. Toda escritura exige un admin
// fuera de la vista cliente y deja su línea en «Mis cambios».

const d = () => almacen().d;
const ok = { ok: true as const, datos: null };
const fallo = (error: string, campos?: Record<string, string>) => ({ ok: false as const, error, campos });

function exigirAdmin(ctx: Contexto): void {
  if (ctx.tipo !== "admin" || ctx.vistaCliente) throw new SinPermiso();
}


const esc = (t: string) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const limpio = (t: string) => String(t ?? "").trim().replace(/\s+/g, " ");

// ── Lecturas crudas ─────────────────────────────────────────────────────────
const clientes = (): Crudo[] => d().CLIENTES_ADM;
const sucursales = (): Crudo[] => d().SUC_ADM;
const malls = (): Crudo[] => d().MALLS_ADM;
const cuentas = (): Crudo[] => d().CUENTAS_P;
const cliOf = (id: string) => clientes().find((c) => c.id === id);
const sucOf = (id: string) => sucursales().find((s) => s.id === id);
const mallOf = (id: string) => malls().find((m) => m.id === id);
const region = (comuna: string) => d().REGION[comuna] ?? "—";
const anio = () => almacen().hoy.getFullYear();
const usuarioAdm = () => d().USUARIO_ADM.usuario ?? "hperalta";

/** «viña del mar» → «Viña del Mar»; si la comuna ya existe, como está escrita (prototipo: comunaFmt). */
function comunaFmt(t: string): string {
  t = limpio(t);
  if (!t) return "";
  const ya = Object.keys(d().REGION).find((k) => normalizar(k) === normalizar(t));
  if (ya) return ya;
  return t
    .toLowerCase()
    .replace(/(^|\s)(\S)/g, (_m, a: string, b: string) => a + b.toUpperCase())
    .replace(/ (Del|De|La|Las|Los|Y) /g, (_m, w: string) => " " + w.toLowerCase() + " ");
}

function sumaMeses(f: Date, n: number): Date {
  const x = new Date(f);
  x.setMonth(x.getMonth() + n);
  return x;
}

// ── Conversión a los contratos ──────────────────────────────────────────────
/** Problemas abiertos de una sucursal (los de `prob` son los mismos objetos de PB_ALL: ver almacen.ts). */
const abiertosDe = (s: Crudo): Crudo[] => ((s.prob ?? []) as Crudo[]).filter((p) => p && p.estado !== "resuelto");

function clienteAdm(c: Crudo): ClienteAdm {
  return {
    id: c.id,
    nombre: c.nombre,
    razonSocial: c.razon,
    rut: c.rut,
    marcas: c.marcas,
    sucursales: sucursales().filter((s) => s.cli === c.id).length,
    cuentas: cuentas().filter((u) => u.cli === c.id).length,
    cuentasActivas: cuentas().filter((u) => u.cli === c.id && u.estado !== "suspendida").length,
    visitasAnio: c.vis ?? 0,
    ultimaVisita: c.ult ? aFecha(c.ult) : null,
    planCalibracion: c.plan ?? null,
    garantiaMeses: c.garMeses ?? null,
    prueba: !!c.prueba,
    estado: c.estado,
    logo: c.logo ?? null,
    notas: c.notas ?? "",
  };
}

function sucursalAdm(s: Crudo): SucursalAdm {
  const a = anio();
  return {
    id: s.id,
    clienteId: s.cli,
    nombre: s.nombre,
    marca: s.marca,
    codigo: s.codigo ?? "",
    mallId: s.mid ?? null,
    mall: s.mall ?? null,
    direccion: (s.mid && mallOf(s.mid)?.dir) || s.dir || "",
    comuna: s.comuna,
    region: region(s.comuna),
    telefono: s.tel ?? "",
    instalacion: s.inst ? aFecha(s.inst) : null,
    remota: s.remota ?? null,
    garantiaMeses: s.garMeses ?? null,
    planPropio: s.planP ?? null,
    estado: s.estado,
    notas: s.notas ?? "",
    ultimaVisita: s.ult ? aFecha(s.ult) : null,
    visitasAnio: s.vis ?? 0,
    visitasFechas: ((s.visD ?? []) as Date[]).filter((f) => f.getFullYear() === a).map(aFecha),
    garantiaHasta: s.gar ? aFecha(s.gar) : null,
    problemas: abiertosDe(s).map((p) => ({ tipo: p.tipo, folio: p.folio, fecha: aFecha(p.fecha), nota: p.nota ?? "" })),
  };
}

function mallAdm(m: Crudo): MallAdm {
  const ss = sucursales().filter((s) => s.mid === m.id);
  return {
    id: m.id,
    nombre: m.nombre,
    alias: m.alias ?? [],
    direccion: m.dir ?? null,
    comuna: m.comuna,
    region: region(m.comuna),
    estado: m.estado,
    sucursales: ss.map((s) => s.id),
    clientes: [...new Set(ss.map((s) => s.cli as string))],
    problemas: ss.reduce((a, s) => a + abiertosDe(s).length, 0),
    visitasAnio: ss.reduce((a, s) => a + (s.vis ?? 0), 0),
  };
}

/**
 * Cuenta del portal. Si su rol es propio de su cliente (ROLES_P con `cli`, no
 * sale en listarRoles), viaja además con su nombre y permisos para que el panel
 * no quede en blanco.
 */
function cuentaDto(u: Crudo): CuentaPortal {
  const r = (d().ROLES_P as Crudo[]).find((x) => x.id === u.rol);
  const dto: CuentaPortal = {
    id: u.id,
    clienteId: u.cli,
    nombre: u.nombre,
    correo: u.correo,
    usuario: u.usuario ?? null,
    telefono: u.tel ?? "",
    rolId: u.rol,
    alcance: u.alcance ?? { t: "todo", v: [] },
    estado: u.estado,
    creadaPorDmc: !!u.por?.dmc,
    creadaPor: u.por?.n ?? "",
    creada: aFecha(u.creada),
    ultimoIngreso: u.ult ? aFecha(u.ult) : null,
    bitacora: (u.bit ?? []).map((b: Crudo) => ({ fecha: aFecha(b.f), texto: b.txt })),
  };
  return r?.cli ? { ...dto, rolNombre: String(r.nombre ?? ""), permisos: [...(r.perms ?? [])] } : dto;
}

/** Recalcula lo que depende de las sucursales (prototipo: edSync). */
function sincronizar(): void {
  for (const c of clientes()) c.suc = sucursales().filter((s) => s.cli === c.id).length;
  for (const c of clientes()) c.cta = cuentas().filter((u) => u.cli === c.id).length;
}

/** Puma tiene además sus sucursales en el portal (SUCURSALES, con `ref`): se mantienen al día. */
function sincronizarPortal(s: Crudo): void {
  if (s.ref == null) return;
  const p = (d().SUCURSALES as Crudo[]).find((x) => x.id === s.ref);
  if (!p) return;
  Object.assign(p, { nombre: s.nombre, codigo: s.codigo, comuna: s.comuna, mall: s.mall, estado: s.estado === "activa" ? "operativa" : s.estado });
}

// ── Contraseña temporal (prototipo: clavePro) ───────────────────────────────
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

const rolCrudo = (id: string): Crudo | undefined => d().ROLES_P.find((r: Crudo) => r.id === id);
const revocarSesiones = (cuentaId: string) => {
  for (const s of almacen().sesiones.values()) if (s.cuentaId === cuentaId && !s.revocada) s.revocada = new Date();
};

/** Valida el alcance contra el rol y el cliente. Devuelve el alcance limpio o un error. */
function alcanceValido(cli: string, rolId: string, a: { t: string; v: string[] }): { alcance?: { t: "todo" | "regiones" | "sucursales"; v: string[] }; error?: string } {
  const r = rolCrudo(rolId);
  const alc = r?.alc ?? "libre";
  const delCli = sucursales().filter((s) => s.cli === cli);
  if (alc === "todo") return { alcance: { t: "todo", v: [] } };
  if (a.t === "todo") return alc === "libre" ? { alcance: { t: "todo", v: [] } } : { error: alc === "una" ? "Un jefe de tienda o cuenta de local ve una sola tienda: marca solo una sucursal." : "Elige regiones o sucursales." };
  const v =
    a.t === "regiones"
      ? [...new Set(a.v)].filter((g) => delCli.some((s) => region(s.comuna) === g))
      : [...new Set(a.v)].filter((id) => delCli.some((s) => s.id === id));
  if (!v.length) return { error: a.t === "regiones" ? "Marca al menos una región." : "Marca al menos una sucursal." };
  if (alc === "una" && (a.t !== "sucursales" || v.length !== 1)) return { error: `Un ${String(r?.nombre ?? "").toLowerCase()} ve una sola tienda: marca solo una sucursal.` };
  return { alcance: { t: a.t === "regiones" ? "regiones" : "sucursales", v } };
}

// ── Implementación ──────────────────────────────────────────────────────────
type ReposAdmin = Pick<Repos, "malls" | "panel"> & {
  clientes: Pick<Repos["clientes"], "crearCliente" | "actualizarCliente" | "desactivarCliente" | "activarCliente" | "subirLogoCliente" | "quitarLogoCliente">;
  sucursales: Pick<Repos["sucursales"], "crearSucursal" | "actualizarSucursal" | "desactivarSucursal" | "activarSucursal">;
};

export function reposAdminDemo(): ReposAdmin {
  const cambio = registrarCambioDemo;

  const bitYo = (u: Crudo, txt: string) => (u.bit ??= []).push({ f: almacen().hoy, txt: `${usuarioAdm()} ${txt}` });

  // Validación de cliente (prototipo: cliForm).
  function validarCliente(id: string | null, x: DatosCliente) {
    const campos: Record<string, string> = {};
    const razon = limpio(x.razonSocial);
    const nombre = limpio(x.nombre);
    const rut = rutNormalizado(x.rut);
    if (razon.length < 3) campos.razonSocial = "Escribe la razón social.";
    if (!rutValido(x.rut)) campos.rut = rutLimpio(x.rut).length < 8 ? "Escribe el RUT con su dígito verificador." : "El dígito verificador no corresponde.";
    else {
      const otro = clientes().find((c) => c.id !== id && rutLimpio(c.rut) === rutLimpio(x.rut));
      if (otro) campos.rut = `Ese RUT ya es de ${otro.nombre}.`;
    }
    if (nombre.length < 2) campos.nombre = "Escribe el nombre fantasía.";
    else if (clientes().some((c) => c.id !== id && normalizar(c.nombre) === normalizar(nombre))) campos.nombre = "Ya hay un cliente con ese nombre.";
    const g = x.garantiaMeses;
    if (g != null && !(Number.isInteger(g) && g >= 1 && g <= 120)) campos.garantiaMeses = "Entre 1 y 120 meses.";
    const marcasIn = [...new Set((x.marcas ?? []).map(limpio).filter(Boolean))];
    const marcas = marcasIn.length ? marcasIn : [nombre];
    if (id) {
      const c = cliOf(id)!;
      const unica = !marcasIn.length && c.marcas.length === 1 && c.marcas[0] === c.nombre;
      if (!unica) {
        const quita = (c.marcas as string[]).filter((m) => !marcas.includes(m)).map((m) => [m, sucursales().filter((s) => s.cli === id && s.marca === m).length] as const).find(([, n]) => n);
        if (quita) campos.marcas = `La marca «${quita[0]}» la usan ${quita[1]} ${plural(quita[1], "sucursal", "sucursales")}.`;
      }
    }
    if (x.logo && !/^data:image\/(png|jpeg|webp|svg\+xml);base64,/.test(x.logo)) campos.logo = "Usa una imagen PNG, JPG, WEBP o SVG.";
    else if (x.logo && x.logo.length > 2.8 * 1024 * 1024) campos.logo = "El logo pesa más de 2 MB.";
    if (Object.keys(campos).length) return { error: fallo("Revisa los datos marcados.", campos) };
    return { datos: { razon, nombre, rut: rut!, marcas, plan: x.planCalibracion, garMeses: g ?? null, estado: x.estado === "inactivo" ? "inactivo" : "activo", notas: String(x.notas ?? "").trim().slice(0, 1000) } };
  }

  function validarSucursal(id: string | null, x: DatosSucursal) {
    const campos: Record<string, string> = {};
    const c = cliOf(x.clienteId);
    const m = x.mallId ? mallOf(x.mallId) : null;
    const nombre = limpio(x.nombre);
    const dir = limpio(x.direccion);
    const comuna = comunaFmt(x.comuna);
    const tel = telDigitos(x.telefono);
    const marca = c?.marcas.includes(x.marca) ? x.marca : (c?.marcas[0] ?? "");
    if (!c) campos.clienteId = "Elige el cliente.";
    else if (!id && c.estado !== "activo") campos.clienteId = "El cliente está inactivo: actívalo antes de agregarle sucursales.";
    if (x.mallId && !m) campos.mallId = "Ese mall no existe.";
    if (nombre.length < 2) campos.nombre = "Escribe el nombre de la sucursal.";
    else if (c && sucursales().some((s) => s.id !== id && s.cli === c.id && s.marca === marca && normalizar(s.nombre) === normalizar(nombre)))
      campos.nombre = `${c.nombre} ya tiene una sucursal ${marca !== c.nombre ? marca + " " : ""}con ese nombre.`;
    if (!m && dir.length < 4) campos.direccion = "Escribe la calle y el número.";
    if (!m && !comuna) campos.comuna = "Escribe la comuna.";
    if (!m && !d().REGIONES.includes(x.region)) campos.region = "Elige la región.";
    if (tel && tel.length !== 9) campos.telefono = "Debe tener 9 dígitos.";
    const g = x.garantiaMeses;
    if (g != null && !(Number.isInteger(g) && g >= 1 && g <= 120)) campos.garantiaMeses = "Entre 1 y 120 meses.";
    let inst: Date | null = null;
    if (x.instalacion) {
      inst = /^\d{4}-\d{2}-\d{2}$/.test(x.instalacion) ? deTexto(x.instalacion) : null;
      if (!inst || isNaN(+inst) || inst > almacen().hoy) campos.instalacion = "La fecha no puede ser futura.";
    }
    if (Object.keys(campos).length) return { error: fallo("Revisa los datos marcados.", campos) };
    const com = m ? m.comuna : comuna;
    if (!d().REGION[com]) d().REGION[com] = m ? region(m.comuna) : x.region;
    const estado = (["activa", "observaciones", "inactiva"] as const).includes(x.estado) ? x.estado : "activa";
    return {
      c: c!,
      datos: {
        marca,
        mid: m ? m.id : null,
        mall: m ? m.nombre : null,
        nombre,
        dir: m ? (m.dir ?? "") : dir,
        comuna: com,
        codigo: limpio(x.codigo).toUpperCase().slice(0, 20),
        tel: tel ? telFormato(tel) : "",
        inst,
        remota: x.remota,
        garMeses: g ?? null,
        planP: c!.plan === true ? null : x.planPropio,
        estado,
        notas: String(x.notas ?? "").trim().slice(0, 1000),
      },
    };
  }

  function validarMall(id: string | null, x: DatosMall) {
    const campos: Record<string, string> = {};
    const nombre = limpio(x.nombre);
    const comuna = comunaFmt(x.comuna);
    const k = claveMall(nombre);
    if (nombre.length < 3) campos.nombre = "Escribe el nombre del mall.";
    else {
      const dup = malls().find((m) => m.id !== id && (claveMall(m.nombre) === k || (m.alias ?? []).some((a: string) => claveMall(a) === k)));
      if (dup) campos.nombre = `Ya existe como «${dup.nombre}»${dup.estado !== "activo" ? " (inactivo)" : ""}.`;
    }
    if (!comuna) campos.comuna = "Escribe la comuna.";
    if (!d().REGIONES.includes(x.region)) campos.region = "Elige la región.";
    if (Object.keys(campos).length) return { error: fallo("Revisa los datos marcados.", campos) };
    if (!d().REGION[comuna]) d().REGION[comuna] = x.region;
    return { datos: { nombre, dir: limpio(x.direccion).slice(0, 120) || null, comuna, estado: x.estado === "inactivo" ? "inactivo" : "activo" } };
  }

  /** Cuenta para una acción del admin (cualquier cliente). */
  const cuentaAdm = (id: string) => cuentas().find((u) => u.id === id);
  const atenderPendientes = (u: Crudo, res: string) => {
    for (const s of d().SOLIC as Crudo[]) if (s.u === u.id && s.estado === "pendiente") Object.assign(s, { estado: "atendida", res });
  };

  return {
    clientes: {
      async crearCliente(ctx, x) {
        exigirAdmin(ctx);
        const v = validarCliente(null, x);
        if (v.error) return v.error;
        const id = "c" + (Math.max(...clientes().map((c) => Number(String(c.id).slice(1)) || 0)) + 1);
        clientes().push({ id, suc: 0, cta: 0, vis: 0, ult: null, prueba: false, malls: 0, logo: x.logo ?? null, ...v.datos });
        cambio(ctx, `creaste el cliente <b>${esc(v.datos!.nombre)}</b>`, `/panel/clientes/${id}`);
        return { ok: true, datos: { id } };
      },
      async actualizarCliente(ctx, id, x) {
        exigirAdmin(ctx);
        const c = cliOf(id);
        if (!c) return fallo("No encontramos ese cliente.");
        const v = validarCliente(id, x);
        if (v.error) return v.error;
        // Si la marca era el nombre fantasía y se renombra, sus sucursales la siguen.
        const unica = !(x.marcas ?? []).filter(Boolean).length && c.marcas.length === 1 && c.marcas[0] === c.nombre;
        if (unica && v.datos!.nombre !== c.nombre) for (const s of sucursales()) if (s.cli === id && s.marca === c.nombre) s.marca = v.datos!.nombre;
        Object.assign(c, v.datos);
        if (x.logo !== undefined) c.logo = x.logo;
        if (id === d().PUMA_ID) Object.assign(d().CLIENTE, { razon: c.razon, rut: c.rut, logo: c.logo });
        cambio(ctx, `editaste el cliente <b>${esc(c.nombre)}</b>`, `/panel/clientes/${id}`);
        return ok;
      },
      async desactivarCliente(ctx, id, o) {
        exigirAdmin(ctx);
        const c = cliOf(id);
        if (!c) return fallo("No encontramos ese cliente.");
        if (c.estado !== "activo") return fallo("El cliente ya está inactivo.");
        const act = sucursales().filter((s) => s.cli === id && s.estado !== "inactiva");
        c.estado = "inactivo";
        if (o.sucursales)
          for (const s of act) {
            Object.assign(s, { estadoAntes: s.estado, estado: "inactiva", offCli: true });
            sincronizarPortal(s);
          }
        // Sus cuentas no entran mientras esté inactivo (lo exige el contexto en cada petición).
        for (const u of cuentas()) if (u.cli === id) revocarSesiones(u.id);
        cambio(ctx, `desactivaste el cliente <b>${esc(c.nombre)}</b>${o.sucursales && act.length ? " y sus sucursales" : ""}`, `/panel/clientes/${id}`);
        return { ok: true, datos: { sucursales: o.sucursales ? act.length : 0 } };
      },
      async activarCliente(ctx, id) {
        exigirAdmin(ctx);
        const c = cliOf(id);
        if (!c) return fallo("No encontramos ese cliente.");
        const vuelven = sucursales().filter((s) => s.cli === id && s.offCli);
        c.estado = "activo";
        for (const s of vuelven) {
          Object.assign(s, { estado: s.estadoAntes && s.estadoAntes !== "inactiva" ? s.estadoAntes : "activa", offCli: false });
          sincronizarPortal(s);
        }
        cambio(ctx, `activaste el cliente <b>${esc(c.nombre)}</b>`, `/panel/clientes/${id}`);
        return { ok: true, datos: { sucursales: vuelven.length } };
      },
      async subirLogoCliente(ctx, id, img) {
        exigirAdmin(ctx);
        const c = cliOf(id);
        if (!c) return fallo("No encontramos ese cliente.");
        if (!["image/png", "image/jpeg", "image/webp", "image/svg+xml"].includes(img.mime)) return fallo("Usa una imagen PNG, JPG, WEBP o SVG.");
        if (img.bytes.length > 2 * 1024 * 1024) return fallo("El logo pesa más de 2 MB.");
        c.logo = `data:${img.mime};base64,${Buffer.from(img.bytes).toString("base64")}`;
        if (id === d().PUMA_ID) d().CLIENTE.logo = c.logo;
        cambio(ctx, `cambiaste el logo de <b>${esc(c.nombre)}</b>`, `/panel/clientes/${id}`);
        return ok;
      },
      async quitarLogoCliente(ctx, id) {
        exigirAdmin(ctx);
        const c = cliOf(id);
        if (!c) return fallo("No encontramos ese cliente.");
        c.logo = null;
        if (id === d().PUMA_ID) d().CLIENTE.logo = null;
        cambio(ctx, `quitaste el logo de <b>${esc(c.nombre)}</b>`, `/panel/clientes/${id}`);
        return ok;
      },
    },

    sucursales: {
      async crearSucursal(ctx, x) {
        exigirAdmin(ctx);
        const v = validarSucursal(null, x);
        if (v.error) return v.error;
        const { c, datos } = v;
        const id = "s" + (Math.max(...sucursales().map((s) => Number(String(s.id).slice(1)) || 0)) + 1);
        const meses = datos!.garMeses ?? c!.garMeses ?? null;
        sucursales().push({ id, cli: c!.id, ...datos, gar: datos!.inst && meses ? sumaMeses(datos!.inst, meses) : null, ult: null, vis: 0, visD: [], prob: [], res: [] });
        sincronizar();
        cambio(ctx, `creaste la sucursal <b>${esc(datos!.nombre)}</b> de ${esc(c!.nombre)}`, `/panel/sucursales?id=${id}`);
        return { ok: true, datos: { id } };
      },
      async actualizarSucursal(ctx, id, x) {
        exigirAdmin(ctx);
        const s = sucOf(id);
        if (!s) return fallo("No encontramos esa sucursal.");
        // No se cambia de cliente: para eso se desactiva y se crea otra.
        const v = validarSucursal(id, { ...x, clienteId: s.cli });
        if (v.error) return v.error;
        const { c, datos } = v;
        const meses = datos!.garMeses ?? c!.garMeses ?? null;
        Object.assign(s, datos);
        if (datos!.inst && meses) s.gar = sumaMeses(datos!.inst, meses);
        if (datos!.estado !== "inactiva") s.offCli = false;
        sincronizarPortal(s);
        cambio(ctx, `editaste la sucursal <b>${esc(s.nombre)}</b> de ${esc(c!.nombre)}`, `/panel/sucursales?id=${id}`);
        return ok;
      },
      async desactivarSucursal(ctx, id) {
        exigirAdmin(ctx);
        const s = sucOf(id);
        if (!s) return fallo("No encontramos esa sucursal.");
        Object.assign(s, { estadoAntes: s.estado, estado: "inactiva", offCli: false });
        sincronizarPortal(s);
        cambio(ctx, `desactivaste la sucursal <b>${esc(s.nombre)}</b> de ${esc(cliOf(s.cli)?.nombre ?? "")}`, `/panel/sucursales?id=${id}`);
        return ok;
      },
      async activarSucursal(ctx, id) {
        exigirAdmin(ctx);
        const s = sucOf(id);
        if (!s) return fallo("No encontramos esa sucursal.");
        Object.assign(s, { estado: s.estadoAntes && s.estadoAntes !== "inactiva" ? s.estadoAntes : "activa", offCli: false });
        sincronizarPortal(s);
        cambio(ctx, `activaste la sucursal <b>${esc(s.nombre)}</b>`, `/panel/sucursales?id=${id}`);
        return { ok: true, datos: cliOf(s.cli)?.estado === "activo" ? {} : { aviso: "Sucursal activa. Ojo: su cliente sigue inactivo." } };
      },
    },

    malls: {
      async listarMalls(ctx) {
        exigirAdmin(ctx);
        // API: GET /admin/malls
        return malls().map(mallAdm);
      },
      async crearMall(ctx, x) {
        exigirAdmin(ctx);
        const v = validarMall(null, x);
        if (v.error) return v.error;
        const id = "m" + (Math.max(...malls().map((m) => Number(String(m.id).slice(1)) || 0)) + 1);
        malls().push({ id, alias: [], ...v.datos });
        cambio(ctx, `creaste el mall <b>${esc(v.datos!.nombre)}</b>`, `/panel/malls?id=${id}`);
        return { ok: true, datos: { id } };
      },
      async actualizarMall(ctx, id, x) {
        exigirAdmin(ctx);
        const m = mallOf(id);
        if (!m) return fallo("No encontramos ese mall.");
        const v = validarMall(id, x);
        if (v.error) return v.error;
        Object.assign(m, v.datos);
        // Un mall tiene una sola dirección, que heredan sus sucursales.
        for (const s of sucursales())
          if (s.mid === id) {
            Object.assign(s, { mall: m.nombre, comuna: m.comuna, ...(m.dir ? { dir: m.dir } : {}) });
            sincronizarPortal(s);
          }
        cambio(ctx, `editaste el mall <b>${esc(m.nombre)}</b>`, `/panel/malls?id=${id}`);
        return ok;
      },
      async desactivarMall(ctx, id) {
        exigirAdmin(ctx);
        const m = mallOf(id);
        if (!m) return fallo("No encontramos ese mall.");
        m.estado = "inactivo";
        cambio(ctx, `desactivaste el mall <b>${esc(m.nombre)}</b>`, `/panel/malls?id=${id}`);
        return ok;
      },
      async activarMall(ctx, id) {
        exigirAdmin(ctx);
        const m = mallOf(id);
        if (!m) return fallo("No encontramos ese mall.");
        m.estado = "activo";
        cambio(ctx, `activaste el mall <b>${esc(m.nombre)}</b>`, `/panel/malls?id=${id}`);
        return ok;
      },
    },

    panel: {
      async dashboard(ctx) {
        exigirAdmin(ctx);
        const A = d().ADM;
        const dmyIso = (t: string) => t.split("-").reverse().join("-");
        // La dona, la antigüedad y el total salen de los problemas actuales
        // (prototipo JS:5456-5458), así lo editado en Problemas se ve aquí.
        const todos = (d().PB_ALL ?? []) as Crudo[];
        const abiertos = todos.filter((p) => p.estado !== "resuelto");
        const hoy = almacen().hoy;
        const dias = (f: Date) => Math.round((+hoy - +f) / 864e5);
        const porTipo = new Map<string, number>();
        for (const p of abiertos) porTipo.set(p.tipo, (porTipo.get(p.tipo) ?? 0) + 1);
        const tipos = [...porTipo].sort((x, y) => Number(x[0] === "Otro") - Number(y[0] === "Otro") || y[1] - x[1]);
        const edad = ([["0 a 7 días", 0, 7, "#C39BD3"], ["8 a 30 días", 8, 30, "#6A1F7E"], ["31 a 90 días", 31, 90, "#F2A600"], ["Más de 90 días", 91, Infinity, "#B3261E"]] as const).map(
          ([l, a, b, c]): [string, number, string] => [l, abiertos.filter((p) => { const n = dias(p.fecha); return n >= a && n <= b; }).length, c]
        );
        // Problemas recientes: los del prototipo, con solo los tipos que siguen abiertos.
        const probs = ((A.probs ?? []) as [string, string, string, string, string[], string][])
          .map(([fo, fe, cl, su, tp, nota]): [string, string, string, string, string[], string] => {
            const delFolio = todos.filter((x) => x.folio === fo);
            const tiposP = tp.filter((t) => !delFolio.length || delFolio.some((x) => x.tipo === t && x.estado !== "resuelto"));
            return [fo, dmyIso(fe), cl, su, tiposP, nota];
          })
          .filter((p) => p[4].length);
        return {
          correo: d().USUARIO_ADM.correo,
          clientesActivos: clientes().filter((c) => c.estado === "activo").length,
          clientesInactivos: clientes().filter((c) => c.estado !== "activo").length,
          sucursales: sucursales().filter((s) => s.estado !== "inactiva").length,
          malls: malls().filter((m) => m.estado === "activo" && sucursales().some((s) => s.mid === m.id)).length,
          cuentas: cuentas().length,
          problemas: abiertos.length,
          meses: A.meses,
          tipos,
          top: A.top,
          edad,
          prox: A.prox.map((p: Crudo[]) => [p[0], p[1], p[2], p[3], p[4], p[5], p[6] ?? null]),
          probs,
          act: A.act,
        };
      },
      async listarClientes(ctx) {
        exigirAdmin(ctx);
        return clientes().map(clienteAdm);
      },
      async listarSucursales(ctx) {
        exigirAdmin(ctx);
        return sucursales().map(sucursalAdm);
      },
      async comunas(ctx) {
        exigirAdmin(ctx);
        return { ...d().REGION };
      },
      async regiones(ctx) {
        exigirAdmin(ctx);
        return [...d().REGIONES];
      },
      async listarCuentas(ctx) {
        exigirAdmin(ctx);
        return cuentas().map(cuentaDto);
      },
      async listarRoles(ctx) {
        exigirAdmin(ctx);
        return (d().ROLES_P as Crudo[]).filter((r) => !r.cli).map((r): RolPortal => ({ id: r.id, nombre: r.nombre, descripcion: r.desc ?? "", alcance: r.alc ?? "libre", permisos: r.perms ?? [], base: true }));
      },
      async listarSolicitudes(ctx) {
        exigirAdmin(ctx);
        return (d().SOLIC as Crudo[]).filter((s) => cuentaAdm(s.u)).map((s) => ({ id: s.id, cuentaId: s.u, pedida: aFechaHora(s.t), canal: s.canal, estado: s.estado, resultado: s.res ?? "" }));
      },
      async crearCuenta(ctx, x: DatosCuentaAdm) {
        exigirAdmin(ctx);
        const campos: Record<string, string> = {};
        const c = cliOf(x.clienteId);
        const nombre = limpio(x.nombre);
        const correo = String(x.correo ?? "").trim().toLowerCase();
        const tel = telDigitos(x.telefono);
        if (!c || c.estado !== "activo" || c.prueba) campos.clienteId = "Elige el cliente.";
        if (nombre.length < 3) campos.nombre = "Escribe nombre y apellido.";
        if (!correoValido(correo)) campos.correo = "Revisa el formato del correo.";
        else if (cuentas().some((u) => u.correo === correo) || d().USUARIO_ADM.correo.toLowerCase() === correo) campos.correo = "Ese correo ya tiene una cuenta en el portal.";
        if (tel && tel.length !== 9) campos.telefono = "Debe tener 9 dígitos.";
        const r = rolCrudo(x.rol);
        if (!r || (r.cli && r.cli !== x.clienteId)) campos.rol = "Elige el rol.";
        const a = c && r ? alcanceValido(c.id, x.rol, x.alcance) : {};
        if (a.error) campos.alcance = a.error;
        if (Object.keys(campos).length) return fallo("Revisa los datos marcados.", campos);
        const tmp = x.entrega === "tmp";
        const id = "u" + (cuentas().reduce((m, u) => Math.max(m, Number(String(u.id).slice(1)) || 0), 0) + 1);
        const hoy = almacen().hoy;
        const u: Crudo = { id, cli: c!.id, nombre, correo, tel: tel ? telFormato(tel) : "", rol: x.rol, alcance: a.alcance, estado: tmp ? "activa" : "invitada", por: { n: usuarioAdm(), dmc: true }, creada: hoy, ult: null, bit: [] };
        bitYo(u, "creó la cuenta");
        bitYo(u, tmp ? "generó una contraseña temporal" : "envió la invitación al correo");
        cuentas().push(u);
        sincronizar();
        if (tmp) almacen().clavesCambiadas.add(id); // solo marca: el texto de la clave nunca se guarda
        cambio(ctx, `creaste la cuenta de <b>${esc(nombre)}</b>`, `/panel/cuentas?id=${id}`);
        return { ok: true, datos: { id, ...(tmp ? { claveTemporal: claveTemporal() } : {}) } };
      },
      async actualizarCuenta(ctx, id, cambios: CambiosCuenta) {
        exigirAdmin(ctx);
        const u = cuentaAdm(id);
        if (!u) return fallo("No encontramos esa cuenta.");
        if ("rol" in cambios) {
          const r = rolCrudo(cambios.rol);
          if (!r || (r.cli && r.cli !== u.cli)) return fallo("Elige el rol.");
          if (cambios.rol === u.rol) return { ok: true, datos: {} };
          u.rol = cambios.rol;
          bitYo(u, `cambió el rol a «${r.nombre}»`);
          cambio(ctx, `cambiaste el rol de <b>${esc(u.nombre)}</b> a ${esc(r.nombre)}`, `/panel/cuentas?id=${id}`);
          const alc = r.alc ?? "libre";
          if (alc === "todo") u.alcance = { t: "todo", v: [] };
          if ((alc === "una" && !(u.alcance.t === "sucursales" && u.alcance.v.length === 1)) || (alc === "varias" && u.alcance.t === "todo"))
            return { ok: true, datos: { aviso: alc === "una" ? "Ahora elige su tienda" : "Ahora elige sus tiendas" } };
          return { ok: true, datos: { aviso: "Rol actualizado" } };
        }
        if ("alcance" in cambios) {
          const a = alcanceValido(u.cli, u.rol, cambios.alcance);
          if (a.error) return fallo(a.error, { alcance: a.error });
          if (JSON.stringify(a.alcance) === JSON.stringify(u.alcance)) return { ok: true, datos: {} };
          u.alcance = a.alcance;
          bitYo(u, "cambió las sucursales que puede ver");
          cambio(ctx, `cambiaste lo que ve <b>${esc(u.nombre)}</b>`, `/panel/cuentas?id=${id}`);
          return { ok: true, datos: { aviso: "Acceso actualizado" } };
        }
        const x = cambios.datos;
        const campos: Record<string, string> = {};
        const nombre = limpio(x.nombre ?? "");
        const correo = String(x.correo ?? "").trim().toLowerCase();
        const tel = telDigitos(x.telefono);
        if (nombre.length < 3) campos.nombre = "Escribe nombre y apellido.";
        if (!correoValido(correo)) campos.correo = "Revisa el formato del correo.";
        else if (cuentas().some((z) => z !== u && z.correo === correo) || d().USUARIO_ADM.correo.toLowerCase() === correo) campos.correo = "Ese correo ya tiene una cuenta en el portal.";
        if (tel && tel.length !== 9) campos.telefono = "Debe tener 9 dígitos.";
        if (Object.keys(campos).length) return fallo("Revisa los datos marcados.", campos);
        const telF = tel ? telFormato(tel) : "";
        if (nombre === u.nombre && correo === u.correo && telF === (u.tel ?? "")) return { ok: true, datos: {} };
        const mailNuevo = correo !== u.correo;
        Object.assign(u, { nombre, correo, tel: telF });
        bitYo(u, "editó sus datos de contacto");
        cambio(ctx, `editaste los datos de <b>${esc(u.nombre)}</b>`, `/panel/cuentas?id=${id}`);
        return { ok: true, datos: { aviso: mailNuevo ? "Datos guardados. Desde ahora entra con el correo nuevo." : "Datos guardados" } };
      },
      async enviarEnlaceClave(ctx, id) {
        exigirAdmin(ctx);
        const u = cuentaAdm(id);
        if (!u) return fallo("No encontramos esa cuenta.");
        if (u.estado === "suspendida") return fallo("La cuenta está suspendida: reactívala primero.");
        const inv = u.estado === "invitada";
        bitYo(u, inv ? "reenvió la invitación" : "envió un enlace para restablecer la contraseña");
        atenderPendientes(u, `Se envió un enlace a ${u.correo}.`);
        cambio(ctx, `${inv ? "reenviaste la invitación" : "enviaste un enlace de contraseña"} a <b>${esc(u.nombre)}</b>`, `/panel/cuentas?id=${id}`);
        return { ok: true, datos: { invitacion: inv } };
      },
      async generarClaveTemporal(ctx, id) {
        exigirAdmin(ctx);
        const u = cuentaAdm(id);
        if (!u) return fallo("No encontramos esa cuenta.");
        if (u.estado === "suspendida") return fallo("La cuenta está suspendida: reactívala primero.");
        bitYo(u, "generó una contraseña temporal");
        atenderPendientes(u, "Se generó una contraseña temporal.");
        almacen().clavesCambiadas.add(u.id);
        cambio(ctx, `generaste una contraseña temporal para <b>${esc(u.nombre)}</b>`, `/panel/cuentas?id=${id}`);
        return { ok: true, datos: { clave: claveTemporal() } };
      },
      async suspenderCuenta(ctx, id) {
        exigirAdmin(ctx);
        const u = cuentaAdm(id);
        if (!u) return fallo("No encontramos esa cuenta.");
        u.estado = "suspendida";
        bitYo(u, "suspendió la cuenta");
        revocarSesiones(u.id);
        cambio(ctx, `suspendiste la cuenta de <b>${esc(u.nombre)}</b>`, `/panel/cuentas?id=${id}`);
        return ok;
      },
      async reactivarCuenta(ctx, id) {
        exigirAdmin(ctx);
        const u = cuentaAdm(id);
        if (!u) return fallo("No encontramos esa cuenta.");
        u.estado = u.ult ? "activa" : "invitada";
        bitYo(u, "reactivó la cuenta");
        cambio(ctx, `reactivaste la cuenta de <b>${esc(u.nombre)}</b>`, `/panel/cuentas?id=${id}`);
        return ok;
      },
      async eliminarCuenta(ctx, id) {
        exigirAdmin(ctx);
        const u = cuentaAdm(id);
        if (!u) return fallo("No encontramos esa cuenta.");
        const L = cuentas();
        L.splice(L.indexOf(u), 1);
        for (const s of d().SOLIC as Crudo[]) if (s.u === u.id && s.estado === "pendiente") s.estado = "descartada";
        revocarSesiones(u.id);
        sincronizar();
        cambio(ctx, `eliminaste la cuenta de <b>${esc(u.nombre)}</b>`, null);
        return ok;
      },
      async atenderSolicitud(ctx, id, como) {
        exigirAdmin(ctx);
        const s = (d().SOLIC as Crudo[]).find((x) => x.id === id);
        const u = s && cuentaAdm(s.u);
        if (!s || !u) return fallo("No encontramos esa solicitud.");
        if (s.estado !== "pendiente") return fallo("Esa solicitud ya se atendió.");
        if (como === "descartar") {
          Object.assign(s, { estado: "descartada", res: `Descartada por ${usuarioAdm()}.` });
          cambio(ctx, `descartaste la solicitud de contraseña de <b>${esc(u.nombre)}</b>`, "/panel/cuentas?tab=solic");
          return { ok: true, datos: {} };
        }
        if (u.estado === "suspendida") return fallo("La cuenta está suspendida: reactívala primero.");
        if (como === "enlace") {
          Object.assign(s, { estado: "atendida", res: `Se envió un enlace a ${u.correo} (vence en 24 horas).` });
          bitYo(u, "envió un enlace para restablecer la contraseña");
          cambio(ctx, `enviaste un enlace de contraseña a <b>${esc(u.nombre)}</b>`, `/panel/cuentas?id=${u.id}`);
          return { ok: true, datos: {} };
        }
        Object.assign(s, { estado: "atendida", res: "Se generó una contraseña temporal." });
        bitYo(u, "generó una contraseña temporal");
        almacen().clavesCambiadas.add(u.id);
        cambio(ctx, `generaste una contraseña temporal para <b>${esc(u.nombre)}</b>`, `/panel/cuentas?id=${u.id}`);
        return { ok: true, datos: { clave: claveTemporal() } };
      },
      async perfil(ctx) {
        exigirAdmin(ctx);
        const u = d().USUARIO_ADM;
        return {
          nombre: u.nombre,
          correo: u.correo,
          usuario: u.usuario ?? "",
          telefono: u.telefono ?? "",
          cargo: u.cargo ?? "",
          foto: almacen().perfiles.get(ctx.cuentaId)?.foto ?? null,
          rol: u.rol,
          alcance: u.alcance ?? "Todos los clientes",
          creada: aFecha(u.creada),
          ingreso: aFechaHora(u.ingreso),
          dosPasos: !!u.dosPasos,
          avisos: (d().AP_NTF as Crudo[]).map((o) => ({ k: o.k, t: o.t, s: o.s, on: !!o.on })),
        };
      },
      async guardarPerfil(ctx, x) {
        exigirAdmin(ctx);
        const u = d().USUARIO_ADM;
        const campos: Record<string, string> = {};
        const nombre = limpio(x.nombre);
        const correo = String(x.correo ?? "").trim().toLowerCase();
        const tel = telDigitos(x.telefono);
        if (nombre.length < 3) campos.nombre = "Escribe tu nombre y apellido.";
        if (!correoValido(correo)) campos.correo = "Revisa el formato del correo.";
        else if (cuentas().some((z) => z.correo === correo)) campos.correo = "Ese correo ya lo usa una cuenta del portal.";
        if (tel && tel.length !== 9) campos.telefono = "Debe tener 9 dígitos, por ejemplo 9 1234 5678.";
        if (Object.keys(campos).length) return fallo("Revisa los datos marcados.", campos);
        const mailNuevo = correo !== u.correo;
        Object.assign(u, { nombre, correo, telefono: tel ? telFormato(tel) : "", cargo: limpio(x.cargo).slice(0, 60) });
        cambio(ctx, mailNuevo ? `cambiaste tu correo a <b>${esc(correo)}</b>` : "actualizaste tus datos", "/panel/perfil");
        return ok;
      },
      async guardarAviso(ctx, k, on) {
        exigirAdmin(ctx);
        const o = (d().AP_NTF as Crudo[]).find((x) => x.k === k);
        if (!o) return fallo("Ese aviso no existe.");
        o.on = on;
        return ok;
      },
      async dosPasos(ctx, activa) {
        exigirAdmin(ctx);
        d().USUARIO_ADM.dosPasos = activa;
        cambio(ctx, `${activa ? "activaste" : "desactivaste"} la verificación en dos pasos`, "/panel/perfil");
        return ok;
      },
      async misCambios(ctx) {
        return misCambiosDemo(ctx);
      },
      async registrarCambio(ctx, html, enlace) {
        cambio(ctx, html, enlace);
      },
    },
  };
}

