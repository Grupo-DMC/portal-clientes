import "server-only";
import type { Contexto } from "../contratos/comun";
import { VIAS_APROBACION } from "../contratos/modulos";
import { aprobadaPorDmc, errorNota, errorOc, horaDeFranja, pesos, totalConIva, TRANSPORTE_TECNICO, validarAgenda, validarCotizacion, validarEntrega } from "../reglas/comercial";
import { aFecha, DIA_MS, dmy } from "../reglas/fechas";
import { rutEnmascarado, rutNormalizado } from "../reglas/rut";
import { credencialesOcultas } from "../reglas/texto";
import type { CotizacionesAdmRepo, DespachosAdmRepo, PanelOperacionRepo } from "../repos";
import { bien, d, esc, exigirAdmin, fallo } from "./adminComun";
import { almacen, type Crudo } from "./almacen";
import { ahora, cotizCrudas, despCrudos, itemDto, trabajosCrudos } from "./cliente";
import { registrarCambioDemo } from "./notificaciones";

// Cotizaciones y despachos de la administración en el demo (COTIZ y AQ_COT, DESP
// y AQ_DESP; catálogo QD_PROD y AQ_EJEC). Las lecturas y las conversiones están
// en cliente.ts (cotizCrudas, despCrudos, cotizacionDto, despachoDto).

const NO_COT = "No encontramos esa cotización.";
const NO_DESP = "No encontramos ese despacho.";
const REVISA = "Revisa los datos marcados.";

const hoy = () => almacen().hoy;
const cot = (folio: string): Crudo | undefined => cotizCrudas().find((c) => c.folio === folio);
const desp = (guia: string): Crudo | undefined => despCrudos().find((x) => x.id === guia);
const cliente = (id: string): Crudo | undefined => (d().CLIENTES_ADM as Crudo[]).find((c) => c.id === id);
const nombreCliente = (id: string): string => cliente(id)?.nombre ?? "Cliente";
const esPuma = (cli: string) => cli === d().PUMA_ID;

/** Vencida: guardada como tal, o pendiente con la validez pasada. */
const vencida = (c: Crudo) => c.estado === "venc" || (c.estado === "pend" && c.vence instanceof Date && +c.vence < +hoy());
const vigente = (c: Crudo) => c.estado === "pend" && !vencida(c);
const enDias = (base: Date, n: number) => new Date(base.getFullYear(), base.getMonth(), base.getDate() + n);

/** Folio que tomaría la próxima cotización (prototipo: aqSigFolio). */
function siguienteFolio(): string {
  const usados = [
    ...cotizCrudas().map((c) => String(c.folio)),
    ...trabajosCrudos().filter((t) => t.tipo === "cot").map((t) => String(t.ref ?? "").split(" · ")[0]),
  ].filter((f) => f.startsWith("COT-"));
  const n = Math.max(0, ...usados.map((f) => Number(f.slice(-4)) || 0)) + 1;
  return `COT-${hoy().getFullYear()}-${String(n).padStart(4, "0")}`;
}

/** Guía nueva, sin chocar con las que numera la aprobación desde el portal (cliente.ts). */
function siguienteGuia(): string {
  const L = despCrudos();
  const n = Math.max(18467 + L.length, ...L.map((x) => (Number(String(x.id).replace(/\D/g, "")) || 0) + 1));
  return "GD-0" + n;
}

const cambio = (ctx: Contexto, html: string) => registrarCambioDemo(ctx, html, "/panel/cotizaciones");

