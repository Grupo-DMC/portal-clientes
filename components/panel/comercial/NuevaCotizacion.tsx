"use client";
import { useRef, useState } from "react";
import { crearCotizacion } from "@/app/actions/panel/comercial";
import { useAccion } from "@/components/panel/comun";
import { clp } from "@/components/portal/comun";
import { totales } from "@/components/portal/comercial/comun";
import { IcCerrar } from "@/components/ui/Iconos";
import { PanelLateral } from "@/components/ui/PanelLateral";
import { useToast } from "@/components/ui/Toast";
import type { CatalogoComercial, Cotizacion } from "@/lib/datos/contratos/modulos";
import { OBSERVACIONES_COTIZACION, validarCotizacion } from "@/lib/datos/reglas/comercial";
import type { DatosCotizacionAdm } from "@/lib/datos/repos";
import type { ClienteCom, Tienda } from "./comun";

// «+ Nueva cotización» y «Crear cotización» desde una solicitud (prototipo:
// aqNueva). Los precios del formulario son los del catálogo; el servidor los
// vuelve a leer al guardar.

interface Linea {
  clave: number;
  codigo: string;
  cantidad: string;
  descuento: string;
}

interface Props {
  /** Solicitud que se responde; null = cotización nueva. */
  solicitud: Cotizacion | null;
  clientes: Record<string, ClienteCom>;
  tiendas: Tienda[];
  /** null si el catálogo no se pudo cargar. */
  catalogo: CatalogoComercial | null;
  onCerrar: () => void;
  onCreada: (folio: string) => void;
}

