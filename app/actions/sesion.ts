"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getRepos } from "@/lib/datos";
import { inicioCliente } from "@/lib/datos/reglas/permisos";
import { correoValido, evaluarClave } from "@/lib/datos/reglas/texto";
import { inicioEquipo } from "@/lib/mantenimiento";
import { describirDispositivo } from "@/lib/server/dispositivo";
import { clearSession, getSession, setSession } from "@/lib/server/session";

// Ingreso, salida y recuperación de contraseña (modo demo: plan §0.2).
// En demo no se valida la contraseña contra la BD: basta que no esté vacía.
// Los mensajes de error no dicen si la cuenta existe.

export interface EstadoLogin {
  error?: string;
  campos?: { identificador?: string; clave?: string };
}

const GENERICO = "Correo, usuario o contraseña incorrectos.";

async function abrirSesion(cuentaId: string, recordar: boolean): Promise<string> {
  const repos = getRepos();
  const info = await repos.cuentas.cuentaDeSesion(cuentaId);
  if (!info) throw new Error("Cuenta demo inexistente");
  const ua = (await headers()).get("user-agent");
  const sesionId = await repos.sesiones.crearSesion(cuentaId, describirDispositivo(ua));
  await setSession({ k: info.cuenta.tipo === "admin" ? "panel" : "portal", id: info.cuenta.correo, d: cuentaId, s: sesionId }, recordar);
  await repos.auditoria.registrar({ cuentaId, accion: "LOGIN", entidad: "cuenta", entidadId: cuentaId, detalle: "Ingreso al portal (demo)" });
  if (info.cuenta.tipo === "admin") return inicioEquipo();
  return inicioCliente(info.permisos as never);
}

function mensajeEstado(estado: string): string | null {
  if (estado === "suspendida") return "Esta cuenta está suspendida. Pide al administrador de tu empresa que la reactive.";
  if (estado === "invitada") return "Esta cuenta todavía no acepta su invitación. Revisa el correo que te enviamos.";
  return null;
}

export async function entrar(_prev: EstadoLogin, fd: FormData): Promise<EstadoLogin> {
  const identificador = String(fd.get("identificador") ?? "").trim();
  const clave = String(fd.get("clave") ?? "");
  const campos: EstadoLogin["campos"] = {};
  if (!identificador) campos.identificador = "Escribe tu correo o tu usuario.";
  if (!clave) campos.clave = "Escribe tu contraseña.";
  if (campos.identificador || campos.clave) return { campos };

  const repos = getRepos();
  const cuenta = await repos.cuentas.buscarParaLogin(identificador);
  if (!cuenta) return { error: GENERICO };
  const info = await repos.cuentas.cuentaDeSesion(cuenta.id);
  const aviso = info ? mensajeEstado(info.estado) : GENERICO;
  if (aviso) return { error: aviso };
  redirect(await abrirSesion(cuenta.id, fd.get("recordar") === "on"));
}

/** «Entrar como» del login demo. */
export async function entrarComo(fd: FormData): Promise<void> {
  const id = String(fd.get("cuenta") ?? "");
  const demo = await getRepos().cuentas.listarCuentasDemo();
  if (!demo.some((c) => c.id === id)) redirect("/login");
  redirect(await abrirSesion(id, false));
}

export async function salir(): Promise<void> {
  const ses = await getSession();
  if (ses?.s) {
    const repos = getRepos();
    await repos.sesiones.revocar(ses.s);
    if (ses.d) await repos.auditoria.registrar({ cuentaId: ses.d, accion: "LOGOUT", entidad: "cuenta", entidadId: ses.d, detalle: "Cerró sesión" });
  }
  await clearSession();
  redirect("/login");
}

// ── ¿Olvidaste tu contraseña? ───────────────────────────────────────────────
export interface EstadoRecuperar {
  enviado?: boolean;
  correo?: string;
  error?: string;
  /** Solo en demo: el enlace que se habría enviado por correo (no se envía nada). */
  enlaceDemo?: string | null;
}

export async function pedirRestablecer(_prev: EstadoRecuperar, fd: FormData): Promise<EstadoRecuperar> {
  const correo = String(fd.get("correo") ?? "").trim();
  if (!correoValido(correo)) return { error: "Revisa el formato del correo." };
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
