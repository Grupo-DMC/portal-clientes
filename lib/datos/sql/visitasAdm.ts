import "server-only";
import sql from "mssql";
import { AMBITO_ADMIN, consultar, ejecutar } from "@/lib/data/contexto";
import type { Parametro } from "@/lib/data/sql";
import { log } from "@/lib/log";
import type { Contexto } from "../contratos/comun";
import type { Visita, VisitaDetalle } from "../contratos/modulos";
import type { VisitasAdmRepo } from "../repos";
import { dmy, deTexto } from "../reglas/fechas";
import { rutEnmascarado, rutNormalizado } from "../reglas/rut";
import { credencialesOcultas } from "../reglas/texto";
import { bien, F, fallo, idNum, MIN, num, sid, soloAdmin } from "./comun";
import { estadoVisita, reposPortalSql } from "./portal";

// Visitas de la administración sobre DMC_Core (tecnico.visita, todos los
// clientes, ámbito «admin»). Las del portal siguen en portal.ts. Solo usa
// tablas que ya se leen hoy: funciona antes y después de las migraciones 014-017.

/** Id numérico de la cuenta del equipo DMC de la sesión («e45» → 45). */
export const idEquipo = (ctx: Contexto): number | null => {
  const m = /^e(\d{1,15})$/.exec(ctx.cuentaId);
  return m ? idNum(m[1]) : null;
};

interface Fila {
  id: string; folio: string; sucursal_id: string; cliente_id: string; fecha: string; estado_bd: string;
  ini_prog: number | null; ini: number | null; fin: number | null; tiene_acta: number;
  motivo: string | null; motivo_codigo: string; tec_id: string; tec: string; ay_id: string | null; ay: string | null;
  fotos: number; videos: number; observaciones: string | null; solicitado: string | null;
  r_cargo: string | null; f_nombre: string | null; f_rut: string | null; f_imagen: number | null; cancelacion: string | null;
}

const selectVisitas = (conFolio: boolean) => `SELECT v.id, v.folio, v.sucursal_id, v.cliente_id, ${F("v.fecha_programada")} AS fecha, v.estado AS estado_bd,
       ${MIN("v.hora_programada")} AS ini_prog, ${MIN("e.hora_inicio")} AS ini, ${MIN("e.hora_termino")} AS fin,
       CASE WHEN e.visita_id IS NULL THEN 0 ELSE 1 END AS tiene_acta,
       cm.nombre AS motivo, v.motivo_codigo, t.id AS tec_id, t.nombre_completo AS tec, ta.id AS ay_id, ta.nombre_completo AS ay,
       (SELECT COUNT(*) FROM tecnico.visita_foto f WHERE f.visita_id = v.id AND f.activo = 1 AND f.interno = 0 AND f.contenido IS NOT NULL) AS fotos,
       (SELECT COUNT(*) FROM tecnico.visita_video vv WHERE vv.visita_id = v.id AND vv.activo = 1 AND vv.interno = 0 AND vv.subida_completa = 1 AND vv.contenido IS NOT NULL) AS videos,
       e.observaciones, v.trabajo_solicitado AS solicitado, e.responsable_cargo AS r_cargo, fi.nombre AS f_nombre, fi.rut AS f_rut, fi.imagen AS f_imagen, cn.motivo AS cancelacion
  FROM tecnico.visita v
  JOIN tecnico.tecnico t ON t.id = v.tecnico_id
  LEFT JOIN tecnico.tecnico ta ON ta.id = v.tecnico_ayudante_id
  LEFT JOIN tecnico.catalogo_motivo cm ON cm.codigo = v.motivo_codigo
  LEFT JOIN tecnico.visita_ejecucion e ON e.visita_id = v.id
 OUTER APPLY (SELECT TOP 1 x.nombre, x.rut, CASE WHEN DATALENGTH(x.contenido) > 0 THEN 1 ELSE 0 END AS imagen FROM tecnico.visita_firma x WHERE x.visita_id = v.id AND x.rol = 'TIENDA' ORDER BY x.firmado_en DESC) fi
 OUTER APPLY (SELECT TOP 1 h.motivo FROM tecnico.visita_estado_historial h
               WHERE h.visita_id = v.id AND h.estado IN ('CANCELADA', 'CANCELADA_ADMIN') AND v.estado IN ('CANCELADA', 'CANCELADA_ADMIN') ORDER BY h.id DESC) cn
 WHERE v.activo = 1${conFolio ? " AND v.folio = @folio" : ""}
 ORDER BY v.fecha_programada DESC, v.hora_programada DESC, v.id DESC`;

