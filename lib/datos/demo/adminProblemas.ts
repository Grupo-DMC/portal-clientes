import "server-only";
import type { Contexto } from "../contratos/comun";
import type { EstadoProblema, Problema } from "../contratos/modulos";
import type { ProblemasRepo } from "../repos";
import { aFecha, aFechaHora } from "../reglas/fechas";
import { credencialesOcultas } from "../reglas/texto";
import { bien, d, esc, exigirAdmin, fallo, usuarioAdm } from "./adminComun";
import { almacen, type Crudo } from "./almacen";
import { ahora, persona } from "./cliente";
import { registrarCambioDemo } from "./notificaciones";

// «Tiendas con problemas» en el demo (PB_ALL, PB_COMP, PB_ESTL; SUC_ADM[].prob y
// .res son los mismos objetos: ver almacen.ts › normalizar).

const ESTADOS: Record<EstadoProblema, string> = { abierto: "Abierto", agendado: "Agendado", repuesto: "Espera repuesto", resuelto: "Resuelto" };

const todos = (): Crudo[] => d().PB_ALL as Crudo[];
const sucursal = (id: string): Crudo | undefined => (d().SUC_ADM as Crudo[]).find((s) => s.id === id);
const tipos = (): string[] => (d().ADM.tipos as [string, number][]).map((t) => t[0]);
/** Día + minutos desde medianoche. */
const aLas = (f: Date, minutos: number) => aFechaHora(new Date(f.getFullYear(), f.getMonth(), f.getDate(), 0, minutos));
const minutosAhora = () => ahora().getHours() * 60 + ahora().getMinutes();

function problemaDto(p: Crudo): Problema {
  const yo = usuarioAdm();
  return {
    id: p.id,
    clienteId: sucursal(p.suc)?.cli ?? "",
    sucursalId: p.suc,
    tipo: p.tipo,
    componente: p.comp ?? "",
    cantidad: p.cant ?? 0,
    nota: credencialesOcultas(p.nota ?? ""),
    folio: p.folio,
    fecha: aLas(p.fecha, p.hora ?? 0),
    resueltoEn: p.fres ? aLas(p.fres, 700) : null,
    estado: p.estado,
    tecnico: persona(p.tec) ?? { id: "", nombre: "" },
    bitacora: ((p.bit ?? []) as Crudo[]).map((b) => ({ fecha: aLas(b.f, b.h ?? 0), quien: b.who === yo ? "Tú" : b.who, texto: credencialesOcultas(b.txt) })),
  };
}

const anotar = (ctx: Contexto, p: Crudo, texto: string) => {
  p.bit.push({ f: almacen().hoy, h: minutosAhora(), who: usuarioAdm(), txt: texto });
};

/** Folio siguiente al mayor de las visitas del año. */
function siguienteFolio(anio: number): string {
  const n = (d().VIS_ADM as Crudo[]).reduce((m, v) => (String(v.folio).startsWith(`V-${anio}-`) ? Math.max(m, Number(String(v.folio).slice(7)) || 0) : m), 0);
  return `V-${anio}-${String(n + 1).padStart(5, "0")}`;
}

export function reposAdminProblemasDemo(): { problemas: ProblemasRepo } {
  return {
    problemas: {
      async listarProblemas(ctx) {
        exigirAdmin(ctx);
        return todos().map(problemaDto);
      },
      async listarTiposProblema(ctx) {
        exigirAdmin(ctx);
        return tipos();
      },
      async actualizarProblema(ctx, id, cambios) {
        exigirAdmin(ctx);
        const p = todos().find((x) => x.id === id);
        if (!p) return fallo("No encontramos ese problema.");
        const estado = cambios.estado ?? p.estado;
        const tipo = cambios.tipo || p.tipo;
        if (!(estado in ESTADOS)) return fallo("Elige un estado de la lista.");
        if (tipo !== p.tipo && !tipos().includes(tipo)) return fallo("Elige un tipo de la lista.");
        const hechos: string[] = [];
        if (tipo !== p.tipo) {
          hechos.push(`tipo de «${p.tipo}» a «${tipo}»`);
          p.tipo = tipo;
          p.comp = d().PB_COMP[tipo] ?? p.comp;
        }
        if (estado !== p.estado) {
          hechos.push(`estado a «${ESTADOS[estado as EstadoProblema]}»`);
          const s = sucursal(p.suc);
          if (estado === "resuelto") {
            p.fres = almacen().hoy;
            if (s) {
              s.prob = (s.prob as Crudo[]).filter((x) => x !== p);
              s.res = [...((s.res ?? []) as Crudo[]), p];
            }
          } else if (p.estado === "resuelto") {
            p.fres = null;
            if (s) {
              s.res = ((s.res ?? []) as Crudo[]).filter((x) => x !== p);
              s.prob = [...(s.prob as Crudo[]), p];
            }
          }
          p.estado = estado;
        }
        if (!hechos.length) return bien({ cambios: false });
        anotar(ctx, p, "Cambió el " + hechos.join(" y el "));
        registrarCambioDemo(ctx, `cambiaste un problema de <b>${esc(sucursal(p.suc)?.nombre ?? "una tienda")}</b>`, `/panel/problemas?id=${p.id}`);
        return bien({ cambios: true });
      },
      async agendarVisitaProblema(ctx, id) {
        exigirAdmin(ctx);
        const p = todos().find((x) => x.id === id);
        if (!p) return fallo("No encontramos ese problema.");
        if (p.estado === "resuelto") return fallo("Ese problema ya está resuelto.");
        if (p.estado === "agendado") return fallo("Ya tiene una visita agendada.");
        const s = sucursal(p.suc);
        if (!s) return fallo("No encontramos la tienda de ese problema.");
        const hoy = almacen().hoy;
        const fecha = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + 2);
        const folio = siguienteFolio(fecha.getFullYear());
        const lista = d().VIS_ADM as Crudo[];
        lista.push({ id: "v" + (lista.length + 1), folio, suc: s.id, cli: s.cli, fecha, ini: null, fin: null, tec: p.tec, ay: null, motivo: "Revisión de problema: " + p.tipo, trabajos: [], prob: [], firma: null, fotos: 0, videos: 0, notas: "", estado: "programada" });
        p.estado = "agendado";
        anotar(ctx, p, `Agendó la visita ${folio} para revisarlo`);
        registrarCambioDemo(ctx, `agendaste la visita <b>${folio}</b> para resolver un problema en <b>${esc(s.nombre)}</b>`, `/panel/visitas?folio=${folio}`);
        return bien({ folio, fecha: aFecha(fecha) });
      },
    },
  };
}
