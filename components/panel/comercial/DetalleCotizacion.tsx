"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { registrarAprobacion } from "@/app/actions/panel/comercial";
import { useAccion } from "@/components/panel/comun";
import { avDia, diasHasta } from "@/components/portal/comun";
import { cuandoDespacho, DocumentoCotizacion, IcCal, IcCamion, NEUTRO, RecorridoCotizacion } from "@/components/portal/comercial/comun";
import { folioVisible } from "@/components/portal/datosSeguros";
import { Estado } from "@/components/ui/Campos";
import { useHoy } from "@/components/ui/Fechas";
import { IcDer } from "@/components/ui/Iconos";
import { Selector } from "@/components/ui/Selector";
import { useToast } from "@/components/ui/Toast";
import { VIAS_APROBACION, type Cotizacion, type Despacho, type Trabajo, type ViaAprobacion } from "@/lib/datos/contratos/modulos";
import { errorOc } from "@/lib/datos/reglas/comercial";
import { deTexto, dmy, hhmm } from "@/lib/datos/reglas/fechas";
import { plural } from "@/lib/datos/reglas/texto";
import { estadoDesp, type ClienteCom, type Tienda } from "./comun";

// Detalle de una cotización o de una solicitud para la administración
// (prototipo: aqOpenCot). Las acciones del pie las pone ComercialAdm.

const EST_TRABAJO: Record<string, [string, string]> = { conf: ["ok", "Confirmado"], prop: ["amb", "Fecha propuesta"], repr: ["open", "Pide otra fecha"] };

interface Props {
  c: Cotizacion;
  cliente: ClienteCom;
  tienda: Tienda | undefined;
  despachos: Despacho[];
  trabajos: Trabajo[];
  /** Panel «Registrar aprobación» abierto. */
  aprobando: boolean;
  onVolver: () => void;
  onDesp: (guia: string) => void;
}

export function DetalleCotizacion({ c, cliente, tienda, despachos, trabajos, aprobando, onVolver, onDesp }: Props) {
  const hoy = useHoy();
  const nombreTienda = tienda?.nombre ?? (c.sucursalId ? "Sucursal sin dato" : "Sin sucursal");
  const emit = c.emitida ? deTexto(c.emitida) : null;

  if (c.estado === "sol") {
    const s = c.solicitud;
    return (
      <>
        <div className="cu-state pide">
          <i />
          <div><b>{cliente.nombre} espera una cotización</b><span>Pedida el {emit ? dmy(emit) : "—"}{c.ejecutivo.nombre ? ` · asignada a ${c.ejecutivo.nombre}` : ""}</span></div>
        </div>
        <section className="cu-card">
          <div className="cu-ch"><div><h4>Lo que pidió</h4><p>{s?.por || "—"}</p></div></div>
          <dl className="cu-dl">
            <div><dt>Tienda</dt><dd>{nombreTienda}<small className="tk-dd">{tienda?.comuna}</small></dd></div>
            <div><dt>Qué necesita</dt><dd>{s?.que.join(", ") || "—"}</dd></div>
            <div><dt>Para cuándo</dt><dd>{s?.cuando || "—"}</dd></div>
            <div><dt>Detalle</dt><dd>{s?.detalle || "—"}</dd></div>
          </dl>
        </section>
      </>
    );
  }

  const dv = c.vence ? diasHasta(deTexto(c.vence), hoy) : null;
  const vence = c.vence ? dmy(deTexto(c.vence)) : "—";
  // «MAT-01» son materiales de instalación: no cuentan como servicio por agendar.
  const conServicio = c.items.some((i) => i.servicio && i.codigo !== "MAT-01");
  const faltaAgendar = conServicio && !trabajos.length && !!c.aprobacion && diasHasta(deTexto(c.aprobacion.fecha), hoy) > -20;
  const agendar = `/panel/trabajos-planificados?${new URLSearchParams({ nuevo: "1", cliente: c.clienteId, sucursal: c.sucursalId ?? "", cot: c.folio })}`;

  return (
    <>
      <RecorridoCotizacion c={c} despachos={despachos} trabajos={trabajos} hoy={hoy} espera="Esperando al cliente" />
      {c.estado === "pend" && (
        <div className={"cu-state " + (dv != null && dv <= 3 ? "pide" : "amb")}>
          <i />
          <div>
            <b>Esperando a {cliente.nombre} · {dv == null ? "sin fecha de vencimiento" : dv <= 0 ? "vence hoy" : `vence el ${vence} (${dv} ${plural(dv, "día", "días")})`}</b>
            <span>{c.recordado ? `Recordatorio enviado el ${dmy(deTexto(c.recordado))}.` : "Aún no se le ha recordado."}</span>
          </div>
        </div>
      )}
      {c.estado === "venc" && (
        <div className="cu-state sus"><i /><div><b>Venció el {vence} sin respuesta</b><span>Reactívala para darle 15 días más con los mismos precios.</span></div></div>
      )}
      {c.estado === "rech" && c.rechazo && (
        <div className="cu-state sus"><i /><div><b>{cliente.nombre} la rechazó el {dmy(deTexto(c.rechazo.fecha))} · {c.rechazo.motivo}</b>{c.rechazo.comentario && <span>{c.rechazo.comentario}</span>}</div></div>
      )}
      {c.estado === "anul" && c.anulacion && (
        <div className="cu-state sus"><i /><div><b>Anulada el {dmy(deTexto(c.anulacion.fecha))}</b><span>{c.anulacion.por}</span></div></div>
      )}

      {c.estado === "pend" && aprobando && <RegistrarAprobacion c={c} cliente={cliente.nombre} onVolver={onVolver} />}

      {c.estado === "aprob" && c.aprobacion && (
        <section className="cu-card">
          <div className="cu-ch"><div><h4>Qué pasó después</h4><p>Aprobada el {dmy(deTexto(c.aprobacion.fecha))} por {c.aprobacion.por}{c.aprobacion.oc ? ` · OC ${c.aprobacion.oc}` : ""}</p></div></div>
          {despachos.map((x) => (
            <button key={x.id} type="button" className="qd-lk" onClick={() => onDesp(x.id)}>
              <IcCamion />
              <span><b>Despacho {folioVisible(x.id)}</b><small>{cuandoDespacho(x, hoy)}</small></span>
              <Estado tono={estadoDesp(x)[0]}>{estadoDesp(x)[1]}</Estado>
              <IcDer />
            </button>
          ))}
          {trabajos.map((t) => {
            const i = deTexto(t.inicio);
            const m0 = i.getHours() * 60 + i.getMinutes();
            const e = EST_TRABAJO[t.estado] ?? NEUTRO;
            return (
              <Link key={t.id} className="qd-lk" href={`/panel/trabajos-planificados?id=${encodeURIComponent(t.id)}`}>
                <IcCal />
                <span><b>{t.titulo || "Trabajo sin título"}</b><small>{avDia(i, hoy)} · {hhmm(m0)}{t.duracion ? "–" + hhmm(m0 + t.duracion) : ""} · {t.tecnico.nombre || "Técnico sin asignar"}</small></span>
                <Estado tono={e[0]}>{e[1]}</Estado>
                <IcDer />
              </Link>
            );
          })}
          {faltaAgendar && (
            <div className="qd-lk qd-todo">
              <span />
              <span><b>Falta agendar la instalación</b><small>La cotización incluye servicios en terreno.</small></span>
              <Link className="btn-pri sm" href={agendar}>Agendar trabajo</Link>
            </div>
          )}
          {!despachos.length && !trabajos.length && !faltaAgendar && <p className="vd-none">Sin despachos ni trabajos asociados.</p>}
        </section>
      )}

      <DocumentoCotizacion c={c} cliente={cliente} tienda={nombreTienda} comuna={tienda?.comuna} />
    </>
  );
}

