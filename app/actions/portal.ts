"use server";
import { refresh } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { clp } from "@/components/portal/comun";
import { sucursalesMini } from "@/components/portal/servidor";
import { getRepos } from "@/lib/datos";
import type { Permiso, Resultado } from "@/lib/datos/contratos/comun";
import type { Cotizacion, CuentaPortal, PrioridadTicket } from "@/lib/datos/contratos/modulos";
import { SinPermiso, SoloLectura } from "@/lib/datos/errores";
import type { CambiosCuenta, DatosCuenta } from "@/lib/datos/repos";
import { deTexto, dmy } from "@/lib/datos/reglas/fechas";
import { plural, telDigitos } from "@/lib/datos/reglas/texto";
import { log } from "@/lib/log";
import { exigirContexto } from "@/lib/server/contexto";

// Server Actions de la vista cliente (fases 5 a 9): tickets, trabajos,
// cotizaciones y despachos, credenciales de locales y Mi perfil. Cada una
// exige la sesión, el permiso y que no sea la vista cliente del admin (solo
// lectura); la capa de datos vuelve a filtrar por cliente y alcance. Al
// terminar, refresh() vuelve a pintar la página y los contadores del menú.

type Ctx = Awaited<ReturnType<typeof exigirContexto>>;
/** Línea de «Mis cambios» de una acción que salió bien: [texto con <b> y nombres escapados, enlace]; null = no se registra (p. ej. nada cambió). */
type LineaCambio = [string, string | null] | null;
type Cambio<T> = (r: T, ctx: Ctx) => LineaCambio | Promise<LineaCambio>;

const ERROR_INESPERADO = "No pudimos completar la acción. Inténtalo de nuevo en un momento.";

/** `enVistaCliente`: la única excepción a la solo lectura de la vista cliente; la acción debe dejar su propio rastro. */
async function accion<T>(permiso: Permiso | null, fn: (ctx: Ctx) => Promise<Resultado<T>>, cambio?: Cambio<T>, { enVistaCliente = false } = {}): Promise<Resultado<T>> {
  let ctx: Ctx | null = null;
  try {
    ctx = await exigirContexto({ tipo: "cliente", escritura: !enVistaCliente, ...(permiso ? { permiso } : {}) });
    const r = await fn(ctx);
    if (r.ok) {
      // «Mis cambios» no debe tumbar la acción que ya se hizo.
      try {
        const c = await cambio?.(r.datos, ctx);
        if (c) await getRepos().notificaciones.registrarCambio(ctx, c[0], c[1]);
      } catch (err) {
        log.warn("accion.portal.misCambios", { usuarioId: ctx.cuentaId, err });
      }
      refresh();
    }
    return r;
  } catch (e) {
    // redirect()/notFound() de Next siguen su camino.
    unstable_rethrow(e);
    if (e instanceof SinPermiso || e instanceof SoloLectura) return { ok: false, error: e.message };
    // Cualquier otra falla (BD caída, dato raro) vuelve como Resultado: la pantalla muestra un aviso, no revienta.
    log.error("accion.portal", { usuarioId: ctx?.cuentaId ?? null, err: e });
    return { ok: false, error: ERROR_INESPERADO };
  }
}

const txt = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
const esc = (t: string) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const q = encodeURIComponent;
const PRIORIDADES: PrioridadTicket[] = ["baja", "media", "alta", "critica"];