export function NuevaCotizacion({ solicitud: sol, clientes, tiendas, catalogo, onCerrar, onCreada }: Props) {
  const toast = useToast();
  const correr = useAccion();
  const productos = catalogo?.productos ?? [];
  const ejecutivos = catalogo?.ejecutivos ?? [];
  const porCodigo = new Map(productos.map((p) => [p.codigo, p]));
  const activas = (cli: string) => tiendas.filter((s) => s.clienteId === cli && s.activa).sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));

  const lista = Object.entries(clientes)
    .filter(([id, c]) => id === sol?.clienteId || (c.cotizable && activas(id).length > 0))
    .sort((a, b) => a[1].nombre.localeCompare(b[1].nombre, "es"));

  const [cliente, setCliente] = useState(sol?.clienteId ?? "");
  const [tienda, setTienda] = useState(sol?.sucursalId && activas(sol.clienteId).some((s) => s.id === sol.sucursalId) ? sol.sucursalId : "");
  const [titulo, setTitulo] = useState((sol?.titulo ?? "").slice(0, 80));
  const [ejecutivo, setEjecutivo] = useState(() => ejecutivos.find((e) => e.correo === sol?.ejecutivo.correo)?.correo ?? ejecutivos[0]?.correo ?? "");
  const [lineas, setLineas] = useState<Linea[]>(() => (sol || !productos.length ? [] : [{ clave: 0, codigo: productos[0].codigo, cantidad: "1", descuento: "0" }]));
  const [validez, setValidez] = useState<15 | 30>(15);
  const [observaciones, setObservaciones] = useState(OBSERVACIONES_COTIZACION);
  const [err, setErr] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState(false);
  const cuerpo = useRef<HTMLDivElement>(null);
  const siguiente = useRef(1);

  const sinCatalogo = !productos.length || !ejecutivos.length;
  const item = (l: Linea) => {
    const p = porCodigo.get(l.codigo);
    return { codigo: l.codigo, descripcion: p?.descripcion ?? "", cantidad: Number(l.cantidad) || 0, precio: p?.precio ?? 0, descuento: Math.min(100, Number(l.descuento) || 0), servicio: p?.servicio ?? false };
  };
  const t = totales({ items: lineas.map(item) });
  const limpiar = (...k: string[]) => setErr((e) => ({ ...e, ...Object.fromEntries(k.map((x) => [x, ""])) }));
  const editar = (clave: number, cambio: Partial<Linea>) => {
    setLineas((L) => L.map((l) => (l.clave === clave ? { ...l, ...cambio } : l)));
    limpiar("items");
  };
  const agregar = () => {
    const base = porCodigo.has("INS-01") ? "INS-01" : productos[0].codigo;
    setLineas((L) => [...L, { clave: siguiente.current++, codigo: base, cantidad: "1", descuento: "0" }]);
    limpiar("items");
  };
  const alError = () => setTimeout(() => cuerpo.current?.querySelector(".msg:not(:empty)")?.closest(".tk-sec")?.scrollIntoView({ block: "center" }), 0);

  const enviar = async () => {
    const datos: DatosCotizacionAdm = {
      clienteId: cliente,
      sucursalId: tienda,
      ...(sol ? { solicitudId: sol.folio } : {}),
      titulo,
      ejecutivo,
      items: lineas.map((l) => ({ codigo: l.codigo, cantidad: Number(l.cantidad) || 0, descuento: Number(l.descuento) || 0 })),
      validezDias: validez,
      observaciones,
    };
    const campos = validarCotizacion(datos);
    setErr(campos);
    if (Object.keys(campos).length) return alError();
    setOcupado(true);
    const r = await correr(crearCotizacion(datos));
    setOcupado(false);
    if (!r.ok) {
      setErr(r.campos ?? {});
      return alError();
    }
    toast(`${r.datos.folio} enviada a ${clientes[cliente]?.nombre ?? "el cliente"}`);
    onCreada(r.datos.folio);
  };

  const msg = (k: string) => (<p className="msg" id={"aqN" + k + "Msg"} role={err[k] ? "alert" : undefined}>{err[k] ?? ""}</p>);
  const inp = (k: string) => "input" + (err[k] ? " err" : "");

  return (
    <PanelLateral
      abierto
      onCerrar={onCerrar}
      etiquetaCerrar="Cerrar cotización"
      clase="qd-sheet"
      titulo={sol ? "Cotizar solicitud" : "Nueva cotización"}
      subtitulo={catalogo?.siguienteFolio ? `Folio ${catalogo.siguienteFolio} · el cliente la ve en su portal.` : "El folio se asigna al enviarla · el cliente la ve en su portal."}
      pie={
        sinCatalogo ? (
          <><span className="sp" /><button type="button" className="btn-out" onClick={onCerrar}>Cerrar</button></>
        ) : (
          <><button type="button" className="btn-out" onClick={onCerrar}>Cancelar</button><span className="sp" /><button type="button" className="btn-pri" onClick={enviar} disabled={ocupado}>{ocupado ? "Enviando…" : "Enviar al cliente"}</button></>
        )
      }
    >
      <div className="tk-form" ref={cuerpo}>
        {sol?.solicitud && (
          <div className="cu-state amb" style={{ marginBottom: 14 }}>
            <i />
            <div><b>{clientes[sol.clienteId]?.nombre ?? "El cliente"} pidió: {sol.solicitud.que.join(", ") || sol.titulo}</b><span>{[sol.solicitud.detalle, sol.solicitud.cuando].filter(Boolean).join(" · ")}</span></div>
          </div>
        )}
        {sinCatalogo ? (
          <div className="ms-empty" role="status">
            <b>{!catalogo ? "No pudimos cargar el catálogo" : !productos.length ? "No hay productos en el catálogo" : "No hay ejecutivos disponibles"}</b>
            {!catalogo
              ? "Cierra e inténtalo de nuevo en un momento."
              : !productos.length
                ? "Para cotizar, primero hay que cargar los productos y sus precios en el catálogo (portal.producto, migración 016)."
                : "Falta una cuenta activa del equipo de Grupo DMC que pueda figurar como ejecutivo."}
          </div>
        ) : (
          <>
            <section className="tk-sec">
              <h3><i>1</i>Para quién</h3>
              <div className="g2">
                <div className="fr">
                  <label htmlFor="aqNCli">Cliente</label>
                  <select className={inp("cliente")} id="aqNCli" value={cliente} disabled={!!sol} autoFocus={!sol} onChange={(e) => { setCliente(e.target.value); setTienda(""); limpiar("cliente", "sucursal"); }} aria-describedby="aqNclienteMsg">
                    <option value="">Elige el cliente</option>
                    {lista.map(([id, c]) => <option key={id} value={id}>{c.nombre}</option>)}
                  </select>
                  {msg("cliente")}
                </div>
                <div className="fr">
                  <label htmlFor="aqNSuc">Tienda</label>
                  <select className={inp("sucursal")} id="aqNSuc" value={tienda} disabled={!cliente} onChange={(e) => { setTienda(e.target.value); limpiar("sucursal"); }} aria-describedby="aqNsucursalMsg">
                    <option value="">{cliente ? `Elige una tienda (${activas(cliente).length})` : "Elige primero el cliente"}</option>
                    {cliente && activas(cliente).map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
                  </select>
                  {msg("sucursal")}
                </div>
              </div>
              <div className="g2">
                <div className="fr">
                  <label htmlFor="aqNTit">Título</label>
                  <input className={inp("titulo")} id="aqNTit" maxLength={80} autoComplete="off" placeholder="Ej.: Reposición de etiquetas" value={titulo} onChange={(e) => { setTitulo(e.target.value); limpiar("titulo"); }} aria-describedby="aqNtituloMsg" />
                  {msg("titulo")}
                </div>
                <div className="fr">
                  <label htmlFor="aqNEj">Ejecutivo</label>
                  <select className={inp("ejecutivo")} id="aqNEj" value={ejecutivo} onChange={(e) => { setEjecutivo(e.target.value); limpiar("ejecutivo"); }} aria-describedby="aqNejecutivoMsg">
                    {ejecutivos.map((e) => <option key={e.correo} value={e.correo}>{e.nombre}</option>)}
                  </select>
                  {msg("ejecutivo")}
                </div>
              </div>
            </section>
            <section className="tk-sec">
              <h3><i>2</i>Ítems<em>Precios netos del catálogo, puedes ajustar el descuento</em></h3>
              {lineas.length ? (
                <>
                  <div className="aq-it aq-ih"><span>Producto o servicio</span><span>Cant.</span><span>Desc. %</span><span>Total neto</span><span /></div>
                  {lineas.map((l, i) => {
                    const x = item(l);
                    return (
                      <div className="aq-it" key={l.clave}>
                        <select className="input" value={l.codigo} aria-label={`Producto ${i + 1}`} onChange={(e) => editar(l.clave, { codigo: e.target.value })}>
                          {productos.map((p) => <option key={p.codigo} value={p.codigo}>{p.codigo} · {p.descripcion} · {clp(p.precio)}{p.servicio ? " (servicio)" : ""}</option>)}
                        </select>
                        <input className="input" inputMode="numeric" maxLength={8} value={l.cantidad} aria-label={`Cantidad ${i + 1}`} onChange={(e) => editar(l.clave, { cantidad: e.target.value.replace(/\D/g, "") })} />
                        <input className="input" inputMode="numeric" maxLength={3} value={l.descuento} aria-label={`Descuento ${i + 1}`} onChange={(e) => editar(l.clave, { descuento: e.target.value.replace(/\D/g, "") })} />
                        <b className="aq-lt">{clp(totales({ items: [x] }).neto)}</b>
                        <button type="button" className="pc-ib" onClick={() => { setLineas((L) => L.filter((y) => y.clave !== l.clave)); limpiar("items"); }} aria-label={`Quitar ítem ${i + 1}`}><IcCerrar /></button>
                      </div>
                    );
                  })}
                </>
              ) : (
                <p className="ed-hint">Agrega los productos o servicios que vas a cotizar.</p>
              )}
              <button type="button" className="btn-out sm" onClick={agregar} autoFocus={!!sol}>+ Agregar ítem</button>
              {msg("items")}
              {lineas.length > 0 && (
                <div className="qd-tot">
                  <div><span>Subtotal neto</span><b>{clp(t.neto)}</b></div>
                  <div><span>IVA 19%</span><b>{clp(t.iva)}</b></div>
                  <div className="g"><span>Total</span><b>{clp(t.total)}</b></div>
                </div>
              )}
            </section>
            <section className="tk-sec">
              <h3><i>3</i>Condiciones</h3>
              <div className="g2">
                <div className="fr">
                  <label htmlFor="aqNVal">Validez</label>
                  <select className="input" id="aqNVal" value={validez} onChange={(e) => setValidez(e.target.value === "30" ? 30 : 15)}>
                    <option value="15">15 días</option>
                    <option value="30">30 días</option>
                  </select>
                  {msg("validez")}
                </div>
                <div />
              </div>
              <div className="fr">
                <label htmlFor="aqNObs">Observaciones</label>
                <textarea className="input" id="aqNObs" maxLength={400} value={observaciones} onChange={(e) => setObservaciones(e.target.value)} />
              </div>
            </section>
          </>
        )}
      </div>
    </PanelLateral>
  );
}
