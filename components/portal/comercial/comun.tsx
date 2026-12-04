// Piezas comunes de cotizaciones y despachos (portal del cliente y panel de
// administración): etiquetas de estado, totales con IVA, tabla de ítems,
// documento de la cotización (en pantalla e imprimible) y avance del despacho.
import type { Cotizacion, Despacho, ItemCotizacion, Trabajo } from "@/lib/datos/contratos/modulos";
import { TRANSPORTE_TECNICO } from "@/lib/datos/reglas/comercial";
import { deTexto, DIA_MS, dmy, hhmm } from "@/lib/datos/reglas/fechas";
import { avDia, clp, descargarTexto, diasHasta, num, type SucursalMini } from "../comun";
import { folioVisible, tieneFolio } from "../datosSeguros";

/** Datos del cliente que pide el documento de la cotización. */
export interface ClienteDocumento {
  nombre: string;
  razonSocial: string;
  rut: string;
}

export const EMISOR = { n: "Comercializadora DMC SpA", rut: "76.269.438-7", dir: "Madrid 1269, Santiago", tel: "+56 2 2555 5739" };
export const EST: Record<string, [string, string]> = { pend: ["amb", "Por responder"], aprob: ["ok", "Aprobada"], rech: ["off", "Rechazada"], venc: ["off", "Vencida"], anul: ["off", "Anulada"], sol: ["cur", "Solicitada"] };
export const DEST: Record<string, [string, string]> = { prep: ["cur", "Preparando"], prog: ["cur", "Agendado"], ruta: ["amb", "En camino"], entr: ["ok", "Entregado"] };
/** Estado que la pantalla no conoce: etiqueta neutra, nunca un error. */
export const NEUTRO: [string, string] = ["off", "Sin dato"];
export const estC = (e: string) => EST[e] ?? NEUTRO;
export const estD = (e: string) => DEST[e] ?? NEUTRO;
export const PASOS = ["Aprobada", "Preparando", "Agendado", "En camino", "Entregado"];
export const paso = (x: Despacho) => ({ prep: 1, prog: 2, ruta: 3, entr: 4 })[x.estado] ?? 0;
export const folioCorto = (f: string) => (tieneFolio(f) ? f.slice(4) : "Sin folio");
export const tituloC = (c: Cotizacion) => c.titulo || "Sin título";
export const ejecutivoDe = (c: Cotizacion) => c.ejecutivo.nombre || "Tu ejecutivo";

/** Total neto de una línea, con su descuento. */
export const totalLinea = (i: Cotizacion["items"][number]) => Math.round(i.cantidad * i.precio * (1 - i.descuento / 100));
/** Neto, IVA (19 %) y total de una lista de ítems (también la del formulario de cotización). */
export const totales = (c: Pick<Cotizacion, "items">) => {
  const neto = c.items.reduce((s, i) => s + totalLinea(i), 0);
  const iva = Math.round(neto * 0.19);
  return { neto, iva, total: neto + iva };
};
/** Total con IVA, o «—» si la cotización no trae ítems (sin monto). */
export const montoTxt = (c: Cotizacion) => (c.items.length ? clp(totales(c).total) : "—");
export const unidades = (x: Despacho) => x.items.reduce((s, i) => s + i.cantidad, 0);
export const esc = (s: string) => s.replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[m]!);

