"use server";
import { refresh } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { getRepos } from "@/lib/datos";
import type { Resultado } from "@/lib/datos/contratos/comun";
import { SinPermiso, SoloLectura } from "@/lib/datos/errores";
import type { CambiosCuenta, DatosCliente, DatosCuentaAdm, DatosMall, DatosSucursal } from "@/lib/datos/repos";
import { log } from "@/lib/log";
import { exigirContexto } from "@/lib/server/contexto";

// Server Actions de la vista de administración (primera mitad): clientes,
// sucursales, malls, cuentas del portal y Mi cuenta. Cada una exige un admin
// fuera de la vista cliente; la capa de datos valida de nuevo y deja la línea
// en «Mis cambios». Al terminar, refresh() vuelve a pintar la página y los
// contadores del menú.

type Ctx = Awaited<ReturnType<typeof exigirContexto>>;

/** Mensaje para cualquier error inesperado: sin detalles internos (quedan en el log). */
const ERROR_GENERICO = "No pudimos completar la acción. Inténtalo de nuevo en un momento.";

/**
 * Envoltorio de toda acción del panel: exige admin, corre la acción y, si sale bien,
 * vuelve a pintar. NUNCA lanza: un error inesperado vuelve como Resultado de fallo
 * con un mensaje genérico (el detalle queda en el log), para que la pantalla avise.
 */
async function accion<T>(fn: (ctx: Ctx) => Promise<Resultado<T>>): Promise<Resultado<T>> {
  let ctx: Ctx | null = null;
  try {
    ctx = await exigirContexto({ tipo: "admin", escritura: true });
    const r = await fn(ctx);
    if (r.ok) refresh();
    return r;
  } catch (e) {
    // Las señales internas de Next (redirect, notFound) siguen su curso.
    unstable_rethrow(e);
    if (e instanceof SinPermiso || e instanceof SoloLectura) return { ok: false, error: e.message };
    log.error("accion.panel", { usuarioId: ctx?.cuentaId ?? null, err: e });
    return { ok: false, error: ERROR_GENERICO };
  }
}

const txt = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
const tri = (v: unknown) => (v === true ? true : v === false ? false : null);
const meses = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
const repos = () => getRepos();

// ── Clientes ────────────────────────────────────────────────────────────────
function datosCliente(x: DatosCliente): DatosCliente {
  return {
    razonSocial: txt(x.razonSocial, 120),
    rut: txt(x.rut, 14),
    nombre: txt(x.nombre, 60),
    marcas: (Array.isArray(x.marcas) ? x.marcas : []).map((m) => txt(m, 60)).filter(Boolean).slice(0, 20),
    planCalibracion: tri(x.planCalibracion),
    garantiaMeses: meses(x.garantiaMeses),
    estado: x.estado === "inactivo" ? "inactivo" : "activo",
    notas: txt(x.notas, 1000),
    ...(x.logo === undefined ? {} : { logo: x.logo === null ? null : String(x.logo) }),
  };
}

/** API: POST /admin/clientes */
export async function crearCliente(x: DatosCliente) {
  return accion((ctx) => repos().clientes.crearCliente(ctx, datosCliente(x)));
}
/** API: PUT /admin/clientes/{id} */
export async function actualizarCliente(id: string, x: DatosCliente) {
  return accion((ctx) => repos().clientes.actualizarCliente(ctx, String(id), datosCliente(x)));
}
/** API: POST /admin/clientes/{id}/desactivar {sucursales} */
export async function desactivarCliente(id: string, conSucursales: boolean) {
  return accion((ctx) => repos().clientes.desactivarCliente(ctx, String(id), { sucursales: conSucursales === true }));
}
/** API: POST /admin/clientes/{id}/activar */
export async function activarCliente(id: string) {
  return accion((ctx) => repos().clientes.activarCliente(ctx, String(id)));
}
/** API: PUT /admin/clientes/{id}/logo  (el navegador ya lo dejó en 256 px; SVG tal cual) */
export async function subirLogoCliente(id: string, dataUrl: string) {
  return accion(async (ctx) => {
    const m = /^data:(image\/(?:png|jpeg|webp|svg\+xml));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl ?? ""));
    if (!m) return { ok: false, error: "No pudimos leer la imagen." };
    return repos().clientes.subirLogoCliente(ctx, String(id), { mime: m[1], bytes: new Uint8Array(Buffer.from(m[2], "base64")) });
  });
}
/** API: DELETE /admin/clientes/{id}/logo */
export async function quitarLogoCliente(id: string) {
  return accion((ctx) => repos().clientes.quitarLogoCliente(ctx, String(id)));
}

