"use server";
import { refresh } from "next/cache";
import { getRepos } from "@/lib/datos";
import type { Permiso, Resultado } from "@/lib/datos/contratos/comun";
import type { PrioridadTicket } from "@/lib/datos/contratos/modulos";
import { SinPermiso, SoloLectura } from "@/lib/datos/errores";
import type { CambiosCuenta, DatosCuenta } from "@/lib/datos/repos";
import { telDigitos } from "@/lib/datos/reglas/texto";
import { exigirContexto } from "@/lib/server/contexto";

// Server Actions de la vista cliente (fases 5 a 9): tickets, trabajos,
// cotizaciones y despachos, credenciales de locales y Mi perfil. Cada una
// exige la sesión, el permiso y que no sea la vista cliente del admin (solo
// lectura); la capa de datos vuelve a filtrar por cliente y alcance. Al
// terminar, refresh() vuelve a pintar la página y los contadores del menú.

type Ctx = Awaited<ReturnType<typeof exigirContexto>>;
/** Línea de «Mis cambios» de una acción que salió bien: [texto con <b> y nombres escapados, enlace]. */
type Cambio<T> = (r: T) => [string, string | null] | null;

async function accion<T>(permiso: Permiso | null, fn: (ctx: Ctx) => Promise<Resultado<T>>, cambio?: Cambio<T>): Promise<Resultado<T>> {
  try {
    const ctx = await exigirContexto({ tipo: "cliente", escritura: true, ...(permiso ? { permiso } : {}) });
    const r = await fn(ctx);
    if (r.ok) {
      const c = cambio?.(r.datos);
      // «Mis cambios» no debe tumbar la acción que ya se hizo.
      if (c) await getRepos().notificaciones.registrarCambio(ctx, c[0], c[1]).catch(() => {});
      refresh();
    }
    return r;
  } catch (e) {
    if (e instanceof SinPermiso || e instanceof SoloLectura) return { ok: false, error: e.message };
    throw e;
  }
}

const txt = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
const esc = (t: string) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const q = encodeURIComponent;
const PRIORIDADES: PrioridadTicket[] = ["baja", "media", "alta", "critica"];
const TIPOS_FALLA = ["con", "fal", "eti", "dan", "ene", "sin", "otr"];

// ── Tickets ─────────────────────────────────────────────────────────────────
export async function reportarFalla(x: { sucursal: string; tipos: string[]; prioridad: string; descripcion: string; contacto: string; telefono: string; adjuntos: number }) {
  return accion("tk", async (ctx) => {
    const tipos = [...new Set((Array.isArray(x.tipos) ? x.tipos : []).filter((t) => TIPOS_FALLA.includes(t)))];
    const descripcion = txt(x.descripcion, 600);
    const contacto = txt(x.contacto, 80).replace(/\s+/g, " ");
    const telefono = telDigitos(x.telefono);
    const campos: Record<string, string> = {};
    if (!x.sucursal) campos.sucursal = "Elige la tienda.";
    if (!tipos.length) campos.tipos = "Marca al menos un tipo de falla.";
    if (descripcion.length < 10) campos.descripcion = "Cuéntanos un poco más (mínimo 10 caracteres).";
    if (contacto.length < 3) campos.contacto = "Escribe quién recibe al técnico.";
    if (!/^\d{9}$/.test(telefono)) campos.telefono = "Debe tener 9 dígitos, por ejemplo 9 1234 5678.";
    if (Object.keys(campos).length) return { ok: false, error: "Revisa los datos marcados.", campos };
    const prioridad = PRIORIDADES.includes(x.prioridad as PrioridadTicket) ? (x.prioridad as PrioridadTicket) : "media";
    const adjuntos = Math.max(0, Math.min(5, Math.floor(Number(x.adjuntos) || 0)));
    // Los archivos se suben a R2 en la etapa de datos; el demo solo guarda cuántos eran.
    return getRepos().tickets.crearTicket(ctx, { sucursal: String(x.sucursal), tipos, prioridad, descripcion, contacto, telefono, adjuntos });
  }, (d) => [`reportaste una falla: ticket <b>${esc(d.id)}</b>`, `/portal/tickets?id=${q(d.id)}`]);
}

