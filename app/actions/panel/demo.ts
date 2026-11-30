"use server";
import { revalidatePath } from "next/cache";
import { getRepos } from "@/lib/datos";
import type { Resultado } from "@/lib/datos/contratos/comun";
import { exigirContexto } from "@/lib/server/contexto";

/** «Reiniciar datos demo» (solo admin): vuelve a los datos del prototipo. */
export async function reiniciarDatosDemo(): Promise<Resultado> {
  try {
    const ctx = await exigirContexto({ tipo: "admin", escritura: true });
    const repos = getRepos();
    if (!repos.demo) return { ok: false, error: "Solo existe en el modo demo." };
    await repos.demo.reiniciar();
    await repos.auditoria.registrar({ cuentaId: ctx.cuentaId, accion: "DEMO_REINICIAR", entidad: "demo", entidadId: "-", detalle: "Reinició los datos demo" });
    revalidatePath("/", "layout");
    return { ok: true, datos: null };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "No se pudo reiniciar." };
  }
}
