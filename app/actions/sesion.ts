"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getRepos, usandoDemo } from "@/lib/datos";
import { inicioCliente } from "@/lib/datos/reglas/permisos";
import { correoValido, evaluarClave } from "@/lib/datos/reglas/texto";
import { inicioEquipo } from "@/lib/mantenimiento";
import { idCuentaCliente, idCuentaEquipo } from "@/lib/datos/sql/cuentas";
import { bloqueadoPorIntentos, marcarAcceso, registrarIntento, verificarCredenciales } from "@/lib/server/cuentas";
import { describirDispositivo } from "@/lib/server/dispositivo";
import { clearSession, getSession, setSession } from "@/lib/server/session";

// Ingreso, salida y recuperación de contraseña (modo demo: plan §0.2).
// En demo no se valida la contraseña contra la BD: basta que no esté vacía.
// Los mensajes de error no dicen si la cuenta existe.

export interface EstadoLogin {
  error?: string;
  campos?: { identificador?: string; clave?: string };
}

/** Respuesta del login: «done» con la ruta de inicio, o el error a mostrar. */
export type ResultadoLogin = { step: "done"; to: string } | ({ step: "error" } & EstadoLogin);

const GENERICO = "Correo, usuario o contraseña incorrectos.";

async function abrirSesion(cuentaId: string, recordar: boolean): Promise<string> {
  const repos = getRepos();
  const info = await repos.cuentas.cuentaDeSesion(cuentaId);
  if (!info) throw new Error("Cuenta inexistente");
  const ua = (await headers()).get("user-agent");
  const sesionId = await repos.sesiones.crearSesion(cuentaId, describirDispositivo(ua));
  // «Mantener sesión»: cookie persistente de 14 días. Sin marcar: cookie de navegador (se borra al cerrarlo; vence a las 8 h).
  await setSession({ k: info.cuenta.tipo === "admin" ? "panel" : "portal", id: info.cuenta.correo, d: cuentaId, s: sesionId }, recordar);
  await repos.auditoria.registrar({ cuentaId, accion: "LOGIN", entidad: "cuenta", entidadId: cuentaId, detalle: usandoDemo() ? "Ingreso al portal (demo)" : "Ingreso al portal" });
  if (info.cuenta.tipo === "admin") return inicioEquipo();
  return inicioCliente(info.permisos as never);
}

function mensajeEstado(estado: string): string | null {
  if (estado === "suspendida") return "Esta cuenta está suspendida. Pide al administrador de tu empresa que la reactive.";
  if (estado === "invitada") return "Esta cuenta todavía no acepta su invitación. Revisa el correo que te enviamos.";
  return null;
}

/**
 * Login con datos reales (DATA_SOURCE=sql): bcrypt contra DMC_Core, con el límite de intentos
 * por correo e IP (seguridad.intento_login). El mensaje de error no dice si la cuenta existe.
 */
async function ingresarReal(identificador: string, clave: string, recordar: boolean): Promise<ResultadoLogin> {
  const h = await headers();
  const ip = (h.get("x-forwarded-for")?.split(",")[0] ?? "").trim().slice(0, 64) || null;
  let email = identificador.toLowerCase();
  if (!email.includes("@")) {
    // Las cuentas de local entran con usuario: se resuelve a su correo.
    const c = await getRepos().cuentas.buscarParaLogin(email);
    if (c) email = c.correo.toLowerCase();
  }
  if (await bloqueadoPorIntentos(email, ip)) return { step: "error", error: "Demasiados intentos. Espera 15 minutos e inténtalo de nuevo." };
  const cuenta = await verificarCredenciales(email, clave);
  await registrarIntento(email, ip, cuenta !== null);
  if (!cuenta) return { step: "error", error: GENERICO };
  const cuentaId = cuenta.tipo === "equipo" ? idCuentaEquipo(cuenta.id) : idCuentaCliente(cuenta.id);
  const info = await getRepos().cuentas.cuentaDeSesion(cuentaId);
  const aviso = info ? mensajeEstado(info.estado) : GENERICO;
  if (aviso) return { step: "error", error: aviso };
  await marcarAcceso(cuenta.tipo, cuenta.id);
  return { step: "done", to: await abrirSesion(cuentaId, recordar) };
}