// ── Trabajos planificados ───────────────────────────────────────────────────
export async function confirmarTrabajo(id: string) {
  return accion("vis", (ctx) => getRepos().trabajos.confirmarTrabajo(ctx, String(id)), () => ["confirmaste la fecha de un trabajo", `/portal/trabajos-planificados?id=${q(String(id))}`]);
}

export async function pedirOtraFecha(id: string, x: { fecha: string; motivo: string }) {
  return accion("vis", async (ctx) => {
    const motivo = txt(x.motivo, 200);
    if (motivo.length < 3) return { ok: false, error: "Cuéntanos el motivo.", campos: { motivo: "Cuéntanos el motivo." } };
    const fecha = /^\d{4}-\d{2}-\d{2}$/.test(String(x.fecha ?? "")) ? String(x.fecha) : "";
    return getRepos().trabajos.pedirOtraFecha(ctx, String(id), { fecha, motivo });
  }, () => ["pediste otra fecha para un trabajo", `/portal/trabajos-planificados?id=${q(String(id))}`]);
}

// ── Cotizaciones y despachos ────────────────────────────────────────────────
const QUE = ["Etiquetas", "Antenas", "Desactivador", "Contador de personas", "Instalación o traslado", "Otro"];
const CUANDO = ["Lo antes posible", "Durante este mes", "El próximo mes", "Solo quiero saber el precio"];
const MOTIVOS_RECHAZO = ["Precio", "Ya no lo necesitamos", "Lo vamos a hacer más adelante", "Otro motivo"];
const HORARIOS = ["Cualquier horario de la tienda", "Solo en la mañana (antes de abrir)", "Solo en la tarde"];
const PROBLEMAS_DESPACHO = ["Faltan productos", "Llegó algo dañado", "Llegó un producto distinto", "Otro problema"];

export async function pedirCotizacion(x: { sucursal: string; que: string[]; detalle: string; cuando: string }) {
  return accion("cot", async (ctx) => {
    const que = (Array.isArray(x.que) ? x.que : []).filter((q) => QUE.includes(q));
    const detalle = txt(x.detalle, 600);
    const campos: Record<string, string> = {};
    if (!x.sucursal) campos.sucursal = "Elige la tienda.";
    if (!que.length) campos.que = "Marca al menos una opción.";
    if (detalle.length < 8) campos.detalle = "Cuéntanos un poco más (cantidades, modelo, dónde).";
    if (Object.keys(campos).length) return { ok: false, error: "Revisa los datos marcados.", campos };
    return getRepos().cotizaciones.pedirCotizacion(ctx, { sucursal: String(x.sucursal), que, detalle, cuando: CUANDO.includes(x.cuando) ? x.cuando : CUANDO[0] });
  }, (d) => ["pediste una cotización", `/portal/cotizaciones?folio=${q(d.id)}`]);
}

export async function aprobarCotizacion(folio: string, x: { oc: string; horario: string; acepto: boolean }) {
  return accion("cot", async (ctx) => {
    const oc = txt(x.oc, 20);
    if (oc && !/^[A-Za-z0-9-]{3,20}$/.test(oc)) return { ok: false, error: "Solo letras, números y guion.", campos: { oc: "Solo letras, números y guion." } };
    if (x.acepto !== true) return { ok: false, error: "Marca la casilla para aprobar.", campos: { acepto: "Marca la casilla para aprobar." } };
    return getRepos().cotizaciones.aprobarCotizacion(ctx, String(folio), { oc, horario: HORARIOS.includes(x.horario) ? x.horario : HORARIOS[0] });
  }, () => [`aprobaste la cotización <b>${esc(String(folio))}</b>`, `/portal/cotizaciones?folio=${q(String(folio))}`]);
}