export function reposAdminComercialDemo(): { cotizaciones: CotizacionesAdmRepo; despachos: DespachosAdmRepo; panel: Pick<PanelOperacionRepo, "catalogoComercial"> } {
  const productos = () => d().QD_PROD as Record<string, [string, number, string?]>;
  const ejecutivos = () => d().AQ_EJEC as Crudo[];

  return {
    cotizaciones: {
      async crearCotizacion(ctx, x) {
        exigirAdmin(ctx);
        const campos = validarCotizacion(x);
        if (Object.keys(campos).length) return fallo(REVISA, campos);
        const cl = cliente(x.clienteId);
        if (!cl || cl.estado !== "activo" || cl.prueba) return fallo("Elige un cliente activo.", { cliente: "Elige el cliente." });
        const s = (d().SUC_ADM as Crudo[]).find((y) => y.id === x.sucursalId && y.cli === x.clienteId && y.estado !== "inactiva");
        if (!s) return fallo("Elige una tienda del cliente.", { sucursal: "Elige la tienda." });
        const ej = ejecutivos().find((e) => e.correo === x.ejecutivo);
        if (!ej) return fallo("Elige el ejecutivo.", { ejecutivo: "Elige el ejecutivo." });
        const QD = productos();
        if (x.items.some((i) => !Object.hasOwn(QD, i.codigo))) return fallo("Un producto ya no está en el catálogo.", { items: "Un producto ya no está en el catálogo." });
        const sol = x.solicitudId ? cot(x.solicitudId) : undefined;
        if (x.solicitudId && (!sol || sol.estado !== "sol" || sol.cli !== x.clienteId)) return fallo("Esa solicitud ya no está pendiente.");
        const items = x.items.map((i) => {
          const [desc, precio, serv] = QD[i.codigo];
          return { cod: i.codigo, desc, cant: i.cantidad, precio, dsc: i.descuento, serv: serv === "s" };
        });
        const nueva: Crudo = {
          folio: siguienteFolio(),
          emit: ahora(),
          vence: enDias(hoy(), x.validezDias),
          cli: x.clienteId,
          sa: s.id,
          suc: s.ref ?? null,
          titulo: credencialesOcultas(x.titulo.trim()),
          ejec: ej,
          estado: "pend",
          obs: credencialesOcultas(x.observaciones.trim()) || "—",
          items,
        };
        if (sol) {
          const L: Crudo[] = d().COTIZ.includes(sol) ? d().COTIZ : d().AQ_COT;
          L.splice(L.indexOf(sol), 1);
        }
        (esPuma(x.clienteId) ? d().COTIZ : d().AQ_COT).push(nueva);
        cambio(ctx, `enviaste <b>${nueva.folio}</b> a ${esc(cl.nombre)} por ${pesos(totalConIva(items.map(itemDto)))}`);
        return bien({ folio: nueva.folio as string });
      },
      async descartarSolicitud(ctx, folio) {
        exigirAdmin(ctx);
        const c = cot(folio);
        if (!c || c.estado !== "sol") return fallo("Esa solicitud ya no está pendiente.");
        const L: Crudo[] = d().COTIZ.includes(c) ? d().COTIZ : d().AQ_COT;
        L.splice(L.indexOf(c), 1);
        return bien(null);
      },
      async recordarCotizacion(ctx, folio) {
        exigirAdmin(ctx);
        const c = cot(folio);
        if (!c) return fallo(NO_COT);
        if (!vigente(c)) return fallo("Esta cotización ya no espera al cliente.");
        c.recordado = ahora();
        return bien(null);
      },
      async extenderValidez(ctx, folio) {
        exigirAdmin(ctx);
        const c = cot(folio);
        if (!c) return fallo(NO_COT);
        if (!vigente(c)) return fallo("Esta cotización ya no espera al cliente.");
        const base = c.vence instanceof Date && +c.vence > +hoy() ? (c.vence as Date) : hoy();
        c.vence = enDias(base, 15);
        cambio(ctx, `extendiste <b>${esc(folio)}</b> hasta el ${dmy(c.vence)}`);
        return bien({ vence: aFecha(c.vence) });
      },
      async reactivarCotizacion(ctx, folio) {
        exigirAdmin(ctx);
        const c = cot(folio);
        if (!c) return fallo(NO_COT);
        if (!vencida(c)) return fallo("Solo se reactiva una cotización vencida.");
        c.estado = "pend";
        c.vence = enDias(hoy(), 15);
        cambio(ctx, `reactivaste <b>${esc(folio)}</b> de ${esc(nombreCliente(c.cli))}`);
        return bien({ vence: aFecha(c.vence) });
      },
      async anularCotizacion(ctx, folio) {
        exigirAdmin(ctx);
        const c = cot(folio);
        if (!c) return fallo(NO_COT);
        if (c.estado !== "pend" && c.estado !== "venc") return fallo("Esta cotización ya no se puede anular.");
        c.estado = "anul";
        c.anul = { fecha: ahora(), por: "Anulada por " + ctx.nombre };
        cambio(ctx, `anulaste <b>${esc(folio)}</b> de ${esc(nombreCliente(c.cli))}`);
        return bien(null);
      },
      async registrarAprobacion(ctx, folio, x) {
        exigirAdmin(ctx);
        const e = errorOc(x.oc);
        if (e) return fallo(e, { oc: e });
        if (!VIAS_APROBACION.includes(x.via)) return fallo("Elige cómo aprobó.", { via: "Elige cómo aprobó." });
        const c = cot(folio);
        if (!c) return fallo(NO_COT);
        if (!vigente(c)) return fallo("Esta cotización ya no espera al cliente.");
        const cl = nombreCliente(c.cli);
        c.estado = "aprob";
        c.aprob = { fecha: ahora(), por: aprobadaPorDmc(cl, x.via, ctx.nombre), oc: x.oc };
        const productosCot = (c.items as Crudo[]).filter((i) => !i.serv);
        let guia: string | null = null;
        if (productosCot.length) {
          guia = siguienteGuia();
          (esPuma(c.cli) ? d().DESP : d().AQ_DESP).push({ id: guia, cot: c.folio, cli: c.cli, sa: c.sa, suc: c.suc ?? null, items: productosCot, estado: "prep", transp: "", conforme: null });
        }
        cambio(ctx, `registraste la aprobación de <b>${esc(folio)}</b> (${esc(cl)})`);
        return bien({ despacho: guia });
      },
    },
    despachos: {
      async agendarDespacho(ctx, guia, x) {
        exigirAdmin(ctx);
        const campos = validarAgenda(x, aFecha(hoy()));
        if (Object.keys(campos).length) return fallo(REVISA, campos);
        const z = desp(guia);
        if (!z) return fallo(NO_DESP);
        if (z.estado !== "prep" && z.estado !== "prog") return fallo("Este despacho ya salió: no se puede reagendar.");
        if (z.transp === TRANSPORTE_TECNICO) return fallo("Va con el técnico: reprograma el trabajo.");
        const reagendado = z.estado === "prog";
        const [y, m, dia] = x.fecha.split("-").map(Number);
        Object.assign(z, { estado: "prog", fecha: new Date(y, m - 1, dia, horaDeFranja(x.franja)), vent: x.franja, transp: x.transporte, seg: x.transporte === "Starken" ? x.seguimiento : "", agendado: ahora() });
        cambio(ctx, `${reagendado ? "reagendaste" : "agendaste"} el despacho <b>${esc(guia)}</b> de ${esc(nombreCliente(z.cli))} para el ${dmy(z.fecha)}`);
        return bien({ reagendado });
      },
      async marcarEnRuta(ctx, guia) {
        exigirAdmin(ctx);
        const z = desp(guia);
        if (!z) return fallo(NO_DESP);
        if (z.estado !== "prog") return fallo("Solo un despacho agendado puede salir.");
        if (z.transp === TRANSPORTE_TECNICO) return fallo("Va con el técnico: se entrega en el trabajo.");
        z.estado = "ruta";
        z.salio = ahora();
        // Si sale otro día que el agendado (ni hoy ni mañana), la entrega pasa a hoy a la misma hora.
        const f = z.fecha as Date | undefined;
        if (!f || +f < +hoy() || +f >= +hoy() + 2 * DIA_MS) z.fecha = new Date(hoy().getFullYear(), hoy().getMonth(), hoy().getDate(), f ? f.getHours() : 12);
        return bien(null);
      },
      async registrarEntrega(ctx, guia, x) {
        exigirAdmin(ctx);
        const campos = validarEntrega(x);
        if (Object.keys(campos).length) return fallo(REVISA, campos);
        const z = desp(guia);
        if (!z) return fallo(NO_DESP);
        if (z.estado !== "ruta" && z.estado !== "prog") return fallo("Este despacho no está por entregarse.");
        // El demo guarda solo el RUT enmascarado, como el prototipo.
        Object.assign(z, { estado: "entr", fecha: ahora(), conforme: null, recibio: { n: x.nombre.trim(), rut: rutEnmascarado(rutNormalizado(x.rut)!) } });
        cambio(ctx, `registraste la entrega del despacho <b>${esc(guia)}</b> (${esc(nombreCliente(z.cli))})`);
        return bien(null);
      },
      async resolverProblemaDespacho(ctx, guia, nota) {
        exigirAdmin(ctx);
        const e = errorNota(nota);
        if (e) return fallo(e, { nota: e });
        const z = desp(guia);
        if (!z) return fallo(NO_DESP);
        if (z.conforme !== false || !z.prob || z.prob.res) return fallo("Este despacho no tiene un problema pendiente.");
        z.prob.res = ahora();
        z.prob.nota = credencialesOcultas(nota.trim());
        cambio(ctx, `resolviste el problema del despacho <b>${esc(guia)}</b> (${esc(nombreCliente(z.cli))})`);
        return bien(null);
      },
    },
    panel: {
      async catalogoComercial(ctx) {
        exigirAdmin(ctx);
        // QD_PROD: código → [descripción, precio neto, "s" si es servicio].
        return {
          productos: Object.entries(productos()).map(([codigo, [descripcion, precio, s]]) => ({ codigo, descripcion, precio, servicio: s === "s" })),
          ejecutivos: ejecutivos().map((e) => ({ nombre: e.n as string, correo: e.correo as string })),
          siguienteFolio: siguienteFolio(),
        };
      },
    },
  };
}