// ── Datos para los textos de «Mis cambios» (prototipo: ntMine) ─────────────
/** Nombre del local de una sucursal del alcance, o "". */
async function nombreTienda(ctx: Ctx, id: string): Promise<string> {
  return (await sucursalesMini(ctx)).find((s) => s.id === id)?.nombre ?? "";
}
/** Una cuenta de su empresa (antes de cambiarla), o undefined. */
async function cuentaDe(ctx: Ctx, id: string): Promise<CuentaPortal | undefined> {
  try {
    return (await getRepos().cuentas.listarCuentas(ctx)).find((u) => u.id === id);
  } catch (err) {
    log.warn("accion.portal.cuenta", { usuarioId: ctx.cuentaId, err });
    return undefined;
  }
}
const nombreCuenta = (u: { usuario?: string | null; nombre?: string } | undefined) => (u ? u.usuario || u.nombre || "" : "");
/** «<b>x</b>» o «una cuenta de tu empresa» si no se conoce el nombre. */
const cuentaHtml = (n: string, art = "la cuenta") => (n ? `${art} <b>${esc(n)}</b>` : "una cuenta de tu empresa");
const totalCot = (c: Cotizacion) => {
  const neto = c.items.reduce((s, i) => s + Math.round(i.cantidad * i.precio * (1 - i.descuento / 100)), 0);
  return neto + Math.round(neto * 0.19);
};
async function cotizacionDe(ctx: Ctx, folio: string): Promise<Cotizacion | undefined> {
  try {
    return (await getRepos().cotizaciones.listarCotizaciones(ctx)).find((c) => c.folio === folio);
  } catch (err) {
    log.warn("accion.portal.cotizacion", { usuarioId: ctx.cuentaId, err });
    return undefined;
  }
}
async function trabajoDe(ctx: Ctx, id: string) {
  try {
    return (await getRepos().trabajos.listarTrabajos(ctx)).find((t) => t.id === id);
  } catch (err) {
    log.warn("accion.portal.trabajo", { usuarioId: ctx.cuentaId, err });
    return undefined;
  }
}
const fechaDmy = (s: string | null | undefined) => (s && /^\d{4}-\d{2}-\d{2}/.test(s) ? dmy(deTexto(s)) : "");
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
  }, async (d, ctx) => {
    const tienda = await nombreTienda(ctx, String(x.sucursal)).catch(() => "");
    return [`reportaste <b>${esc(d.id)}</b>${tienda ? ` en ${esc(tienda)}` : ""}`, `/portal/tickets?id=${q(d.id)}`];
  });
}

// ── Trabajos planificados ───────────────────────────────────────────────────
export async function confirmarTrabajo(id: string) {
  let t: Awaited<ReturnType<typeof trabajoDe>>;
  return accion("vis", async (ctx) => {
    t = await trabajoDe(ctx, String(id));
    return getRepos().trabajos.confirmarTrabajo(ctx, String(id));
  }, () => {
    const f = fechaDmy(t?.inicio);
    return [t?.titulo ? `confirmaste <b>${esc(t.titulo)}</b>${f ? ` para el ${f}` : ""}` : "confirmaste la fecha de un trabajo", `/portal/trabajos-planificados?id=${q(String(id))}`];
  });
}

export async function pedirOtraFecha(id: string, x: { fecha: string; motivo: string }) {
  let t: Awaited<ReturnType<typeof trabajoDe>>;
  return accion("vis", async (ctx) => {
    const motivo = txt(x.motivo, 200);
    if (motivo.length < 3) return { ok: false, error: "Cuéntanos el motivo.", campos: { motivo: "Cuéntanos el motivo." } };
    // La fecha es obligatoria: la base la exige (ck_portal_trabajo_repr, migración 008).
    const fecha = /^\d{4}-\d{2}-\d{2}$/.test(String(x.fecha ?? "")) ? String(x.fecha) : "";
    if (!fecha) return { ok: false, error: "Elige la fecha que prefieres.", campos: { fecha: "Elige la fecha que prefieres." } };
    t = await trabajoDe(ctx, String(id));
    const r = await getRepos().trabajos.pedirOtraFecha(ctx, String(id), { fecha, motivo });
    if (r.ok && ctx.vistaCliente) {
      await getRepos().auditoria.registrar({ cuentaId: ctx.cuentaId, accion: "VISTA_CLIENTE_PIDE_FECHA", entidad: "trabajo", entidadId: String(id), detalle: `Pidió otra fecha (${fecha}) en nombre del cliente ${ctx.clienteId}: ${motivo}` })
        .catch((err) => log.warn("accion.portal.auditoria", { usuarioId: ctx.cuentaId, err }));
    }
    return r;
  }, () => [t?.titulo ? `pediste otra fecha para <b>${esc(t.titulo)}</b>` : "pediste otra fecha para un trabajo", `/portal/trabajos-planificados?id=${q(String(id))}`], { enVistaCliente: true });
}

// ── Cotizaciones y despachos ────────────────────────────────────────────────
const QUE = ["Etiquetas", "Antenas", "Desactivador", "Contador de personas", "Instalación o traslado", "Otro"];
const CUANDO = ["Lo antes posible", "Durante este mes", "El próximo mes", "Solo quiero saber el precio"];
const MOTIVOS_RECHAZO = ["Precio", "Ya no lo necesitamos", "Lo vamos a hacer más adelante", "Otro motivo"];
const HORARIOS = ["Cualquier horario de la tienda", "Solo en la mañana (antes de abrir)", "Solo en la tarde"];
const PROBLEMAS_DESPACHO = ["Faltan productos", "Llegó algo dañado", "Llegó un producto distinto", "Otro problema"];