export async function rechazarCotizacion(folio: string, x: { motivo: string; comentario: string }) {
  return accion("cot", async (ctx) => {
    if (!MOTIVOS_RECHAZO.includes(x.motivo)) return { ok: false, error: "Elige un motivo.", campos: { motivo: "Elige un motivo." } };
    return getRepos().cotizaciones.rechazarCotizacion(ctx, String(folio), { motivo: x.motivo, comentario: txt(x.comentario, 400) });
  }, () => [`rechazaste la cotización <b>${esc(String(folio))}</b>`, `/portal/cotizaciones?folio=${q(String(folio))}`]);
}

export async function preguntarCotizacion(folio: string, texto: string) {
  return accion("cot", async (ctx) => {
    const t = txt(texto, 600);
    if (t.length < 8) return { ok: false, error: "Escribe tu pregunta.", campos: { pregunta: "Escribe tu pregunta." } };
    return getRepos().cotizaciones.preguntarCotizacion(ctx, String(folio), t);
  }, () => [`preguntaste por la cotización <b>${esc(String(folio))}</b>`, `/portal/cotizaciones?folio=${q(String(folio))}`]);
}

export async function confirmarDespacho(guia: string) {
  return accion("cot", (ctx) => getRepos().despachos.confirmarRecepcion(ctx, String(guia)), () => [`confirmaste la recepción del despacho <b>${esc(String(guia))}</b>`, "/portal/cotizaciones"]);
}

export async function reportarProblemaDespacho(guia: string, x: { tipo: string; detalle: string }) {
  return accion("cot", async (ctx) => {
    const detalle = txt(x.detalle, 500);
    const campos: Record<string, string> = {};
    if (!PROBLEMAS_DESPACHO.includes(x.tipo)) campos.tipo = "Elige qué pasó.";
    if (detalle.length < 8) campos.detalle = "Cuéntanos el detalle.";
    if (Object.keys(campos).length) return { ok: false, error: "Revisa los datos marcados.", campos };
    return getRepos().despachos.reportarProblemaDespacho(ctx, String(guia), { tipo: x.tipo, detalle });
  }, () => [`reportaste un problema con el despacho <b>${esc(String(guia))}</b>`, "/portal/cotizaciones"]);
}

// ── Credenciales de locales (cuentas de su empresa) ─────────────────────────
// Ver la sección exige «cred»; crear y editar cuentas, «usr» (prototipo PERMS_P).
export async function crearCuenta(x: DatosCuenta) {
  return accion("usr", (ctx) =>
    getRepos().cuentas.crearCuenta(ctx, {
      rol: txt(x.rol, 40),
      tienda: x.tienda ? txt(x.tienda, 40) : undefined,
      regiones: Array.isArray(x.regiones) ? x.regiones.map((r) => txt(r, 80)) : undefined,
      usuario: txt(x.usuario, 40),
      nombre: txt(x.nombre, 80),
      correo: txt(x.correo, 120),
      telefono: txt(x.telefono, 20),
      entrega: x.entrega === "tmp" ? "tmp" : "inv",
    }),
    () => [`creaste la cuenta de <b>${esc(txt(x.nombre, 80) || txt(x.usuario, 40))}</b>`, "/portal/credenciales"]
  );
}

export async function actualizarCuenta(id: string, cambios: CambiosCuenta) {
  return accion("usr", (ctx) => {
    if ("rol" in cambios) return getRepos().cuentas.actualizarCuenta(ctx, String(id), { rol: txt(cambios.rol, 40) });
    if ("alcance" in cambios) {
      const t = cambios.alcance?.t;
      if (t !== "todo" && t !== "regiones" && t !== "sucursales") return Promise.resolve({ ok: false as const, error: "Elige qué tiendas ve." });
      return getRepos().cuentas.actualizarCuenta(ctx, String(id), { alcance: { t, v: (cambios.alcance.v ?? []).map((v) => txt(v, 80)) } });
    }
    const dt = cambios.datos ?? { correo: "", telefono: "" };
    return getRepos().cuentas.actualizarCuenta(ctx, String(id), { datos: { nombre: txt(dt.nombre, 80), usuario: txt(dt.usuario, 40), correo: txt(dt.correo, 120), telefono: txt(dt.telefono, 20) } });
  }, () => ["editaste una cuenta de tu empresa", "/portal/credenciales"]);
}

