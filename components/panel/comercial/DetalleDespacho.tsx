"use client";
import Link from "next/link";
import { useState } from "react";
import { agendarDespacho, marcarEnRuta, registrarEntrega, resolverProblemaDespacho } from "@/app/actions/panel/comercial";
import { useAccion } from "@/components/panel/comun";
import { avDia, num } from "@/components/portal/comun";
import { cuandoDespacho, IcCamion, PasosDespacho, SeguimientoDespacho, unidades } from "@/components/portal/comercial/comun";
import { folioVisible } from "@/components/portal/datosSeguros";
import { SelectorFechas, useHoy } from "@/components/ui/Fechas";
import { Selector } from "@/components/ui/Selector";
import { useToast } from "@/components/ui/Toast";
import { FRANJAS_DESPACHO, TRANSPORTES_DESPACHO, type Cotizacion, type Despacho, type FranjaDespacho, type TransporteDespacho } from "@/lib/datos/contratos/modulos";
import { DIAS_AGENDA_DESPACHO, errorNota, problemaAbierto, TRANSPORTE_TECNICO, validarAgenda, validarEntrega } from "@/lib/datos/reglas/comercial";
import { aFecha, deTexto, DIA_MS, dmy } from "@/lib/datos/reglas/fechas";
import { plural } from "@/lib/datos/reglas/texto";
import { eventosAdmin, type ClienteCom, type Tienda } from "./comun";

// Detalle de un despacho para la administración (prototipo: aqOpenDesp):
// agendar o reagendar, marcar en camino, registrar la entrega y resolver el
// problema que haya reportado el cliente. Quien lo pinta le pone una `key` que
// cambia con el estado, así los formularios parten limpios tras cada acción.

interface Props {
  x: Despacho;
  c: Cotizacion | undefined;
  cliente: ClienteCom;
  tienda: Tienda | undefined;
  /** «Ahora» del sistema ("AAAA-MM-DDTHH:mm:ss"). */
  ahora: string;
  onCot: (folio: string) => void;
}

export function DetalleDespacho({ x, c, cliente, tienda, ahora, onCot }: Props) {
  const hoy = useHoy();
  const tecnico = x.transporte === TRANSPORTE_TECNICO;
  const problema = problemaAbierto(x) ? x.problema : null;
  const agendable = (x.estado === "prep" || x.estado === "prog") && !tecnico;
  const entregable = x.estado === "ruta" || (x.estado === "prog" && tecnico && !!x.fecha && x.fecha <= ahora);
  const u = unidades(x);

  return (
    <>
      <div className={"qd-hero " + x.estado}>
        <span className="qd-ic"><IcCamion /></span>
        <div><b>{cuandoDespacho(x, hoy)}</b><small>{tienda ? `${tienda.nombre} · ${tienda.comuna}` : "Sin sucursal"}</small></div>
      </div>
      <PasosDespacho x={x} />
      {problema && <ResolverProblema guia={x.id} cliente={cliente.nombre} tipo={problema.tipo} detalle={problema.detalle} />}
      {x.estado === "entr" && x.conforme === null && (
        <div className="cu-state amb"><i /><div><b>{cliente.nombre} aún no confirma la recepción</b><span>Entregado el {x.fecha ? dmy(deTexto(x.fecha)) : "—"}{x.recibio ? ` a ${x.recibio.nombre}` : ""}.</span></div></div>
      )}
      {tecnico && x.estado === "prog" && (
        <div className="cu-state amb">
          <i />
          <div><b>Va con el técnico</b><span>Se entrega en el trabajo{x.fecha ? ` del ${avDia(deTexto(x.fecha), hoy)}` : ""}. Para cambiar la fecha, reprograma el trabajo.</span></div>
          {x.trabajoId && <Link className="btn-out sm" href={`/panel/trabajos-planificados?id=${encodeURIComponent(x.trabajoId)}`}>Ver trabajo</Link>}
        </div>
      )}
      {agendable && <Agendar x={x} cliente={cliente.nombre} />}
      {entregable && <RegistrarEntrega guia={x.id} />}
      <section className="cu-card">
        <div className="cu-ch"><div><h4>Qué lleva</h4><p>{x.items.length ? `${x.items.length} ${plural(x.items.length, "producto", "productos")} · ${num(u)} ${plural(u, "unidad", "unidades")}` : "Sin detalle de productos"}</p></div></div>
        {x.items.length > 0 && (
          <ul className="qd-pl">
            {x.items.map((i, k) => (<li key={k}><span className="qd-cod">{i.codigo || "—"}</span><span>{i.descripcion || "Sin descripción"}</span><b>{num(i.cantidad)}</b></li>))}
          </ul>
        )}
      </section>
      <SeguimientoDespacho eventos={eventosAdmin(x, c)} />
      <section className="cu-card">
        <dl className="cu-dl">
          <div><dt>Cliente</dt><dd>{cliente.nombre}</dd></div>
          <div>
            <dt>Cotización</dt>
            <dd>
              {c ? <button type="button" className="pf-link" onClick={() => onCot(c.folio)}>{folioVisible(c.folio)}</button> : x.cotizacion || "—"}
              {c?.aprobacion?.oc && <small className="tk-dd">OC {c.aprobacion.oc}</small>}
            </dd>
          </div>
          <div><dt>Transporte</dt><dd>{x.transporte || "Por definir"}{x.seguimiento && <small className="tk-dd">N° de seguimiento {x.seguimiento}</small>}</dd></div>
        </dl>
      </section>
    </>
  );
}