export async function pedirCotizacion(x: { sucursal: string; que: string[]; detalle: string; cuando: string }) {
  let titulo = "";
  return accion("cot", async (ctx) => {
    const que = (Array.isArray(x.que) ? x.que : []).filter((q) => QUE.includes(q));
    const detalle = txt(x.detalle, 600);
    const campos: Record<string, string> = {};
    if (!x.sucursal) campos.sucursal = "Elige la tienda.";
    if (!que.length) campos.que = "Marca al menos una opción.";
    if (detalle.length < 8) campos.detalle = "Cuéntanos un poco más (cantidades, modelo, dónde).";
    if (Object.keys(campos).length) return { ok: false, error: "Revisa los datos marcados.", campos };
    titulo = que.join(", ");
    return getRepos().cotizaciones.pedirCotizacion(ctx, { sucursal: String(x.sucursal), que, detalle, cuando: CUANDO.includes(x.cuando) ? x.cuando : CUANDO[0] });
  }, async (d, ctx) => {
    const tienda = await nombreTienda(ctx, String(x.sucursal)).catch(() => "");
    return [`pediste una cotización: <b>${esc(titulo)}</b>${tienda ? ` para ${esc(tienda)}` : ""}`, `/portal/cotizaciones?folio=${q(d.id)}`];
  });
}

export async function aprobarCotizacion(folio: string, x: { oc: string; horario: string; acepto: boolean }) {
  let c: Cotizacion | undefined;
  return accion("cot", async (ctx) => {
    const oc = txt(x.oc, 20);
    if (oc && !/^[A-Za-z0-9-]{3,20}$/.test(oc)) return { ok: false, error: "Solo letras, números y guion.", campos: { oc: "Solo letras, números y guion." } };
    if (x.acepto !== true) return { ok: false, error: "Marca la casilla para aprobar.", campos: { acepto: "Marca la casilla para aprobar." } };
    c = await cotizacionDe(ctx, String(folio));
    return getRepos().cotizaciones.aprobarCotizacion(ctx, String(folio), { oc, horario: HORARIOS.includes(x.horario) ? x.horario : HORARIOS[0] });
  }, () => [`aprobaste <b>${esc(String(folio))}</b>${c?.titulo ? ` · ${esc(c.titulo)}` : ""}${c?.items.length ? ` (${clp(totalCot(c))})` : ""}`, `/portal/cotizaciones?folio=${q(String(folio))}`]);
}