// ── Sucursales ──────────────────────────────────────────────────────────────
function datosSucursal(x: DatosSucursal): DatosSucursal {
  return {
    clienteId: txt(x.clienteId, 20),
    marca: txt(x.marca, 60),
    mallId: x.mallId ? txt(x.mallId, 20) : null,
    nombre: txt(x.nombre, 80),
    direccion: txt(x.direccion, 120),
    comuna: txt(x.comuna, 40),
    region: txt(x.region, 40),
    codigo: txt(x.codigo, 20),
    telefono: txt(x.telefono, 20),
    instalacion: x.instalacion ? txt(x.instalacion, 10) : null,
    remota: tri(x.remota),
    garantiaMeses: meses(x.garantiaMeses),
    planPropio: tri(x.planPropio),
    estado: x.estado === "inactiva" ? "inactiva" : x.estado === "observaciones" ? "observaciones" : "activa",
    notas: txt(x.notas, 1000),
  };
}

/** API: POST /admin/sucursales */
export async function crearSucursal(x: DatosSucursal) {
  return accion((ctx) => repos().sucursales.crearSucursal(ctx, datosSucursal(x)));
}
/** API: PUT /admin/sucursales/{id} */
export async function actualizarSucursal(id: string, x: DatosSucursal) {
  return accion((ctx) => repos().sucursales.actualizarSucursal(ctx, String(id), datosSucursal(x)));
}
/** API: POST /admin/sucursales/{id}/desactivar */
export async function desactivarSucursal(id: string) {
  return accion((ctx) => repos().sucursales.desactivarSucursal(ctx, String(id)));
}
/** API: POST /admin/sucursales/{id}/activar */
export async function activarSucursal(id: string) {
  return accion((ctx) => repos().sucursales.activarSucursal(ctx, String(id)));
}

// ── Malls ───────────────────────────────────────────────────────────────────
const datosMall = (x: DatosMall): DatosMall => ({ nombre: txt(x.nombre, 80), direccion: txt(x.direccion, 120), comuna: txt(x.comuna, 40), region: txt(x.region, 40), estado: x.estado === "inactivo" ? "inactivo" : "activo" });

/** API: POST /admin/malls */
export async function crearMall(x: DatosMall) {
  return accion((ctx) => repos().malls.crearMall(ctx, datosMall(x)));
}
/** API: PUT /admin/malls/{id} */
export async function actualizarMall(id: string, x: DatosMall) {
  return accion((ctx) => repos().malls.actualizarMall(ctx, String(id), datosMall(x)));
}
/** API: POST /admin/malls/{id}/desactivar */
export async function desactivarMall(id: string) {
  return accion((ctx) => repos().malls.desactivarMall(ctx, String(id)));
}
/** API: POST /admin/malls/{id}/activar */
export async function activarMall(id: string) {
  return accion((ctx) => repos().malls.activarMall(ctx, String(id)));
}

// ── Cuentas del portal ──────────────────────────────────────────────────────
const alcance = (a: DatosCuentaAdm["alcance"] | undefined): DatosCuentaAdm["alcance"] => ({
  t: a?.t === "regiones" || a?.t === "sucursales" ? a.t : "todo",
  v: (Array.isArray(a?.v) ? a.v : []).map((v) => txt(v, 80)).slice(0, 500),
});