/** Estado de un problema como lo muestra el detalle de la visita (prototipo: PB_EST_TXT). */
function textoProblema(estado: string, resuelto: string | null): string {
  if (estado === "RESUELTO") return resuelto ? `Resuelto el ${dmy(deTexto(resuelto))}` : "Resuelto";
  return estado === "AGENDADO" ? "Visita agendada" : estado === "PENDIENTE" ? "Espera repuesto" : "Abierto";
}

/** RUT de quien firmó: formateado y, salvo que se pida completo, enmascarado. Lo que no se reconoce nunca sale entero. */
function rutFirma(crudo: string | null, completo: boolean): string {
  if (!crudo) return "";
  const full = rutNormalizado(crudo) ?? crudo.trim();
  if (completo) return full;
  const m = rutEnmascarado(full);
  return m !== full ? m : full.replace(/\d(?=(?:\D*\d){2})/g, "*");
}

async function leerVisitas(ctx: Contexto, folio?: string): Promise<{ filas: Fila[]; visitas: Visita[] }> {
  const params: Parametro[] = folio === undefined ? [] : [["folio", sql.VarChar(16), folio.slice(0, 16)]];
  const porFolio = folio === undefined ? "" : " AND v.folio = @folio";
  const [filas, trabajos, problemas] = await Promise.all([
    consultar<Fila>(AMBITO_ADMIN, selectVisitas(folio !== undefined), params),
    consultar<{ visita_id: string; nombre: string }>(
      AMBITO_ADMIN,
      `SELECT vt.visita_id, ct.nombre
         FROM tecnico.visita_trabajo vt
         JOIN tecnico.visita v ON v.id = vt.visita_id
         JOIN tecnico.catalogo_trabajo ct ON ct.codigo = vt.trabajo_codigo
        WHERE v.activo = 1 AND vt.activo = 1${porFolio}
        ORDER BY vt.visita_id, vt.orden`,
      params
    ),
    consultar<{ visita_id: string; tipo: string; estado: string; nota: string | null; resuelto: string | null }>(
      AMBITO_ADMIN,
      `SELECT p.visita_id, cp.nombre AS tipo, p.estado, p.descripcion AS nota, ${F("p.resuelto_en")} AS resuelto
         FROM tecnico.problema p
         JOIN tecnico.visita v ON v.id = p.visita_id
         JOIN tecnico.catalogo_problema cp ON cp.codigo = p.tipo_codigo
        WHERE v.activo = 1${porFolio}
        ORDER BY p.visita_id, p.orden`,
      params
    ),
  ]);
  const tr = new Map<string, string[]>();
  for (const t of trabajos) (tr.get(sid(t.visita_id)) ?? tr.set(sid(t.visita_id), []).get(sid(t.visita_id))!).push(t.nombre);
  const pb = new Map<string, Visita["problemas"]>();
  for (const p of problemas) {
    const k = sid(p.visita_id);
    (pb.get(k) ?? pb.set(k, []).get(k)!).push({ tipo: p.tipo, estado: textoProblema(p.estado, p.resuelto), ...(p.nota ? { nota: credencialesOcultas(p.nota) } : {}) });
  }
  const visitas = filas.map((f): Visita => {
    const estado = estadoVisita(f.estado_bd, num(f.tiene_acta) === 1);
    // Sin hora registrada ni programada queda en 0: la pantalla muestra «Todo el día» o «Sin hora».
    const ini = num(f.ini ?? f.ini_prog ?? 0);
    return {
      folio: f.folio,
      sucursalId: sid(f.sucursal_id),
      clienteId: sid(f.cliente_id),
      fecha: f.fecha,
      inicio: ini,
      termino: num(f.fin ?? ini),
      motivo: f.motivo ?? f.motivo_codigo,
      tecnico: { id: sid(f.tec_id), nombre: f.tec },
      ayudante: f.ay_id ? { id: sid(f.ay_id), nombre: f.ay ?? "" } : null,
      trabajos: tr.get(sid(f.id)) ?? [],
      problemas: pb.get(sid(f.id)) ?? [],
      firma: f.f_nombre ? { nombre: f.f_nombre, cargo: f.r_cargo ?? "", rut: rutFirma(f.f_rut, ctx.rutCompleto), imagen: num(f.f_imagen ?? 0) === 1 } : null,
      fotos: num(f.fotos),
      videos: num(f.videos),
      // En una visita cancelada las «notas» son el motivo de la cancelación.
      notas: credencialesOcultas((estado === "cancelada" ? f.cancelacion : f.observaciones) ?? ""),
      estado,
    };
  });
  return { filas, visitas };
}

