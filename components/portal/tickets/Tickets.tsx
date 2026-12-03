"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { reportarFalla } from "@/app/actions/portal";
import { Estado, Fila, CampoTelefono } from "@/components/ui/Campos";
import { useHoy } from "@/components/ui/Fechas";
import { Kpis, type DefKpi } from "@/components/ui/Kpis";
import { Lista } from "@/components/ui/Lista";
import { PanelLateral } from "@/components/ui/PanelLateral";
import { Selector } from "@/components/ui/Selector";
import { useToast } from "@/components/ui/Toast";
import type { PrioridadTicket, Ticket } from "@/lib/datos/contratos/modulos";
import { deTexto, MESES_L } from "@/lib/datos/reglas/fechas";
import { claveMall, plural, telDigitos } from "@/lib/datos/reglas/texto";
import { type SucursalMini } from "../comun";
import { folioVisible, tieneFolio } from "../datosSeguros";
import { useEntradaUrl } from "../useEntradaUrl";
import { SYS_TICKETS, tkEst, equipoTxt, SLA, vigente, minutos, dur, plazo, Ext, Tipo, Pri, Resumen, CamposTiposPrioridad } from "./comun";

// Tickets del cliente (prototipo: data-view="tickets"): KPIs, lista de lo
// levantado, resumen en panel lateral y el reporte rápido de fallas. El detalle
// completo, la conversación y los reportes viven en el sistema de tickets.

type K = "vig" | "sin" | "venc" | "conf";

interface Props {
  tickets: Ticket[];
  sucursales: SucursalMini[];
  /** Corte de los datos (prototipo TK_NOW): el plazo se cuenta hasta aquí. */
  ahora: string;
  contactos: Record<string, { nombre: string; telefono: string }>;
  /** ?nueva=<sucursal> (desde «Reportar problema» de Mis sucursales). */
  nuevaInicial: string | null;
  /** ?id=<ticket> (desde Trabajos planificados, la campana o «Mis cambios»). */
  abrirInicial: string | null;
  soloLectura: boolean;
}

