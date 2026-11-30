import { getRepos, usandoDemo } from "@/lib/datos";
import { leerFirmaTienda, leerFotos } from "@/lib/datos/sql/archivos";
import { fotoMuestra, firmaMuestra } from "@/lib/datos/demo/muestras";
import { hhmm } from "@/lib/datos/reglas/fechas";
import { nombreLocal } from "@/lib/datos/reglas/texto";
import { dispositionAdjunto, nombreArchivoActa } from "@/lib/acta/nombres";
import { log } from "@/lib/log";
import { generarPdfActa } from "@/lib/pdf/acta";
import { contextoApiCliente, respuestaNoEncontrada } from "@/lib/server/apiCliente";

// GET /api/portal/visitas/:folio/acta — «Acta en PDF» (prototipo: GET
// /portal/visitas/{folio}/acta.pdf). Mismo generador que sys_tecnicos. Solo una
// visita del cliente y del alcance de la sesión (otra responde 404) y solo con
// el permiso «Descargar actas en PDF». En el demo las fotos y la firma son de muestra.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ folio: string }> }) {
  const auth = await contextoApiCliente("vis", "pdf");
  if ("rechazo" in auth) return auth.rechazo;
  const { ctx } = auth;
  const folio = decodeURIComponent((await params).folio);

  try {
    const repos = getRepos();
    const v = await repos.visitas.detalleVisita(ctx, folio);
    if (!v) return respuestaNoEncontrada();
    if (v.estado !== "completada") return new Response("El acta todavía no está cerrada.", { status: 409, headers: { "Cache-Control": "no-store" } });
    const [s, cliente] = await Promise.all([repos.sucursales.detalleSucursal(ctx, v.sucursalId), repos.clientes.obtenerCliente(ctx)]);
    if (!s || !cliente) return respuestaNoEncontrada();
    const local = nombreLocal(s.nombre, cliente.marcas);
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
            firmadoEn: firmaReal ? `${firmaReal.firmadoEn.slice(8, 10)}-${firmaReal.firmadoEn.slice(5, 7)}-${firmaReal.firmadoEn.slice(0, 4)} ${firmaReal.firmadoEn.slice(11, 16)}` : `${d}-${m}-${y} ${hhmm(v.termino)}`,
            imagen: firmaReal ? { bytes: new Uint8Array(firmaReal.bytes), mime: firmaReal.mime } : null,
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
    // «Mis cambios»: descargaste el acta (prototipo: ntMine). Si falla, la descarga sigue.
    await repos.notificaciones.registrarCambio(ctx, `descargaste el acta <b>${v.folio}</b>`, `/portal/visitas/${encodeURIComponent(v.folio)}`).catch(() => {});
    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Length": String(pdf.length),
        "Content-Disposition": dispositionAdjunto(nombreArchivoActa({ folio: v.folio, sucursal: local, cliente: cliente.razonSocial || cliente.nombre })),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    log.error("api.portal.acta", { err, usuarioId: ctx.cuentaId });
    return new Response("No se pudo generar el PDF.", { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
