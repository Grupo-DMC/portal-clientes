// Qué puede hacer cada cuenta. Lo aplica el servidor (contexto + Server Actions
// + layouts); el menú solo lo refleja.
import type { Contexto, Permiso } from "../contratos/comun";

/** Rutas del portal cliente y el permiso que exigen (prototipo: NAV + PERMS_P). */
export const RUTAS_CLIENTE: Record<string, Permiso | null> = {
  "/portal": "dash",
  "/portal/sucursales": "suc",
  "/portal/visitas": "vis",
  "/portal/tickets": "tk",
  // Los trabajos planificados son visitas agendadas: los ve quien ve visitas (supuesto, ver diferencias de la fase 1).
  "/portal/trabajos-planificados": "vis",
  "/portal/cotizaciones": "cot",
  "/portal/credenciales": "cred",
  "/portal/perfil": null,
};

export const tienePermiso = (ctx: Pick<Contexto, "tipo" | "permisos">, p: Permiso) => ctx.tipo === "admin" || ctx.permisos.includes(p);

/** Permiso que exige una ruta del portal (la más específica que calce). null = cualquiera con sesión. */
export function permisoDeRuta(ruta: string): Permiso | null {
  const claves = Object.keys(RUTAS_CLIENTE).sort((a, b) => b.length - a.length);
  const k = claves.find((c) => ruta === c || (c !== "/portal" && ruta.startsWith(c + "/")));
  return k ? RUTAS_CLIENTE[k] : null;
}

/** Primera ruta del portal que la cuenta puede ver (una cuenta de local no tiene dashboard). */
export function inicioCliente(permisos: readonly Permiso[]): string {
  for (const [ruta, p] of Object.entries(RUTAS_CLIENTE)) if (!p || permisos.includes(p)) return ruta;
  return "/portal/perfil";
}