export function Tickets({ tickets, sucursales, ahora: ahoraTxt, contactos, nuevaInicial, abrirInicial, soloLectura }: Props) {
  const hoy = useHoy();
  const ahora = useMemo(() => deTexto(ahoraTxt), [ahoraTxt]);
  const suc = useMemo(() => new Map(sucursales.map((s) => [s.id, s])), [sucursales]);
  const [k, setK] = useState<K>("vig");
  const [abierto, setAbierto] = useState<string | null>(abrirInicial && tickets.some((t) => t.id === abrirInicial) ? abrirInicial : null);
  // n: cada apertura monta un formulario nuevo (otra tienda desde ?nueva= con el formulario abierto).
  const [nueva, setNueva] = useState<{ sucursal: string; n: number } | null>(nuevaInicial && !soloLectura ? { sucursal: suc.get(nuevaInicial)?.activa ? nuevaInicial : "", n: 0 } : null);
  const abrirNueva = (sucursal: string) => setNueva((x) => ({ sucursal, n: (x?.n ?? 0) + 1 }));

  // La campana, «Mis cambios» o Mis sucursales navegan a ?id= / ?nueva= estando ya en la ruta.
  useEntradaUrl(["id", "nueva"], ({ id, nueva: nv }) => {
    if (id && tickets.some((t) => t.id === id)) {
      setNueva(null);
      setK("vig");
      setAbierto(id);
    } else if (nv && !soloLectura) abrirNueva(suc.get(nv)?.activa ? nv : "");
  });
  // Los parámetros de entrada se consumen y se quitan de la URL sin volver a pedir la página.
  useEffect(() => {
    const u = new URL(window.location.href);
    if (!u.searchParams.has("id") && !u.searchParams.has("nueva")) return;
    u.searchParams.delete("id");
    u.searchParams.delete("nueva");
    window.history.replaceState(window.history.state, "", u.pathname + u.search);
  });

  const KK: { k: K; l: string; c: string; f: (t: Ticket) => boolean; sub: (L: Ticket[]) => string }[] = [
    { k: "vig", l: "Vigentes", c: "var(--purple)", f: vigente, sub: (L) => { const s = new Set(L.map((t) => t.sucursalId)).size; return `en ${s} ${plural(s, "tienda", "tiendas")}`; } },
    { k: "sin", l: "Esperan técnico", c: "var(--amber-bar)", f: (t) => t.estado === "ingresado", sub: () => "Recién ingresados" },
    { k: "venc", l: "Fuera de plazo", c: "var(--red)", f: (t) => vigente(t) && minutos(deTexto(t.creado), ahora) > SLA, sub: () => "Más de 48 h sin resolver" },
    { k: "conf", l: "Por confirmar", c: "var(--green)", f: (t) => t.estado === "resuelto", sub: () => "Resueltos: confirma la solución" },
  ];
  const kpis: DefKpi[] = KK.map((x) => {
    const L = tickets.filter(x.f);
    return { clave: x.k, etiqueta: x.l, color: x.c, valor: L.length.toLocaleString("es-CL"), sub: x.sub(L), alerta: x.k === "venc" && L.length > 0 };
  });
  const kf = KK.find((x) => x.k === k)!;
  const filas = tickets.filter(kf.f).sort((a, b) => b.creado.localeCompare(a.creado));

  const mes = tickets.filter((t) => t.creado && t.resuelto && deTexto(t.resuelto).getMonth() === hoy.getMonth() && deTexto(t.resuelto).getFullYear() === hoy.getFullYear());
  const aTiempo = mes.filter((t) => minutos(deTexto(t.creado), deTexto(t.resuelto!)) <= SLA).length;
  const prom = mes.length ? mes.reduce((a, t) => a + minutos(deTexto(t.creado), deTexto(t.resuelto!)), 0) / mes.length : 0;
  const lead = `${tickets.length.toLocaleString("es-CL")} ${plural(tickets.length, "ticket registrado", "tickets registrados")} · ${mes.length} ${plural(mes.length, "resuelto", "resueltos")} en ${MESES_L[hoy.getMonth()]}${mes.length ? `, ${Math.round((aTiempo / mes.length) * 100)}% dentro de 48 h y en ${dur(prom)} promedio` : ""}.`;

  const nombre = (t: Ticket) => suc.get(t.sucursalId)?.nombre ?? "Tienda";
  /** Última actividad: el movimiento más reciente con fecha o el ingreso; null si no hay ninguna fecha. */
  const ult = (t: Ticket) => {
    const f = [...t.movimientos].reverse().find((m) => m.fecha)?.fecha || t.creado;
    return f ? deTexto(f) : null;
  };
  const t = abierto ? tickets.find((x) => x.id === abierto) ?? null : null;

  return (
    <main className="pc-main">
      <div className="ms-head">
        <div>
          <h2 className="ms-title">Tickets</h2>
          <p className="pc-sub ms-lead">{lead}</p>
        </div>
        <div className="ed-hb">
          <a className="btn-out ms-btn" href={SYS_TICKETS} target="_blank" rel="noopener">
            Abrir sistema de tickets
            <Ext />
          </a>
          {!soloLectura && (
            <button type="button" className="btn-pri ms-btn" onClick={() => abrirNueva("")}>
              + Reportar falla
            </button>
          )}
        </div>
      </div>

      <Kpis kpis={kpis} activo={k} onElegir={(c) => setK((c as K | null) ?? "vig")} etiqueta="Resumen de tickets" clase="tk-kpis" />

      <section className="card" style={{ marginTop: 16 }}>
        <div className="tk-lh">
          <h2 className="pc-h2">{k === "vig" ? "Lo que está levantado" : kf.l}</h2>
          <span className="ms-count">
            {filas.length} {plural(filas.length, "ticket", "tickets")}
          </span>
        </div>
        {!filas.length ? (
          <div className="ms-empty">
            <b>{k === "vig" ? "No tienes tickets abiertos" : "No hay tickets aquí"}</b>
            {k !== "vig" ? "Prueba con otro indicador." : soloLectura ? "Cuando una tienda reporte una falla, aparecerá aquí." : "Si algo falla en una tienda, usa «Reportar falla»."}
          </div>
        ) : (
          <Lista
            filas={filas}
            clave={(x) => x.id}
            onAbrir={(x) => setAbierto(x.id)}
            etiquetaFila={(x) => `Ver resumen de ${folioVisible(x.id)}`}
            claseTabla="tk-tbl"
            encabezadoFlecha="Ver resumen"
            columnas={[
              { encabezado: "Ticket", celda: (x) => (<><b className="tk-id">{folioVisible(x.id)}</b><Tipo t={x} /></>) },
              { encabezado: "Tienda y equipo", celda: (x) => (<><b>{nombre(x)}</b><small>{equipoTxt(x)}</small></>) },
              { encabezado: "Prioridad", celda: (x) => <Pri k={x.prioridad} /> },
              { encabezado: "Plazo", celda: (x) => { const p = plazo(x, ahora); return <span className={"tk-sla " + p.c}>{p.txt}</span>; } },
              { encabezado: "Estado", celda: (x) => { const e = tkEst(x.estado), u = ult(x); return (<><Estado tono={e[0]}>{e[1]}</Estado>{u && <small>Act. hace {dur(minutos(u, ahora))}</small>}</>); } },
            ]}
            tarjeta={(x) => {
              const p = plazo(x, ahora);
              const e = tkEst(x.estado);
              return (
                <>
                  <div className="ms-cd-h">
                    <div>
                      <b>{folioVisible(x.id)}</b>
                      <small>{nombre(x)}</small>
                    </div>
                    <Estado tono={e[0]}>{e[1]}</Estado>
                  </div>
                  <div className="tk-cdm">
                    <Tipo t={x} />
                    <Pri k={x.prioridad} />
                    <span className={"tk-sla " + p.c}>{p.txt}</span>
                  </div>
                </>
              );
            }}
          />
        )}
      </section>

      <section className="card tk-more">
        <div>
          <b>¿Necesitas más detalle?</b>
          <span>El historial completo, la conversación con DMC, los informes mensuales y los reportes por tienda están en el sistema de tickets.</span>
        </div>
        <a className="btn-out ms-btn" href={SYS_TICKETS + "/reportes"} target="_blank" rel="noopener">
          Ver reportes
          <Ext />
        </a>
      </section>

      <PanelLateral
        abierto={!!t && !nueva}
        onCerrar={() => setAbierto(null)}
        etiquetaCerrar="Cerrar resumen"
        titulo={t ? (<>{folioVisible(t.id)}<Estado tono={tkEst(t.estado)[0]}>{tkEst(t.estado)[1]}</Estado></>) : ""}
        subtitulo={t ? `Resumen del ticket · ${nombre(t)}` : ""}
        pie={t && (
          <>
            <button type="button" className="btn-out" onClick={() => setAbierto(null)}>Cerrar</button>
            <span className="sp" />
            <a className="btn-pri" href={tieneFolio(t.id) ? `${SYS_TICKETS}/tickets/${encodeURIComponent(t.id)}` : SYS_TICKETS} target="_blank" rel="noopener">
              {tieneFolio(t.id) ? "Ver ticket completo" : "Abrir sistema de tickets"}
              <Ext />
            </a>
          </>
        )}
      >
        {t && <Resumen t={t} s={suc.get(t.sucursalId)} ahora={ahora} />}
      </PanelLateral>

      {nueva && (
        <ReporteRapido
          key={nueva.n}
          inicial={nueva.sucursal}
          sucursales={sucursales}
          contactos={contactos}
          onCerrar={() => setNueva(null)}
          onCreado={(id) => {
            setNueva(null);
            setK("vig");
            setAbierto(id);
          }}
        />
      )}
    </main>
  );
}