export async function rechazarCotizacion(folio: string, x: { motivo: string; comentario: string }) {
  return accion("cot", async (ctx) => {
    if (!MOTIVOS_RECHAZO.includes(x.motivo)) return { ok: false, error: "Elige un motivo.", campos: { motivo: "Elige un motivo." } };
    return getRepos().cotizaciones.rechazarCotizacion(ctx, String(folio), { motivo: x.motivo, comentario: txt(x.comentario, 400) });
  }, () => [`rechazaste <b>${esc(String(folio))}</b> · ${esc(x.motivo)}`, `/portal/cotizaciones?folio=${q(String(folio))}`]);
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
// Ver la sección exige «cred»; crear y editar cuentas, «usr»; cambiar el tipo
// (rol) de una cuenta, además «rol» (prototipo PERMS_P).
export async function crearCuenta(x: DatosCuenta) {
  const datos: DatosCuenta = {
    rol: txt(x.rol, 40),
    tienda: x.tienda ? txt(x.tienda, 40) : undefined,
    regiones: Array.isArray(x.regiones) ? x.regiones.map((r) => txt(r, 80)) : undefined,
    usuario: txt(x.usuario, 40),
    nombre: txt(x.nombre, 80),
    correo: txt(x.correo, 120),
    telefono: txt(x.telefono, 20),
    entrega: x.entrega === "tmp" ? "tmp" : "inv",
  };
  return accion("usr", (ctx) => getRepos().cuentas.crearCuenta(ctx, datos), async (d, ctx) => {
    const [u, roles] = await Promise.all([cuentaDe(ctx, d.id), getRepos().cuentas.listarRoles(ctx).catch(() => [])]);
    const n = nombreCuenta(u) || (datos.rol === "r-local" ? datos.usuario?.toLowerCase() : datos.nombre) || "";
    const rol = roles.find((r) => r.id === datos.rol)?.nombre;
    return [`creaste ${cuentaHtml(n)}${rol ? ` (${esc(rol)})` : ""}`, "/portal/credenciales"];
  });
}

/** ¿El cambio deja la cuenta igual? (entonces no se guarda ni se anota en el Historial ni en «Mis cambios»). */
function sinCambios(u: CuentaPortal, c: CambiosCuenta): boolean {
  if ("rol" in c) return c.rol === u.rolId;
  if ("alcance" in c) {
    const a = [...(c.alcance.v ?? [])].map(String).sort().join("|");
    return c.alcance.t === u.alcance.t && a === [...(u.alcance.v ?? [])].map(String).sort().join("|");
  }
  const d = c.datos;
  const local = u.rolId === "r-local";
  const mismoNombre = local ? (d.usuario ?? "").trim().toLowerCase() === (u.usuario ?? "") : (d.nombre ?? "").trim().replace(/\s+/g, " ") === u.nombre;
  return mismoNombre && d.correo.trim().toLowerCase() === u.correo.toLowerCase() && telDigitos(d.telefono ?? "") === telDigitos(u.telefono ?? "");
}

export async function actualizarCuenta(id: string, cambios: CambiosCuenta) {
  let antes: CuentaPortal | undefined;
  let limpio: CambiosCuenta;
  let igual = false;
  return accion("usr", async (ctx) => {
    if ("rol" in cambios) {
      // Cambiar el tipo de cuenta exige también «rol» (Credenciales oculta «Cambiar tipo» sin él).
      if (!ctx.permisos.includes("rol")) throw new SinPermiso("No tienes permiso para cambiar el tipo de cuenta.");
      limpio = { rol: txt(cambios.rol, 40) };
    } else if ("alcance" in cambios) {
      const t = cambios.alcance?.t;
      if (t !== "todo" && t !== "regiones" && t !== "sucursales") return { ok: false as const, error: "Elige qué tiendas ve." };
      limpio = { alcance: { t, v: (Array.isArray(cambios.alcance.v) ? cambios.alcance.v : []).map((v) => txt(v, 80)) } };
    } else {
      const dt = cambios.datos ?? { correo: "", telefono: "" };
      limpio = { datos: { nombre: txt(dt.nombre, 80), usuario: txt(dt.usuario, 40), correo: txt(dt.correo, 120), telefono: txt(dt.telefono, 20) } };
    }
    antes = await cuentaDe(ctx, String(id));
    // Nada cambió: no se guarda, ni Historial ni «Mis cambios» (prototipo: compara antes de guardar).
    if (antes && sinCambios(antes, limpio)) {
      igual = true;
      return { ok: true as const, datos: {} };
    }
    return getRepos().cuentas.actualizarCuenta(ctx, String(id), limpio);
  }, () => {
    if (igual) return null;
    const msg = "rol" in limpio ? "tipo de cuenta actualizado" : "alcance" in limpio ? "tiendas actualizadas" : "datos guardados";
    const n = "datos" in limpio ? (antes?.rolId === "r-local" ? limpio.datos.usuario?.toLowerCase() : limpio.datos.nombre) || nombreCuenta(antes) : nombreCuenta(antes);
    return [n ? `${msg} de <b>${esc(n)}</b>` : `${msg} de una cuenta de tu empresa`, "/portal/credenciales"];
  });
}

/** Acción sobre una cuenta con su nombre leído antes (para «Mis cambios», aunque luego se elimine). */
function sobreCuenta<T>(id: string, fn: (ctx: Ctx, id: string) => Promise<Resultado<T>>, texto: (n: string, u: CuentaPortal | undefined) => string) {
  let u: CuentaPortal | undefined;
  return accion<T>("usr", async (ctx) => {
    u = await cuentaDe(ctx, String(id));
    return fn(ctx, String(id));
  }, () => [texto(nombreCuenta(u), u), "/portal/credenciales"]);
}

export async function enviarEnlaceClave(id: string) {
  return sobreCuenta(id, (ctx, i) => getRepos().cuentas.enviarEnlaceClave(ctx, i), (n, u) => (u?.estado === "invitada" ? `reenviaste la invitación a ${n ? `<b>${esc(n)}</b>` : "una cuenta de tu empresa"}` : `enviaste un enlace de contraseña a ${n ? `<b>${esc(n)}</b>` : "una cuenta de tu empresa"}`));
}

/** La contraseña temporal vuelve UNA vez en la respuesta; no se guarda su texto. */
export async function generarClaveTemporal(id: string) {
  return sobreCuenta(id, (ctx, i) => getRepos().cuentas.generarClaveTemporal(ctx, i), (n) => `generaste una contraseña temporal para ${n ? `<b>${esc(n)}</b>` : "una cuenta de tu empresa"}`);
}

export async function suspenderCuenta(id: string) {
  return sobreCuenta(id, (ctx, i) => getRepos().cuentas.suspenderCuenta(ctx, i), (n) => `suspendiste ${cuentaHtml(n)}`);
}

export async function reactivarCuenta(id: string) {
  return sobreCuenta(id, (ctx, i) => getRepos().cuentas.reactivarCuenta(ctx, i), (n) => `reactivaste ${cuentaHtml(n)}`);
}

export async function eliminarCuenta(id: string) {
  return sobreCuenta(id, (ctx, i) => getRepos().cuentas.eliminarCuenta(ctx, i), (n) => `eliminaste ${cuentaHtml(n)}`);
}

// ── Mi perfil ───────────────────────────────────────────────────────────────
const AVISOS_CORREO: Record<string, string> = { visitas: "Visitas realizadas", tickets: "Tickets", garantia: "Garantía por vencer" };

export async function guardarPerfil(x: { nombre: string; correo: string; telefono: string }) {
  const datos = { nombre: txt(x.nombre, 80), correo: txt(x.correo, 120), telefono: txt(x.telefono, 20) };
  let correoAntes = "";
  return accion(null, async (ctx) => {
    correoAntes = ctx.correo;
    return getRepos().perfil.actualizarPerfil(ctx, datos);
  }, () => {
    const nuevo = datos.correo.toLowerCase();
    return [correoAntes && nuevo !== correoAntes.toLowerCase() ? `cambiaste tu correo a <b>${esc(nuevo)}</b>` : "actualizaste tus datos personales", "/portal/perfil"];
  });
}

/** Foto ya recortada a 256×256 en el navegador, como data URL. */
export async function subirFoto(dataUrl: string) {
  return accion(null, async (ctx) => {
    const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl ?? ""));
    if (!m) return { ok: false, error: "No pudimos leer la imagen." };
    const bytes = Buffer.from(m[2], "base64");
    return getRepos().perfil.subirFoto(ctx, { mime: m[1], bytes: new Uint8Array(bytes) });
  }, () => ["actualizaste tu foto de perfil", "/portal/perfil"]);
}

