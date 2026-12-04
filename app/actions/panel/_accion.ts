// Envoltorio común de las Server Actions del panel. NO es un archivo «use server»:
// lo que exporta solo lo usan las acciones, nunca el navegador.
import "server-only";
import { refresh } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { getRepos } from "@/lib/datos";
import type { Contexto, Resultado } from "@/lib/datos/contratos/comun";
import { SinPermiso, SoloLectura } from "@/lib/datos/errores";
import { log } from "@/lib/log";
import { exigirContexto } from "@/lib/server/contexto";

/** Mensaje para cualquier error inesperado: sin detalles internos (quedan en el log). */
const ERROR_GENERICO = "No pudimos completar la acción. Inténtalo de nuevo en un momento.";

/**
 * Envoltorio de toda acción del panel: exige admin, corre la acción y, si sale bien,
 * vuelve a pintar (página y contadores del menú). NUNCA lanza: un error inesperado
 * vuelve como Resultado de fallo con un mensaje genérico (el detalle queda en el
 * log), para que la pantalla avise.
 */
export async function accion<T>(fn: (ctx: Contexto) => Promise<Resultado<T>>): Promise<Resultado<T>> {
  let ctx: Contexto | null = null;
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

/** Texto recibido del navegador: recortado y con largo máximo. */
export const txt = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
export const repos = () => getRepos();