// ── Reportar falla (formulario rápido) ──────────────────────────────────────
function ReporteRapido({ inicial, sucursales, contactos, onCerrar, onCreado }: { inicial: string; sucursales: SucursalMini[]; contactos: Props["contactos"]; onCerrar: () => void; onCreado: (id: string) => void }) {
  const toast = useToast();
  const activas = sucursales.filter((s) => s.activa);
  const regiones = [...new Set(activas.map((s) => s.region))].sort((a, b) => a.localeCompare(b, "es"));
  const malls = [...new Map(activas.filter((s) => s.mall).map((s) => [claveMall(s.mall!), s.mall!])).entries()].sort((a, b) => a[1].localeCompare(b[1], "es"));
  const sug = inicial ? contactos[inicial] : undefined;
  const [zona, setZona] = useState("");
  const [mall, setMall] = useState("");
  const [sucursal, setSucursal] = useState(inicial);
  const [tipos, setTipos] = useState<string[]>([]);
  const [pri, setPri] = useState<PrioridadTicket>("media");
  const [desc, setDesc] = useState("");
  const [cont, setCont] = useState(sug?.nombre ?? "");
  const [tel, setTel] = useState(sug?.telefono ?? "");
  const [archivos, setArchivos] = useState<File[]>([]);
  const [err, setErr] = useState<Record<string, string>>({});
  const [enviando, setEnviando] = useState(false);
  const cuerpo = useRef<HTMLDivElement>(null);
  const filtrar = (z: string, m: string) => activas.filter((s) => (!z || s.region === z) && (!m || (s.mall && claveMall(s.mall) === m))).sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  const opciones = filtrar(zona, mall);

  useEffect(() => {
    if (inicial) setTimeout(() => cuerpo.current?.closest(".vs-sheet")?.querySelector<HTMLElement>(".tk-tipos button")?.focus(), 30);
    else setTimeout(() => document.getElementById("tkSuc")?.focus(), 30);
  }, [inicial]);

  // Si la tienda tiene jefe de tienda, se sugiere como contacto cuando aún no hay uno (prototipo: tkContacto).
  const sugerirContacto = (v: string) => {
    const c = v ? contactos[v] : undefined;
    if (c && !cont.trim()) {
      setCont(c.nombre);
      if (c.telefono && !tel) setTel(c.telefono);
    }
  };
  const elegirSucursal = (v: string) => {
    setSucursal(v);
    setErr((e) => ({ ...e, sucursal: "" }));
    sugerirContacto(v);
  };
  // Zona o mall nuevos: la tienda elegida sigue solo si está en la lista nueva (prototipo: tkSucOpts).
  const cambiarFiltro = (z: string, m: string) => {
    setZona(z);
    setMall(m);
    const sigue = !!sucursal && filtrar(z, m).some((s) => s.id === sucursal);
    if (!sigue) setSucursal("");
    sugerirContacto(sigue ? sucursal : "");
  };
  const archivosNuevos = (lista: FileList | null) => {
    const nuevos = [...(lista ?? [])];
    const malos = nuevos.filter((f) => !/^(image|video)\//.test(f.type) || f.size > 20 * 1048576);
    const todos = [...archivos, ...nuevos.filter((f) => !malos.includes(f))].slice(0, 5);
    setArchivos(todos);
    setErr((e) => ({ ...e, archivos: malos.length ? "Solo fotos o videos de hasta 20 MB." : todos.length === 5 ? "Máximo 5 archivos." : "" }));
  };
  const enviar = async () => {
    const e: Record<string, string> = {};
    if (!sucursal || !opciones.some((s) => s.id === sucursal)) e.sucursal = "Elige la tienda.";
    if (!tipos.length) e.tipos = "Marca al menos un tipo de falla.";
    if (desc.trim().length < 10) e.descripcion = "Cuéntanos un poco más (mínimo 10 caracteres).";
    if (cont.trim().length < 3) e.contacto = "Escribe quién recibe al técnico.";
    if (!/^\d{9}$/.test(telDigitos(tel))) e.telefono = "Debe tener 9 dígitos, por ejemplo 9 1234 5678.";
    setErr(e);
    if (Object.keys(e).length) {
      setTimeout(() => cuerpo.current?.querySelector(".msg:not(:empty)")?.closest(".fr, .tk-sec")?.scrollIntoView({ block: "center" }), 0);
      return;
    }
    setEnviando(true);
    const r = await reportarFalla({ sucursal, tipos, prioridad: pri, descripcion: desc, contacto: cont, telefono: tel, adjuntos: archivos.length });
    setEnviando(false);
    if (!r.ok) {
      setErr(r.campos ?? {});
      toast(r.error);
      return;
    }
    toast(`Solicitud enviada: ${r.datos.id}. Un técnico de DMC la tomará.`);
    onCreado(r.datos.id);
  };
  const m = (k: string) => (
    <p className="msg" id={"tk" + k + "Msg"} role={err[k] ? "alert" : undefined}>
      {err[k] ?? ""}
    </p>
  );
  return (
    <PanelLateral
      abierto
      onCerrar={onCerrar}
      etiquetaCerrar="Cerrar reporte"
      titulo="Reportar falla"
      subtitulo="Cuéntanos qué pasa y un técnico de DMC lo toma."
      pie={
        <>
          <button type="button" className="btn-out" onClick={onCerrar}>Cancelar</button>
          <span className="sp" />
          <button type="button" className="btn-pri" onClick={enviar} disabled={enviando}>
            {enviando ? "Enviando…" : "Enviar solicitud"}
          </button>
        </>
      }
    >
      <div className="tk-form" ref={cuerpo}>
        <section className="tk-sec">
          <h3><i>1</i>Dónde<em>Zona y mall ayudan a encontrar la tienda</em></h3>
          <div className="g2">
            <div className="fr">
              <label htmlFor="tkZona">Zona</label>
              <Selector className="input" id="tkZona" etiqueta="Zona" valor={zona} onCambio={(v) => cambiarFiltro(v, mall)} placeholder="Todas las zonas" opciones={[{ valor: "", texto: "Todas las zonas" }, ...regiones.map((x) => ({ valor: x, texto: x }))]} />
            </div>
            <div className="fr">
              <label htmlFor="tkMall">Mall</label>
              <Selector className="input" id="tkMall" etiqueta="Mall" valor={mall} onCambio={(v) => cambiarFiltro(zona, v)} placeholder="Todos los malls" opciones={[{ valor: "", texto: "Todos los malls" }, ...malls.map(([k, l]) => ({ valor: k, texto: l }))]} />
            </div>
          </div>
          <div className="fr">
            <label htmlFor="tkSuc">Tienda</label>
            <Selector className={"input" + (err.sucursal ? " err" : "")} id="tkSuc" etiqueta="Tienda" invalido={!!err.sucursal} valor={sucursal} onCambio={elegirSucursal} describedBy="tksucursalMsg" placeholder={`Elige una tienda (${opciones.length})`} opciones={[{ valor: "", texto: `Elige una tienda (${opciones.length})` }, ...opciones.map((s) => ({ valor: s.id, texto: s.nombre }))]} />
            {m("sucursal")}
          </div>
        </section>
        <section className="tk-sec">
          <h3><i>2</i>Qué pasa</h3>
          <CamposTiposPrioridad
            tipos={tipos}
            onTipos={(x) => {
              setTipos(x);
              setErr((e) => ({ ...e, tipos: "" }));
            }}
            errorTipos={err.tipos}
            prioridad={pri}
            onPrioridad={setPri}
          />
          <div className="fr">
            <label htmlFor="tkDesc">Descripción</label>
            <textarea className={"input" + (err.descripcion ? " err" : "")} id="tkDesc" maxLength={600} placeholder="Qué ves, desde cuándo y en qué acceso de la tienda" value={desc} onChange={(e) => { setDesc(e.target.value); setErr((x) => ({ ...x, descripcion: "" })); }} aria-describedby="tkdescripcionMsg" />
            <p className="ed-hint">{desc.length}/600 · No escribas claves ni contraseñas: se ocultan.</p>
            {m("descripcion")}
          </div>
        </section>
        <section className="tk-sec">
          <h3><i>3</i>Contacto en tienda</h3>
          <div className="g2">
            <div className="fr">
              <label htmlFor="tkCont">Nombre</label>
              <input className={"input" + (err.contacto ? " err" : "")} id="tkCont" maxLength={80} autoComplete="off" value={cont} onChange={(e) => { setCont(e.target.value); setErr((x) => ({ ...x, contacto: "" })); }} aria-describedby="tkcontactoMsg" />
              {m("contacto")}
            </div>
            <Fila etiqueta="Teléfono" htmlFor="tktelefono" error={err.telefono}>
              <CampoTelefono id="tktelefono" valor={tel} onCambio={(v) => { setTel(v); setErr((x) => ({ ...x, telefono: "" })); }} error={err.telefono} />
            </Fila>
          </div>
        </section>
        <section className="tk-sec">
          <h3><i>4</i>Fotos o video<em>Opcional</em></h3>
          <label className="tk-drop">
            <input type="file" accept="image/*,video/*" multiple hidden onChange={(e) => { archivosNuevos(e.target.files); e.target.value = ""; }} />
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z" /><circle cx="12" cy="13" r="3" /></svg>
            <span>Adjuntar archivos</span>
            <small>Hasta 5 archivos de 20 MB</small>
          </label>
          <ul className="tk-files">
            {archivos.map((f, i) => (
              <li key={i}>
                <span>{f.name}</span>
                <small>{(f.size / 1048576).toLocaleString("es-CL", { maximumFractionDigits: 1, minimumFractionDigits: 1 })} MB</small>
                <button type="button" aria-label={`Quitar ${f.name}`} onClick={() => { setArchivos((x) => x.filter((_, j) => j !== i)); setErr((x) => ({ ...x, archivos: "" })); }}>
                  ×
                </button>
              </li>
            ))}
          </ul>
          {m("archivos")}
        </section>
      </div>
    </PanelLateral>
  );
}