function Agendar({ x, cliente }: { x: Despacho; cliente: string }) {
  const hoy = useHoy();
  const toast = useToast();
  const correr = useAccion();
  const [fecha, setFecha] = useState(x.fecha ? x.fecha.slice(0, 10) : "");
  const [franja, setFranja] = useState<FranjaDespacho>(() => FRANJAS_DESPACHO.find((f) => f.slice(0, 2) === x.fecha?.slice(11, 13)) ?? FRANJAS_DESPACHO[0]);
  const [transporte, setTransporte] = useState<TransporteDespacho>(() => TRANSPORTES_DESPACHO.find((t) => t === x.transporte) ?? TRANSPORTES_DESPACHO[0]);
  const [seguimiento, setSeguimiento] = useState(x.seguimiento);
  const [err, setErr] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState(false);

  const guardar = async () => {
    const datos = { fecha, franja, transporte, seguimiento: seguimiento.trim() };
    const campos = validarAgenda(datos, aFecha(hoy));
    setErr(campos);
    if (Object.keys(campos).length) return;
    setOcupado(true);
    const r = await correr(agendarDespacho(x.id, datos));
    setOcupado(false);
    if (!r.ok) return setErr(r.campos ?? {});
    toast(`Entrega ${r.datos.reagendado ? "reagendada" : "agendada"} para el ${dmy(deTexto(fecha))}`);
  };
  const salir = async () => {
    setOcupado(true);
    const r = await correr(marcarEnRuta(x.id));
    setOcupado(false);
    if (r.ok) toast("Despacho en camino. El cliente lo ve en su portal.");
  };
  const msg = (k: string) => (<p className="msg" id={"aqD" + k + "Msg"} role={err[k] ? "alert" : undefined}>{err[k] ?? ""}</p>);

  return (
    <section className="cu-card at-adm">
      <div className="cu-ch"><div><h4>{x.estado === "prep" ? "Agendar la entrega" : "Reagendar"}</h4><p>{cliente} ve la fecha en su portal.</p></div></div>
      <div className="tw-form aq-form">
        <div className="fr">
          <label htmlFor="aqF">Fecha</label>
          <SelectorFechas id="aqF" etiqueta="Fecha de entrega" placeholder="Elegir fecha" modo="dia" a={fecha ? deTexto(fecha) : null} b={null} min={hoy} max={new Date(+hoy + DIAS_AGENDA_DESPACHO * DIA_MS)} onAplicar={(a) => { setFecha(a ? aFecha(a) : ""); setErr((e) => ({ ...e, fecha: "" })); }} />
          {msg("fecha")}
        </div>
        <div className="fr">
          <label htmlFor="aqV">Franja</label>
          <Selector className="input" id="aqV" etiqueta="Franja" valor={franja} onCambio={(v) => setFranja(v as FranjaDespacho)} opciones={FRANJAS_DESPACHO.map((v) => ({ valor: v, texto: v }))} />
          {msg("franja")}
        </div>
        <div className="fr">
          <label htmlFor="aqT">Transporte</label>
          <Selector className="input" id="aqT" etiqueta="Transporte" valor={transporte} onCambio={(v) => { setTransporte(v as TransporteDespacho); setErr((x) => ({ ...x, seguimiento: "" })); }} opciones={TRANSPORTES_DESPACHO.map((v) => ({ valor: v, texto: v }))} />
          {msg("transporte")}
        </div>
        <div className="fr">
          <label htmlFor="aqS">N° de seguimiento <span className="pf-opt">si es Starken</span></label>
          <input className={"input" + (err.seguimiento ? " err" : "")} id="aqS" maxLength={20} inputMode="numeric" autoComplete="off" value={seguimiento} onChange={(e) => { setSeguimiento(e.target.value); setErr((x) => ({ ...x, seguimiento: "" })); }} aria-describedby="aqDseguimientoMsg" />
          {msg("seguimiento")}
        </div>
      </div>
      <div className="cu-edf">
        {x.estado === "prog" && <button type="button" className="btn-out sm" onClick={salir} disabled={ocupado}>Marcar en camino</button>}
        <span className="sp" style={{ flex: 1 }} />
        <button type="button" className="btn-pri sm" onClick={guardar} disabled={ocupado}>{x.estado === "prep" ? "Agendar" : "Guardar fecha"}</button>
      </div>
    </section>
  );
}

