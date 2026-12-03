import "server-only";
import { nombreArchivoActa } from "@/lib/acta/nombres";
import { usandoDemo } from "@/lib/datos";
import type { Contexto } from "@/lib/datos/contratos/comun";
import type { Cliente, Sucursal, VisitaDetalle } from "@/lib/datos/contratos/modulos";
import { firmaMuestra, fotoMuestra } from "@/lib/datos/demo/muestras";
import { hhmm } from "@/lib/datos/reglas/fechas";
import { fechaFirma, leerFirmaTienda, leerFotos } from "@/lib/datos/sql/archivos";
import { generarPdfActa } from "@/lib/pdf/acta";

// Acta en PDF de una visita para el portal (mismo generador que sys_tecnicos). La
// usan «Acta en PDF» y «Todo en un ZIP». Quien llama ya verificó que la visita es
// del cliente y del alcance de la sesión, que está completada y el permiso «pdf».
// En el demo las fotos y la firma son de muestra.

export async function pdfActaPortal(ctx: Contexto, v: VisitaDetalle, s: Sucursal, cliente: Cliente, local: string): Promise<{ pdf: Uint8Array; nombre: string }> {
  const [y, m, d] = v.fecha.split("-");
  // Demo: imágenes de muestra. Datos reales: los archivos de la visita, ya acotados a este cliente y su alcance.
  const demo = usandoDemo();
  const fotos = demo
    ? await Promise.all(Array.from({ length: v.fotos }, async (_, i) => ({ bytes: await fotoMuestra(v.folio, i + 1, local), mime: "image/jpeg", etiqueta: `Foto ${i + 1}` })))
    : (await leerFotos(ctx, v.folio)).map((f, i) => ({ bytes: new Uint8Array(f.bytes), mime: f.mime, etiqueta: f.etiqueta || `Foto ${i + 1}` }));
  const firmaReal = !demo && v.firma ? await leerFirmaTienda(ctx, v.folio) : null;
  const firma = v.firma
    ? demo
      ? { nombre: v.firma.nombre, rut: v.firma.rut, firmadoEn: `${d}-${m}-${y} ${hhmm(v.termino)}`, imagen: { bytes: await firmaMuestra(v.folio), mime: "image/png" } }
      : {
          nombre: v.firma.nombre,
          rut: v.firma.rut,
          firmadoEn: fechaFirma(firmaReal?.firmadoEn) ?? `${d}-${m}-${y} ${hhmm(v.termino)}`,
          // Solo la imagen guardada en la base: sin ella, el acta lo dice.
          imagen: firmaReal?.imagen ? { bytes: new Uint8Array(firmaReal.imagen.bytes), mime: firmaReal.imagen.mime } : null,
        }
    : null;

  const pdf = await generarPdfActa({
    folio: v.folio,
    cliente: cliente.nombre,
    marca: s.marca,
    sucursal: { nombre: local, codigo: s.codigo || null, direccion: s.direccion, comuna: s.comuna, region: s.region },
    mall: s.mall,
    fechaISO: v.fecha,
    horaInicio: hhmm(v.inicio),
    horaTermino: hhmm(v.termino),
    duracionMin: v.termino - v.inicio,
    motivos: [v.motivo],
    trabajos: v.trabajos.map((t) => ({ trabajo: t, subtrabajos: [], detalle: null })),
    detalle: v.observaciones,
    problemas: v.problemas.map((p) => ({ tipo: p.tipo, items: [], descripcion: null, solucion: p.estado })),
    tecnico: v.tecnico.nombre,
    tecnicoAyudante: v.ayudante?.nombre ?? null,
    responsable: v.firma ? { nombre: v.firma.nombre, cargo: v.firma.cargo } : null,
    firma,
    fotos,
  });
  return { pdf, nombre: nombreArchivoActa({ folio: v.folio, sucursal: local, cliente: cliente.razonSocial || cliente.nombre }) };
}
