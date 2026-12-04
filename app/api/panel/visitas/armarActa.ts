import "server-only";
import { nombreArchivoActa } from "@/lib/acta/nombres";
import { getRepos, usandoDemo } from "@/lib/datos";
import type { Contexto } from "@/lib/datos/contratos/comun";
import type { VisitaDetalle } from "@/lib/datos/contratos/modulos";
import { firmaMuestra, fotoMuestra } from "@/lib/datos/demo/muestras";
import { hhmm } from "@/lib/datos/reglas/fechas";
import { nombreLocal } from "@/lib/datos/reglas/texto";
import { fechaFirma, leerFirmaTienda, leerFotos } from "@/lib/datos/sql/archivos";
import { generarPdfActa } from "@/lib/pdf/acta";

// Acta en PDF de una visita para la administración (mismo generador que el portal
// y sys_tecnicos). La usan la descarga de una visita y el ZIP de la lista. Solo
// la llaman rutas que ya verificaron que quien pide es del equipo DMC.

/** Sucursales y clientes por id, para nombrar y encabezar las actas. */
export async function fuentesAdm(ctx: Contexto) {
  const r = getRepos();
  const [sucursales, clientes] = await Promise.all([r.panel.listarSucursales(ctx), r.panel.listarClientes(ctx)]);
  return { sucursales: new Map(sucursales.map((s) => [s.id, s])), clientes: new Map(clientes.map((c) => [c.id, c])) };
}
export type FuentesAdm = Awaited<ReturnType<typeof fuentesAdm>>;

/** Sucursal, cliente y los nombres para los archivos; null si la visita apunta a algo que no está. */
export function datosDe(v: { folio: string; sucursalId: string; clienteId: string }, f: FuentesAdm) {
  const s = f.sucursales.get(v.sucursalId);
  const c = f.clientes.get(v.clienteId);
  if (!s || !c) return null;
  const local = nombreLocal(s.nombre, c.marcas);
  return { s, c, local, nombre: { folio: v.folio, sucursal: local, cliente: c.razonSocial || c.nombre } };
}

/** Los archivos se leen acotados al cliente de la visita (solo el material para el cliente). */
export const ctxDeVisita = (ctx: Contexto, v: { clienteId: string }): Contexto => ({ ...ctx, clienteId: v.clienteId, sucursales: null });

export async function pdfActa(ctx: Contexto, v: VisitaDetalle, f: FuentesAdm): Promise<{ pdf: Uint8Array; nombre: string }> {
  const x = datosDe(v, f);
  if (!x) throw new Error(`La visita ${v.folio} no tiene sucursal o cliente.`);
  const { s, c, local } = x;
  const [y, m, d] = v.fecha.split("-");
  const dmy = `${d}-${m}-${y}`;
  // Demo: imágenes de muestra. Datos reales: los archivos de la visita.
  const demo = usandoDemo();
  const suyo = ctxDeVisita(ctx, v);
  const fotos = demo
    ? await Promise.all(Array.from({ length: v.fotos }, async (_, i) => ({ bytes: await fotoMuestra(v.folio, i + 1, local), mime: "image/jpeg", etiqueta: `Foto ${i + 1}` })))
    : (await leerFotos(suyo, v.folio)).map((a, i) => ({ bytes: new Uint8Array(a.bytes), mime: a.mime, etiqueta: a.etiqueta || `Foto ${i + 1}` }));
  const real = !demo && v.firma ? await leerFirmaTienda(suyo, v.folio) : null;
  const firmadoEn = fechaFirma(real?.firmadoEn) ?? (v.inicio > 0 ? `${dmy} ${hhmm(v.termino)}` : dmy);
  // Datos reales: solo la imagen guardada en la base; sin ella, el acta lo dice.
  const imagen = demo ? { bytes: await firmaMuestra(v.folio), mime: "image/png" } : real?.imagen ? { bytes: new Uint8Array(real.imagen.bytes), mime: real.imagen.mime } : null;
  // Una visita sin horas registradas (datos antiguos) no inventa horario.
  const conHora = v.inicio > 0;

  const pdf = await generarPdfActa({
    folio: v.folio,
    cliente: c.nombre,
    marca: s.marca,
    sucursal: { nombre: local, codigo: s.codigo || null, direccion: s.direccion, comuna: s.comuna, region: s.region },
    mall: s.mall,
    fechaISO: v.fecha,
    horaInicio: conHora ? hhmm(v.inicio) : null,
    horaTermino: conHora ? hhmm(v.termino) : null,
    duracionMin: conHora && v.termino >= v.inicio ? v.termino - v.inicio : null,
    motivos: [v.motivo],
    trabajos: v.trabajos.map((t) => ({ trabajo: t, subtrabajos: [], detalle: null })),
    detalle: v.observaciones,
    problemas: v.problemas.map((p) => ({ tipo: p.tipo, items: [], descripcion: null, solucion: p.estado })),
    tecnico: v.tecnico.nombre,
    tecnicoAyudante: v.ayudante?.nombre ?? null,
    responsable: v.firma ? { nombre: v.firma.nombre, cargo: v.firma.cargo } : null,
    firma: v.firma ? { nombre: v.firma.nombre, rut: v.firma.rut, firmadoEn, imagen } : null,
    fotos,
  });
  return { pdf, nombre: nombreArchivoActa(x.nombre) };
}
