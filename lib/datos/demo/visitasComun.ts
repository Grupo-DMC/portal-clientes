import "server-only";
import type { Contexto } from "../contratos/comun";
import type { EstadoVisita, Evidencia, Visita, VisitaDetalle } from "../contratos/modulos";
import { aFecha } from "../reglas/fechas";
import { rutParaMostrar } from "../reglas/rut";
import { credencialesOcultas } from "../reglas/texto";
import { almacen, type Crudo } from "./almacen";

// Conversión de las visitas crudas del prototipo a los contratos. La usan el
// portal (repos.ts) y la administración (adminVisitas.ts). Las crudas del admin
// (VIS_ADM) traen la sucursal en `suc`: pásalas como { ...v, sa: v.suc }.

const d = () => almacen().d;

export function visitaDto(ctx: Contexto, v: Crudo): Visita {
  const f = v.firma;
  return {
    folio: v.folio,
    sucursalId: v.sa,
    clienteId: v.cli,
    fecha: aFecha(v.fecha),
    inicio: v.ini ?? 0,
    termino: v.fin ?? 0,
    motivo: v.motivo,
    tecnico: { id: v.tec?.id ?? "", nombre: v.tec?.n ?? "" },
    ayudante: v.ay ? { id: v.ay.id, nombre: v.ay.n } : null,
    trabajos: v.trabajos ?? [],
    problemas: (v.prob ?? []).map((p: Crudo) => ({ tipo: p.tipo ?? String(p), estado: p.estado ?? "abierto", ...(p.nota ? { nota: credencialesOcultas(p.nota) } : {}) })),
    // En el demo toda firma tiene su imagen: la de muestra (muestras.ts).
    firma: f ? { nombre: f.nombre, cargo: f.cargo, rut: rutParaMostrar({ completo: f.rutFull ?? null, enmascarado: f.rut }, ctx.rutCompleto), imagen: true } : null,
    fotos: v.fotos ?? 0,
    videos: v.videos ?? 0,
    notas: credencialesOcultas(v.notas ?? ""),
    estado: v.estado as EstadoVisita,
  };
}

/** Generador del prototipo (rng): el detalle de una visita sale siempre igual para el mismo folio. */
const rng = (semilla: number) => () => (semilla = (semilla * 16807) % 2147483647) / 2147483647;

/** Quién pidió la visita cuando no viene del plan: el administrador de la cuenta del cliente (prototipo: CLIENTE.usuario). */
function pedidoPor(cli: string): string {
  const x = d();
  if (cli === x.PUMA_ID) return x.CLIENTE.usuario.nombre;
  return x.CUENTAS_P.find((u: Crudo) => u.cli === cli && u.rol === "r-adm" && u.estado === "activa")?.nombre ?? "el cliente";
}

/** Detalle de la visita (prototipo: renderVD). Mismo orden de sorteos que el prototipo: solicitud, observación y duración de los videos. */
export function detalleDto(ctx: Contexto, v: Crudo): VisitaDetalle {
  const x = d();
  const base = visitaDto(ctx, v);
  const r = rng(Number(String(v.folio).slice(-5)));
  const opciones: string[] = x.SOL_M[v.motivo] ?? [`${v.motivo}.`];
  const solicitado = opciones[Math.floor(r() * opciones.length)];
  const obs = base.problemas.length
    ? `Se detecta ${base.problemas.map((p) => p.tipo.toLowerCase()).join(" y ")}; queda resuelto en la visita.`
    : x.OBS_V[Math.floor(r() * x.OBS_V.length)];
  const dur = 15 + Math.floor(r() * 50);
  const dos = (n: number) => String(n).padStart(2, "0");
  const evidencia: Evidencia[] = [
    ...Array.from({ length: base.fotos }, (_, k) => ({ id: `${v.folio}-f${k + 1}`, tipo: "foto" as const, nombre: `Foto ${dos(k + 1)}.jpg`, duracion: null })),
    ...Array.from({ length: base.videos }, (_, k) => ({ id: `${v.folio}-v${k + 1}`, tipo: "video" as const, nombre: `Video ${dos(k + 1)}.mp4`, duracion: dur + k * 7 })),
  ];
  return {
    ...base,
    solicitado,
    origen: v.motivo === "Visita de calibración" ? "Plan de calibración" : "Pedido por " + pedidoPor(v.cli),
    observaciones: credencialesOcultas(obs),
    evidencia,
  };
}