/** El cliente aprobó por fuera del portal (correo, teléfono u orden de compra). */
function RegistrarAprobacion({ c, cliente, onVolver }: { c: Cotizacion; cliente: string; onVolver: () => void }) {
  const toast = useToast();
  const correr = useAccion();
  const [via, setVia] = useState<ViaAprobacion>(VIAS_APROBACION[0]);
  const [oc, setOc] = useState("");
  const [error, setError] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const caja = useRef<HTMLElement>(null);
  useEffect(() => caja.current?.scrollIntoView({ block: "nearest" }), []);
  const aprobar = async () => {
    const e = errorOc(oc.trim());
    if (e) return setError(e);
    setOcupado(true);
    const r = await correr(registrarAprobacion(c.folio, { via, oc: oc.trim() }));
    setOcupado(false);
    if (!r.ok) return setError(r.campos?.oc ?? "");
    toast(`${c.folio} aprobada${r.datos.despacho ? ": despacho por agendar" : ""}`);
    onVolver();
  };
  return (
    <section className="cu-card qd-act ok" ref={caja}>
      <div className="cu-ch"><div><h4>Registrar aprobación del cliente</h4><p>Úsalo cuando {cliente} aprobó por correo, teléfono u orden de compra.</p></div></div>
      <div className="g2">
        <div className="fr">
          <label htmlFor="aqVia">Cómo aprobó</label>
          <Selector className="input" id="aqVia" etiqueta="Cómo aprobó" valor={via} onCambio={(v) => setVia(v as ViaAprobacion)} autoFocus opciones={VIAS_APROBACION.map((v) => ({ valor: v, texto: v }))} />
        </div>
        <div className="fr">
          <label htmlFor="aqOc">N° de orden de compra <span className="pf-opt">opcional</span></label>
          <input className={"input" + (error ? " err" : "")} id="aqOc" maxLength={20} autoComplete="off" value={oc} onChange={(e) => { setOc(e.target.value); setError(""); }} aria-describedby="aqOcMsg" />
          <p className="msg" id="aqOcMsg" role={error ? "alert" : undefined}>{error}</p>
        </div>
      </div>
      <div className="cu-edf">
        <button type="button" className="btn-out sm" onClick={onVolver}>Volver</button>
        <span className="sp" style={{ flex: 1 }} />
        <button type="button" className="btn-pri sm" onClick={aprobar} disabled={ocupado}>Marcar aprobada</button>
      </div>
    </section>
  );
}