/** Login con correo o usuario (las cuentas de local entran con usuario). */
export async function ingresar(datos: { identificador: string; clave: string; recordar: boolean }): Promise<ResultadoLogin> {
  const identificador = String(datos.identificador ?? "").trim();
  const clave = String(datos.clave ?? "");
  const campos: EstadoLogin["campos"] = {};
  if (!identificador) campos.identificador = "Ingresa tu correo o usuario.";
  if (!clave) campos.clave = "Ingresa tu contraseña.";
  if (campos.identificador || campos.clave) return { step: "error", campos };

  if (!usandoDemo()) return ingresarReal(identificador, clave, datos.recordar === true);

  const repos = getRepos();
  const cuenta = await repos.cuentas.buscarParaLogin(identificador);
  if (!cuenta) return { step: "error", error: GENERICO };
  const info = await repos.cuentas.cuentaDeSesion(cuenta.id);
  const aviso = info ? mensajeEstado(info.estado) : GENERICO;
  if (aviso) return { step: "error", error: aviso };
  return { step: "done", to: await abrirSesion(cuenta.id, datos.recordar === true) };
}

/** «Entrar como» del login demo. Solo existe con DATA_SOURCE=demo. */
export async function entrarComo(datos: { cuenta: string; recordar: boolean }): Promise<ResultadoLogin> {
  if (!usandoDemo()) return { step: "error", error: GENERICO };
  const demo = await getRepos().cuentas.listarCuentasDemo();
  if (!demo.some((c) => c.id === datos.cuenta)) return { step: "error", error: GENERICO };
  return { step: "done", to: await abrirSesion(datos.cuenta, datos.recordar === true) };
}

export async function salir(): Promise<void> {
  const ses = await getSession();
  if (ses?.s) {
    const repos = getRepos();
    await repos.sesiones.revocar(ses.s);
    if (ses.d) await repos.auditoria.registrar({ cuentaId: ses.d, accion: "LOGOUT", entidad: "cuenta", entidadId: ses.d, detalle: "Cerró sesión" });
  }
  await clearSession();
  redirect("/login?salio=1");
}

// ── ¿Olvidaste tu contraseña? ───────────────────────────────────────────────
export interface EstadoRecuperar {
  enviado?: boolean;
  correo?: string;
  error?: string;
  /** Solo en demo: el enlace que se habría enviado por correo (no se envía nada). */
  enlaceDemo?: string | null;
}

export async function solicitarRestablecer(datos: { correo: string }): Promise<EstadoRecuperar> {
  const correo = String(datos.correo ?? "").trim().toLowerCase();
  if (!correoValido(correo)) return { error: "Revisa el formato del correo." };
  // Sin correo conectado no se puede entregar el enlace: se dice la verdad en vez de simular el envío.
  if (!usandoDemo()) return { error: "El restablecimiento por correo todavía no está disponible. Pide a tu administrador una contraseña temporal." };
  const { token } = await getRepos().cuentas.pedirRestablecer(correo);
  // Mismo mensaje exista o no la cuenta.
  return { enviado: true, correo, enlaceDemo: token ? `/login/restablecer?t=${encodeURIComponent(token)}` : null };
}

export interface EstadoRestablecer {
  listo?: boolean;
  error?: string;
  campos?: { nueva?: string; repetida?: string };
}

export async function restablecerClave(_prev: EstadoRestablecer, fd: FormData): Promise<EstadoRestablecer> {
  const token = String(fd.get("t") ?? "");
  const nueva = String(fd.get("nueva") ?? "");
  const repetida = String(fd.get("repetida") ?? "");
  const ev = evaluarClave(nueva, repetida);
  const campos: EstadoRestablecer["campos"] = {};
  if (!ev.cumple) campos.nueva = "La nueva contraseña no cumple todas las reglas.";
  if (!repetida || nueva !== repetida) campos.repetida = "Las contraseñas no coinciden.";
  if (campos.nueva || campos.repetida) return { campos };
  const r = await getRepos().cuentas.restablecerClave(token, nueva);
  if (!r.ok) return { error: r.error, campos: r.campos };
  return { listo: true };
}