/** API: POST /admin/cuentas {cliente, nombre, correo, telefono, rol, alcance, entrega}. La clave temporal vuelve UNA vez. */
export async function crearCuentaAdm(x: DatosCuentaAdm) {
  return accion((ctx) =>
    repos().panel.crearCuenta(ctx, { clienteId: txt(x.clienteId, 20), nombre: txt(x.nombre, 80), correo: txt(x.correo, 120), telefono: txt(x.telefono, 20), rol: txt(x.rol, 40), alcance: alcance(x.alcance), entrega: x.entrega === "tmp" ? "tmp" : "inv" })
  );
}
/** API: PUT /admin/cuentas/{id} {rol} | {alcance} | {nombre, correo, telefono} */
export async function actualizarCuentaAdm(id: string, cambios: CambiosCuenta) {
  return accion((ctx) => {
    if ("rol" in cambios) return repos().panel.actualizarCuenta(ctx, String(id), { rol: txt(cambios.rol, 40) });
    if ("alcance" in cambios) return repos().panel.actualizarCuenta(ctx, String(id), { alcance: alcance(cambios.alcance) });
    const dt = cambios.datos ?? { correo: "", telefono: "" };
    return repos().panel.actualizarCuenta(ctx, String(id), { datos: { nombre: txt(dt.nombre, 80), correo: txt(dt.correo, 120), telefono: txt(dt.telefono, 20) } });
  });
}
/** API: POST /admin/cuentas/{id}/enlace-clave  (o reenvía la invitación) */
export async function enviarEnlaceAdm(id: string) {
  return accion((ctx) => repos().panel.enviarEnlaceClave(ctx, String(id)));
}
/** API: POST /admin/cuentas/{id}/clave-temporal  (vuelve UNA vez; no se guarda su texto) */
export async function claveTemporalAdm(id: string) {
  return accion((ctx) => repos().panel.generarClaveTemporal(ctx, String(id)));
}
/** API: POST /admin/cuentas/{id}/suspender */
export async function suspenderCuentaAdm(id: string) {
  return accion((ctx) => repos().panel.suspenderCuenta(ctx, String(id)));
}
/** API: POST /admin/cuentas/{id}/reactivar */
export async function reactivarCuentaAdm(id: string) {
  return accion((ctx) => repos().panel.reactivarCuenta(ctx, String(id)));
}
/** API: DELETE /admin/cuentas/{id} */
export async function eliminarCuentaAdm(id: string) {
  return accion((ctx) => repos().panel.eliminarCuenta(ctx, String(id)));
}
/** API: POST /admin/solicitudes-clave/{id}/{enlace|clave-temporal|descartar} */
export async function atenderSolicitud(id: string, como: "enlace" | "temporal" | "descartar") {
  return accion((ctx) => repos().panel.atenderSolicitud(ctx, String(id), como === "temporal" || como === "descartar" ? como : "enlace"));
}

// ── Mi cuenta (admin) ───────────────────────────────────────────────────────
/** API: PUT /admin/perfil {nombre, correo, telefono: '+56' + dígitos, cargo} */
export async function guardarPerfilAdm(x: { nombre: string; correo: string; telefono: string; cargo: string }) {
  return accion((ctx) => repos().panel.guardarPerfil(ctx, { nombre: txt(x.nombre, 80), correo: txt(x.correo, 120), telefono: txt(x.telefono, 20), cargo: txt(x.cargo, 60) }));
}
/** API: PUT /admin/perfil/foto (ya recortada a 256 × 256) */
export async function subirFotoAdm(dataUrl: string) {
  return accion(async (ctx) => {
    const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl ?? ""));
    if (!m) return { ok: false, error: "No pudimos leer la imagen." };
    const r = await repos().perfil.subirFoto(ctx, { mime: m[1], bytes: new Uint8Array(Buffer.from(m[2], "base64")) });
    if (r.ok) await repos().panel.registrarCambio(ctx, "cambiaste tu foto", "/panel/perfil");
    return r;
  });
}
/** API: DELETE /admin/perfil/foto */
export async function quitarFotoAdm() {
  return accion(async (ctx) => {
    const r = await repos().perfil.quitarFoto(ctx);
    if (r.ok) await repos().panel.registrarCambio(ctx, "quitaste tu foto", "/panel/perfil");
    return r;
  });
}
/** API: PUT /admin/perfil/avisos */
export async function guardarAvisoAdm(clave: string, activo: boolean) {
  return accion(async (ctx) => {
    const r = await repos().panel.guardarAviso(ctx, txt(clave, 20), activo === true);
    if (r.ok) await repos().panel.registrarCambio(ctx, "cambiaste tus avisos por correo", "/panel/perfil");
    return r;
  });
}
/** API: PUT /admin/perfil/dos-pasos {activa} */
export async function dosPasosAdm(activa: boolean) {
  return accion((ctx) => repos().panel.dosPasos(ctx, activa === true));
}
/** API: PUT /admin/perfil/clave {actual, nueva} */
export async function cambiarClaveAdm(actual: string, nueva: string) {
  return accion(async (ctx) => {
    const r = await repos().perfil.cambiarContrasena(ctx, String(actual ?? ""), String(nueva ?? ""));
    if (r.ok) await repos().panel.registrarCambio(ctx, "cambiaste tu contraseña", "/panel/perfil");
    return r;
  });
}
/** API: DELETE /admin/perfil/sesiones/{id} */
export async function cerrarSesionAdm(id: string) {
  return accion(async (ctx) => {
    const r = await repos().sesiones.cerrarSesion(ctx, String(id));
    if (r.ok) await repos().panel.registrarCambio(ctx, "cerraste una sesión abierta", "/panel/perfil");
    return r;
  });
}
/** API: DELETE /admin/perfil/sesiones?otras=1 */
export async function cerrarOtrasSesionesAdm() {
  return accion(async (ctx) => {
    const r = await repos().sesiones.cerrarOtrasSesiones(ctx);
    if (r.ok) await repos().panel.registrarCambio(ctx, "cerraste las demás sesiones", "/panel/perfil");
    return r;
  });
}