export async function quitarFoto() {
  return accion(null, (ctx) => getRepos().perfil.quitarFoto(ctx), () => ["quitaste tu foto de perfil", "/portal/perfil"]);
}

export async function guardarAviso(clave: string, activo: boolean) {
  const k = String(clave);
  const on = activo === true;
  return accion(null, (ctx) => getRepos().perfil.guardarAvisosCorreo(ctx, { [k]: on }), () => [`${on ? "activaste" : "desactivaste"} los avisos por correo de <b>${esc(AVISOS_CORREO[k] ?? k)}</b>`, "/portal/perfil"]);
}

export async function cambiarContrasena(actual: string, nueva: string) {
  return accion(null, (ctx) => getRepos().perfil.cambiarContrasena(ctx, String(actual ?? ""), String(nueva ?? "")), () => ["cambiaste tu contraseña", "/portal/perfil"]);
}

export async function cerrarSesionDispositivo(id: string) {
  let disp = "";
  return accion(null, async (ctx) => {
    disp = (await getRepos().sesiones.listarSesiones(ctx).catch(() => [])).find((s) => s.id === String(id))?.dispositivo ?? "";
    return getRepos().sesiones.cerrarSesion(ctx, String(id));
  }, () => [disp ? `cerraste la sesión en <b>${esc(disp)}</b>` : "cerraste una sesión abierta", "/portal/perfil"]);
}

export async function cerrarOtrasSesiones() {
  return accion(null, (ctx) => getRepos().sesiones.cerrarOtrasSesiones(ctx), (d) => (d.cerradas > 0 ? [`cerraste ${d.cerradas} ${plural(d.cerradas, "sesión", "sesiones")} a la vez`, "/portal/perfil"] : null));
}