export function reposVisitasAdmSql(): { visitas: VisitasAdmRepo } {
  const portal = reposPortalSql();
  return {
    visitas: {
      // La pantalla filtra y pagina sobre la lista completa (los filtros del contrato no se usan aquí).
      async listarVisitasAdm(ctx) {
        soloAdmin(ctx);
        return (await leerVisitas(ctx)).visitas;
      },
      async detalleVisitaAdm(ctx, folio): Promise<VisitaDetalle | null> {
        soloAdmin(ctx);
        const { filas, visitas } = await leerVisitas(ctx, String(folio));
        const v = visitas[0];
        const f = filas[0];
        if (!v || !f) return null;
        // La evidencia se lee en el ámbito del cliente de la visita (solo el material para el cliente).
        const evidencia = await portal.leerEvidencia({ ...ctx, clienteId: v.clienteId, sucursales: null }, sid(f.id));
        return {
          ...v,
          solicitado: credencialesOcultas(f.solicitado ?? ""),
          origen: v.motivo === "Visita de calibración" ? "Plan de calibración" : "Coordinado por Grupo DMC",
          observaciones: credencialesOcultas(f.observaciones ?? ""),
          evidencia,
        };
      },
      async rutFirmaCompleto(ctx, folio) {
        soloAdmin(ctx);
        const fol = String(folio).slice(0, 16);
        const [f] = await consultar<{ rut: string | null }>(
          AMBITO_ADMIN,
          `SELECT TOP 1 fi.rut
             FROM tecnico.visita v
             JOIN tecnico.visita_firma fi ON fi.visita_id = v.id AND fi.rol = 'TIENDA'
            WHERE v.activo = 1 AND v.folio = @folio
            ORDER BY fi.firmado_en DESC`,
          [["folio", sql.VarChar(16), fol]]
        );
        if (!f?.rut) return fallo("El sistema no guarda el RUT de esta firma.");
        // Primero queda en la auditoría: si no se puede registrar, no se muestra.
        try {
          await ejecutar(
            AMBITO_ADMIN,
            `INSERT INTO seguridad.auditoria (usuario_id, usuario_email, accion, entidad, entidad_id, detalle)
             VALUES (@usuario, @email, 'RUT_COMPLETO_MOSTRAR', 'visita', @folio, @detalle)`,
            [
              ["usuario", sql.BigInt, idEquipo(ctx)], ["email", sql.NVarChar(160), ctx.correo], ["folio", sql.NVarChar(60), fol],
              ["detalle", sql.NVarChar(500), "RUT de quien firmó el acta, desde Visitas del panel."],
            ]
          );
        } catch (err) {
          log.error("sql.auditoria.rut", { usuarioId: ctx.cuentaId, err });
          return fallo("No pudimos registrar la consulta en la auditoría, así que el RUT no se muestra.");
        }
        return bien({ rut: rutFirma(f.rut, true) });
      },
    },
  };
}