function RegistrarEntrega({ guia }: { guia: string }) {
  const toast = useToast();
  const correr = useAccion();
  const [nombre, setNombre] = useState("");
  const [rut, setRut] = useState("");
  const [err, setErr] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState(false);
  const entregar = async () => {
    const datos = { nombre: nombre.trim(), rut: rut.trim() };
    const campos = validarEntrega(datos);
    setErr(campos);
    if (Object.keys(campos).length) return;
    setOcupado(true);
    const r = await correr(registrarEntrega(guia, datos));
    setOcupado(false);
    if (!r.ok) return setErr(r.campos ?? {});
    toast("Entrega registrada. El cliente debe confirmar la recepción.");
  };
  return (
    <section className="cu-card at-adm">
      <div className="cu-ch"><div><h4>Registrar la entrega</h4><p>Quien recibe en la tienda. El RUT se muestra enmascarado.</p></div></div>
      <div className="g2">
        <div className="fr">
          <label htmlFor="aqRn">Nombre de quien recibió</label>
          <input className={"input" + (err.nombre ? " err" : "")} id="aqRn" maxLength={60} autoComplete="off" value={nombre} onChange={(e) => { setNombre(e.target.value); setErr((x) => ({ ...x, nombre: "" })); }} aria-describedby="aqRnMsg" />
          <p className="msg" id="aqRnMsg" role={err.nombre ? "alert" : undefined}>{err.nombre ?? ""}</p>
        </div>
        <div className="fr">
          <label htmlFor="aqRr">RUT</label>
          <input className={"input" + (err.rut ? " err" : "")} id="aqRr" maxLength={12} autoComplete="off" placeholder="16.842.123-1" value={rut} onChange={(e) => { setRut(e.target.value); setErr((x) => ({ ...x, rut: "" })); }} aria-describedby="aqRrMsg" />
          <p className="msg" id="aqRrMsg" role={err.rut ? "alert" : undefined}>{err.rut ?? ""}</p>
        </div>
      </div>
      <div className="cu-edf">
        <span className="sp" style={{ flex: 1 }} />
        <button type="button" className="btn-pri sm" onClick={entregar} disabled={ocupado}>Marcar entregado</button>
      </div>
    </section>
  );
}

function ResolverProblema({ guia, cliente, tipo, detalle }: { guia: string; cliente: string; tipo: string; detalle: string }) {
  const toast = useToast();
  const correr = useAccion();
  const [nota, setNota] = useState("");
  const [error, setError] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const resolver = async () => {
    const e = errorNota(nota);
    if (e) return setError(e);
    setOcupado(true);
    const r = await correr(resolverProblemaDespacho(guia, nota.trim()));
    setOcupado(false);
    if (!r.ok) return setError(r.campos?.nota ?? "");
    toast("Problema marcado como resuelto");
  };
  return (
    <section className="cu-card qd-act">
      <div className="cu-state pide" style={{ margin: "0 0 12px" }}><i /><div><b>{cliente} reportó: {tipo}</b><span>{detalle}</span></div></div>
      <div className="fr">
        <label htmlFor="aqRes">Cómo se resolvió</label>
        <textarea className={"input" + (error ? " err" : "")} id="aqRes" maxLength={400} placeholder="Ej.: se envió la caja faltante con guía GD-018512" value={nota} onChange={(e) => { setNota(e.target.value); setError(""); }} aria-describedby="aqResMsg" />
        <p className="msg" id="aqResMsg" role={error ? "alert" : undefined}>{error}</p>
      </div>
      <div className="cu-edf">
        <span className="sp" style={{ flex: 1 }} />
        <button type="button" className="btn-pri sm" onClick={resolver} disabled={ocupado}>Marcar resuelto</button>
      </div>
    </section>
  );
}