export const IcDoc = () => (<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6M8 13h8M8 17h5" /></svg>);
export const IcCamion = () => (<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h11v10H3zM14 9h4l3 3v4h-7" /><circle cx="7" cy="17.5" r="1.8" /><circle cx="17" cy="17.5" r="1.8" /></svg>);
export const IcCal = () => (<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /></svg>);

/** «Entregado el…», «Hoy · entre…»: la línea principal de un despacho. */
export function cuandoDespacho(x: Despacho, hoy: Date): string {
  if (x.estado === "prep" || !x.fecha) return "Coordinación está agendando la fecha";
  const fch = deTexto(x.fecha);
  if (x.estado === "entr") return `Entregado el ${dmy(fch)}`;
  if (x.transporte === "Con el técnico") return `${avDia(fch, hoy)} · lo lleva el técnico`;
  return `${diasHasta(fch, hoy) === 0 ? "Hoy" : avDia(fch, hoy)} · ${x.franja ? "entre " + x.franja.replace("–", " y ") : "horario por confirmar"}`;
}

/** Avance del despacho: Aprobada → Preparando → Agendado → En camino → Entregado. */
export function PasosDespacho({ x, mini }: { x: Despacho; mini?: boolean }) {
  return (
    <ol className={"qd-steps" + (mini ? " mini" : "")} aria-label={`Avance: ${DEST[x.estado] ? PASOS[paso(x)] : "sin dato"}`}>
      {PASOS.map((p, i) => (
        <li key={p} className={i < paso(x) || x.estado === "entr" ? "ok" : i === paso(x) ? "cur" : undefined}><i /><span>{p}</span></li>
      ))}
    </ol>
  );
}

/** [título, cuándo, detalle] en orden cronológico. */
export type EventoDespacho = [string, Date, string];

/** Seguimiento que ve el cliente (el panel puede sumar los suyos). */
export function eventosDespacho(x: Despacho, c: Cotizacion | undefined): EventoDespacho[] {
  const ap = c?.aprobacion ? deTexto(c.aprobacion.fecha) : null;
  const fecha = x.fecha ? deTexto(x.fecha) : null;
  const ev: EventoDespacho[] = [];
  if (ap) {
    ev.push(["Cotización aprobada", ap, `${x.cotizacion} · por ${c!.aprobacion!.por}`]);
    if (paso(x) >= 1) ev.push(["Preparando en bodega", new Date(+ap + DIA_MS), "Coordinación arma el pedido"]);
    if (paso(x) >= 2 && fecha) ev.push([x.transporte === TRANSPORTE_TECNICO ? "Va con el técnico" : "Entrega agendada", new Date(+ap + 2 * DIA_MS), x.transporte === TRANSPORTE_TECNICO ? `Lo lleva al trabajo del ${dmy(fecha)}` : `Para el ${dmy(fecha)} entre ${x.franja.replace("–", " y ")}`]);
  }
  if (paso(x) >= 3 && fecha) ev.push(["Salió de bodega", x.estado === "ruta" ? new Date(+fecha - 150 * 60e3) : new Date(+fecha - 3 * 3600e3), `${x.transporte}${x.seguimiento ? " · seguimiento " + x.seguimiento : ""}`]);
  if (x.estado === "entr" && fecha && x.recibio) ev.push(["Entregado", fecha, `Recibió ${x.recibio.nombre} · RUT ${x.recibio.rut}`]);
  return ev;
}

export function SeguimientoDespacho({ eventos }: { eventos: EventoDespacho[] }) {
  if (!eventos.length) return null;
  const fh = (d: Date) => `${dmy(d)} · ${hhmm(d.getHours() * 60 + d.getMinutes())}`;
  return (
    <section className="cu-card">
      <div className="cu-ch"><div><h4>Seguimiento</h4></div></div>
      <ol className="qd-tl">
        {eventos.slice().reverse().map(([t, d, sub], i) => (<li key={t} className={i === 0 ? "on" : undefined}><i /><b>{t}</b><small>{fh(d)} · {sub}</small></li>))}
      </ol>
    </section>
  );
}

/** Recorrido de una cotización: enviada → aprobada → despacho → instalación. `espera`: texto mientras nadie aprueba. */
export function RecorridoCotizacion({ c, despachos, trabajos, hoy, espera }: { c: Cotizacion; despachos: Despacho[]; trabajos: Trabajo[]; hoy: Date; espera: string }) {
  const emit = c.emitida ? deTexto(c.emitida) : null;
  const P: [string, string, string][] = [["Enviada", emit ? dmy(emit) : "", "ok"]];
  if (c.estado === "rech" && c.rechazo) P.push(["Rechazada", dmy(deTexto(c.rechazo.fecha)), "no"]);
  else if (c.estado === "venc") P.push(["Vencida", c.vence ? dmy(deTexto(c.vence)) : "", "no"]);
  else if (c.estado === "anul" && c.anulacion) P.push(["Anulada", dmy(deTexto(c.anulacion.fecha)), "no"]);
  else {
    P.push(["Aprobada", c.aprobacion ? dmy(deTexto(c.aprobacion.fecha)) : espera, c.aprobacion ? "ok" : "cur"]);
    if (c.items.some((i) => !i.servicio)) {
      const d0 = despachos[0];
      P.push(["Despacho", d0 ? (d0.estado === "entr" && d0.fecha ? dmy(deTexto(d0.fecha)) : estD(d0.estado)[1]) : "Después de aprobar", d0 ? (d0.estado === "entr" ? "ok" : "cur") : ""]);
    }
    if (c.items.some((i) => i.servicio && i.codigo !== "MAT-01")) {
      const t0 = trabajos[0];
      const hecho = (t0 && +deTexto(t0.inicio) < +hoy) || (!t0 && !!c.aprobacion && despachos.every((x) => x.estado === "entr") && diasHasta(deTexto(c.aprobacion.fecha), hoy) < -20);
      P.push(["Instalación", t0 ? dmy(deTexto(t0.inicio)) : hecho ? "Realizada" : c.aprobacion ? "Por agendar" : "Después de aprobar", hecho ? "ok" : t0 ? "cur" : ""]);
    }
  }
  return (
    <ol className="qd-rec">
      {P.map(([l, sub, k]) => (<li key={l} className={k || undefined}><i /><b>{l}</b><small>{sub}</small></li>))}
    </ol>
  );
}

/** Tabla de ítems con subtotal neto, IVA y total. */
export function TablaItems({ items }: { items: ItemCotizacion[] }) {
  const c = { items };
  const t = totales(c);
  return (
    <>
      <div className="qd-tbl" role="table" aria-label="Detalle de la cotización">
        <div className="qd-tr qd-th" role="row">
          {["Código", "Descripción", "Cant.", "Precio neto", "Desc.", "Total neto"].map((h) => <span key={h} role="columnheader">{h}</span>)}
        </div>
        {!c.items.length && (
          <div className="qd-tr" role="row">
            <span className="qd-ds" role="cell" style={{ gridColumn: "1 / -1", color: "var(--muted)" }}>Sin ítems: el detalle de esta cotización aún no está disponible.</span>
          </div>
        )}
        {c.items.map((i, k) => (
          <div key={k} className="qd-tr" role="row">
            <span className="qd-cod" role="cell">{i.codigo || "—"}</span>
            <span className="qd-ds" role="cell">{i.descripcion || "Sin descripción"}{i.servicio && <em>Servicio</em>}</span>
            <span data-l="Cant." role="cell">{num(i.cantidad)}</span>
            <span data-l="Precio" role="cell">{clp(i.precio)}</span>
            <span data-l="Desc." role="cell">{i.descuento ? i.descuento + "%" : "—"}</span>
            <span className="qd-tn" role="cell">{clp(totalLinea(i))}</span>
          </div>
        ))}
      </div>
      <div className="qd-tot">
        <div><span>Subtotal neto</span><b>{clp(t.neto)}</b></div>
        <div><span>IVA 19%</span><b>{clp(t.iva)}</b></div>
        <div className="g"><span>Total</span><b>{c.items.length ? clp(t.total) : "—"}</b></div>
      </div>
    </>
  );
}

/** La cotización como documento (en pantalla). */
export function DocumentoCotizacion({ c, cliente, tienda, comuna }: { c: Cotizacion; cliente: ClienteDocumento; tienda: string; comuna?: string }) {
  const emit = c.emitida ? deTexto(c.emitida) : null;
  return (
    <article className="qd-doc">
      <header>
        <span className="qd-logo">D</span>
        <div><b>{EMISOR.n}</b><small>RUT {EMISOR.rut} · {EMISOR.dir} · {EMISOR.tel}</small></div>
        <div className="qd-fol"><small>Folio</small><b>{tieneFolio(c.folio) ? c.folio.slice(-4) : "—"}</b></div>
      </header>
      <dl className="qd-meta">
        <div><dt>Cliente</dt><dd>{cliente.razonSocial || cliente.nombre || "—"}<small>RUT {cliente.rut || "—"}</small></dd></div>
        <div><dt>Tienda</dt><dd>{tienda}<small>{comuna}</small></dd></div>
        <div><dt>Ejecutivo</dt><dd>{c.ejecutivo.nombre || "—"}<small>{c.ejecutivo.correo && <a href={`mailto:${c.ejecutivo.correo}`}>{c.ejecutivo.correo}</a>}</small></dd></div>
        <div><dt>Emitida</dt><dd>{emit ? dmy(emit) : "—"}<small>Válida hasta {c.vence ? dmy(deTexto(c.vence)) : "—"}</small></dd></div>
      </dl>
      <TablaItems items={c.items} />
      <div className="qd-obs"><b>Observaciones</b><p>{c.observaciones || "—"}</p></div>
    </article>
  );
}

/** Descarga la cotización como página imprimible («Imprimir o guardar en PDF»). Quien llama avisa y registra la descarga. */
export function descargarCotizacion(c: Cotizacion, cliente: ClienteDocumento, s: SucursalMini | undefined): void {
  const t = totales(c);
  const emit = c.emitida ? dmy(deTexto(c.emitida)) : "";
  const venc = c.vence ? dmy(deTexto(c.vence)) : "";
  const html = `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>${esc(folioVisible(c.folio))} · ${esc(cliente.nombre)}</title><style>body{font:13px/1.45 system-ui,sans-serif;color:#231a29;max-width:820px;margin:32px auto;padding:0 24px}header{display:flex;gap:14px;align-items:center;border-bottom:2px solid #6b2a8a;padding-bottom:14px}.lg{width:40px;height:40px;border-radius:10px;background:#6b2a8a;color:#fff;display:grid;place-items:center;font-weight:700;font-size:18px}header div{flex:1}header small,.m small{display:block;color:#776b7d}.f{text-align:right}.f b{font-size:22px;color:#6b2a8a}.m{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:18px 0}.m span{font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:#776b7d}table{width:100%;border-collapse:collapse}th{font-size:11px;text-transform:uppercase;color:#776b7d;text-align:left;border-bottom:1px solid #ddd;padding:8px}td{padding:8px;border-bottom:1px solid #eee}td.n,th.n{text-align:right}.t{margin:14px 0 0 auto;width:280px}.t div{display:flex;justify-content:space-between;padding:4px 0}.t .g{border-top:2px solid #231a29;font-weight:700;font-size:15px;margin-top:4px;padding-top:8px}.o{margin-top:20px;background:#f6f3f8;border-radius:8px;padding:12px}.e{display:inline-block;margin-left:8px;font-size:11px;padding:2px 8px;border-radius:99px;background:#eee}button{margin-top:24px;padding:10px 16px;border:0;border-radius:8px;background:#6b2a8a;color:#fff;font:inherit;cursor:pointer}@media print{button{display:none}body{margin:0}}</style></head><body>
<header><span class="lg">D</span><div><b>${EMISOR.n}</b><small>RUT ${EMISOR.rut} · ${EMISOR.dir} · ${EMISOR.tel}</small></div><div class="f"><small>Cotización<span class="e">${estC(c.estado)[1]}</span></small><b>${esc(folioVisible(c.folio))}</b></div></header>
<div class="m"><div><span>Cliente</span><br>${esc(cliente.razonSocial || cliente.nombre)}<small>RUT ${esc(cliente.rut || "—")}</small></div><div><span>Tienda</span><br>${esc(s?.nombre ?? "—")}<small>${esc(s?.comuna ?? "")}</small></div><div><span>Ejecutivo</span><br>${esc(c.ejecutivo.nombre || "—")}<small>${esc(c.ejecutivo.correo)}</small></div><div><span>Emitida</span><br>${emit || "—"}<small>Válida hasta ${venc || "—"}</small></div></div>
<table><thead><tr><th>#</th><th>Código</th><th>Descripción</th><th class="n">Cant.</th><th class="n">Precio neto</th><th class="n">Desc.</th><th class="n">Total neto</th></tr></thead><tbody>${c.items.map((i, k) => `<tr><td>${k + 1}</td><td>${esc(i.codigo)}</td><td>${esc(i.descripcion)}</td><td class="n">${num(i.cantidad)}</td><td class="n">${clp(i.precio)}</td><td class="n">${i.descuento ? i.descuento + "%" : "0%"}</td><td class="n">${clp(totalLinea(i))}</td></tr>`).join("")}</tbody></table>
<div class="t"><div><span>Subtotal neto</span><b>${clp(t.neto)}</b></div><div><span>IVA 19%</span><b>${clp(t.iva)}</b></div><div class="g"><span>Total</span><span>${clp(t.total)}</span></div></div>
<div class="o"><b>Observaciones</b><br>${esc(c.observaciones || "—")}</div><button onclick="print()">Imprimir o guardar en PDF</button></body></html>`;
  descargarTexto(html, `${tieneFolio(c.folio) ? c.folio : "cotizacion"}.html`, "text/html;charset=utf-8");
}