export async function enviarEnlaceClave(id: string) {
  return accion("usr", (ctx) => getRepos().cuentas.enviarEnlaceClave(ctx, String(id)), () => ["enviaste un enlace de contraseña a una cuenta de tu empresa", "/portal/credenciales"]);
}

/** La contraseña temporal vuelve UNA vez en la respuesta; no se guarda su texto. */
export async function generarClaveTemporal(id: string) {
  return accion("usr", (ctx) => getRepos().cuentas.generarClaveTemporal(ctx, String(id)), () => ["generaste una contraseña temporal para una cuenta de tu empresa", "/portal/credenciales"]);
}

export async function suspenderCuenta(id: string) {
  return accion("usr", (ctx) => getRepos().cuentas.suspenderCuenta(ctx, String(id)), () => ["suspendiste una cuenta de tu empresa", "/portal/credenciales"]);
}

export async function reactivarCuenta(id: string) {
  return accion("usr", (ctx) => getRepos().cuentas.reactivarCuenta(ctx, String(id)), () => ["reactivaste una cuenta de tu empresa", "/portal/credenciales"]);
}

export async function eliminarCuenta(id: string) {
  return accion("usr", (ctx) => getRepos().cuentas.eliminarCuenta(ctx, String(id)), () => ["eliminaste una cuenta de tu empresa", "/portal/credenciales"]);
}

// ── Mi perfil ───────────────────────────────────────────────────────────────
export async function guardarPerfil(x: { nombre: string; correo: string; telefono: string }) {
  return accion(null, (ctx) => getRepos().perfil.actualizarPerfil(ctx, { nombre: txt(x.nombre, 80), correo: txt(x.correo, 120), telefono: txt(x.telefono, 20) }), () => ["actualizaste tus datos", "/portal/perfil"]);
}

/** Foto ya recortada a 256×256 en el navegador, como data URL. */
export async function subirFoto(dataUrl: string) {
  return accion(null, async (ctx) => {
    const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl ?? ""));
    if (!m) return { ok: false, error: "No pudimos leer la imagen." };
    const bytes = Buffer.from(m[2], "base64");
    return getRepos().perfil.subirFoto(ctx, { mime: m[1], bytes: new Uint8Array(bytes) });
  }, () => ["cambiaste tu foto", "/portal/perfil"]);
}

export async function quitarFoto() {
  return accion(null, (ctx) => getRepos().perfil.quitarFoto(ctx), () => ["quitaste tu foto", "/portal/perfil"]);
}

export async function guardarAviso(clave: string, activo: boolean) {
  return accion(null, (ctx) => getRepos().perfil.guardarAvisosCorreo(ctx, { [String(clave)]: activo === true }), () => ["cambiaste tus avisos por correo", "/portal/perfil"]);
}

export async function cambiarContrasena(actual: string, nueva: string) {
  return accion(null, (ctx) => getRepos().perfil.cambiarContrasena(ctx, String(actual ?? ""), String(nueva ?? "")), () => ["cambiaste tu contraseña", "/portal/perfil"]);
}

export async function cerrarSesionDispositivo(id: string) {
  return accion(null, (ctx) => getRepos().sesiones.cerrarSesion(ctx, String(id)), () => ["cerraste una sesión abierta", "/portal/perfil"]);
}

export async function cerrarOtrasSesiones() {
  return accion(null, (ctx) => getRepos().sesiones.cerrarOtrasSesiones(ctx), () => ["cerraste las demás sesiones", "/portal/perfil"]);
}
