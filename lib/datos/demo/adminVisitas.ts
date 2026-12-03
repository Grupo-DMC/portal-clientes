import "server-only";
import type { VisitasAdmRepo } from "../repos";
import { rutEnmascarado } from "../reglas/rut";
import { bien, d, exigirAdmin, fallo } from "./adminComun";
import { almacen, type Crudo } from "./almacen";
import { detalleDto, visitaDto } from "./visitasComun";

// Visitas de la administración en el demo (VIS_ADM: todos los clientes).

const crudas = (): Crudo[] => d().VIS_ADM as Crudo[];
const buscar = (folio: string) => crudas().find((v) => v.folio === folio);

export function reposAdminVisitasDemo(): { visitas: VisitasAdmRepo } {
  return {
    visitas: {
      async listarVisitasAdm(ctx) {
        exigirAdmin(ctx);
        // La pantalla filtra y pagina; lo más nuevo primero.
        return crudas()
          .slice()
          .sort((a, b) => +b.fecha - +a.fecha || (b.ini ?? 0) - (a.ini ?? 0))
          .map((v) => visitaDto(ctx, { ...v, sa: v.suc }));
      },
      async detalleVisitaAdm(ctx, folio) {
        exigirAdmin(ctx);
        const v = buscar(folio);
        return v ? detalleDto(ctx, { ...v, sa: v.suc }) : null;
      },
      async rutFirmaCompleto(ctx, folio) {
        exigirAdmin(ctx);
        const rut: string | undefined = buscar(folio)?.firma?.rutFull;
        if (!rut || rut === rutEnmascarado(rut)) return fallo("El sistema no guarda el RUT completo de esta firma.");
        almacen().auditoria.push({ fecha: new Date(), cuentaId: ctx.cuentaId, accion: "RUT_COMPLETO_MOSTRAR", entidad: "visita", entidadId: folio, detalle: "RUT de quien firmó el acta, desde Visitas del panel." });
        return bien({ rut });
      },
    },
  };
}
