"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import type { EstadoSucursal, Garantia } from "@/lib/datos/contratos/modulos";
import { deTexto, DIA_MS, fechaLarga } from "@/lib/datos/reglas/fechas";
import { iniciales, normalizar, plural } from "@/lib/datos/reglas/texto";
import { Donut, GraficoMeses, type Segmento } from "./Graficos";

// Dashboard del cliente (prototipo: renderHead, renderAtt, renderKpis,
// renderLine, renderDonut, renderGarantia, renderChips y renderSucs). Los datos
// llegan ya filtrados por cliente y alcance desde el servidor; aquí solo se
// calculan los resúmenes y se manejan los filtros de la tabla.

export interface SucursalDash {
  id: string;
  nombre: string;
  marca: string;
  comuna: string;
  estado: EstadoSucursal;
  tickets: number;
  alta: number;
}

interface Props {
  hoy: string;
  saludo: string;
  cliente: { nombre: string; razonSocial: string; rut: string; logo: string | null; marcas: string[] } | null;
  sucursales: SucursalDash[];
  visitas: { fecha: string; sucursalId: string }[];
  garantia: Garantia | null;
  /** Permisos de la cuenta: sin ellos, el elemento se muestra pero no lleva a la sección. */
  puede: { sucursales: boolean; tickets: boolean };
}

type Periodo = "semana" | "mes" | "anio";
type Orden = "nombre" | "comuna" | "tickets";

const VISIBLES = 5;
const PALETA = ["#6a4ce2", "#00b894", "#f47230", "#257de0", "#ee7fac", "#f2a600", "#008a17"];
const OTRO = "#8E8696";
const EST: Record<EstadoSucursal, [string, string]> = { operativa: ["ok", "Operativa"], observaciones: ["obs", "Con observaciones"], inactiva: ["off", "Inactiva"] };

const IcSuc = () => (<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 9 4.5 4h15L21 9" /><path d="M4 9v11h16V9" /><path d="M3 9h18" /><path d="M10 20v-5h4v5" /></svg>);
const IcTic = () => (<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 8a2 2 0 0 0 0 4v4a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1v-4a2 2 0 0 1 0-4V5a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1z" transform="translate(0 1)" /><path d="M14 5v14" strokeDasharray="2 2" /></svg>);
const IcGar = ({ tam = 14 }: { tam?: number }) => (<svg width={tam} height={tam} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10" /><path d="m9 12 2 2 4-4" /></svg>);
const IcVis = () => (<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0" /><circle cx="12" cy="10" r="3" /></svg>);
const IcIr = () => (<svg className="pc-go" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>);
const IcOrden = () => (<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M5 1 8 4H2zM5 9 2 6h6z" fill="currentColor" /></svg>);

/** «Puma · Mall Plaza Norte» → «Mall Plaza Norte» (prototipo: splitName). */
function nombreLocal(nombre: string, marcas: string[]): string {
  const i = nombre.indexOf(" · ");
  if (i > -1) return nombre.slice(i + 3);
  const m = marcas.find((x) => nombre.startsWith(x + " "));
  return m ? nombre.slice(m.length + 1) : nombre;
}

export function Dashboard({ hoy: hoyTxt, saludo, cliente, sucursales, visitas, garantia, puede }: Props) {
  const router = useRouter();
  const hoy = useMemo(() => deTexto(hoyTxt), [hoyTxt]);
  const anio = hoy.getFullYear();
  const mesActual = hoy.getMonth();
  const marcasCli = useMemo(() => [...new Set([...(cliente?.marcas ?? []), ...sucursales.map((s) => s.marca)])], [cliente, sucursales]);
  const local = (s: SucursalDash) => nombreLocal(s.nombre, marcasCli);

  const [periodo, setPeriodo] = useState<Periodo>("mes");
  const [marca, setMarca] = useState("");
  const [q, setQ] = useState("");
  const [orden, setOrden] = useState<Orden>("nombre");
  const [dir, setDir] = useState(1);
  const [todas, setTodas] = useState(false);
  const refGar = useRef<HTMLElement>(null);
  const refSucs = useRef<HTMLElement>(null);

  // ── Resúmenes ──
  const tk = sucursales.reduce((a, s) => a + s.tickets, 0);
  const alta = sucursales.reduce((a, s) => a + s.alta, 0);
  const obs = sucursales.filter((s) => s.estado === "observaciones").length;
  const operativas = sucursales.filter((s) => s.estado === "operativa").length;
  const nMarcas = new Set(sucursales.map((s) => s.marca)).size;
  const finGar = garantia ? deTexto(garantia.fin) : null;
  const diasGar = finGar ? Math.ceil((+finGar - +hoy) / DIA_MS) : null;
  const venc = diasGar != null && diasGar >= 0 && diasGar <= 60 ? diasGar : 0;

  const delAnio = useMemo(() => visitas.filter((v) => deTexto(v.fecha).getFullYear() === anio), [visitas, anio]);
  const porMes = useMemo(() => {
    const m = Array<number>(12).fill(0);
    for (const v of delAnio) m[deTexto(v.fecha).getMonth()]++;
    return m;
  }, [delAnio]);
  const visitasPeriodo = (p: Periodo) => {
    if (p === "anio") return delAnio.length;
    const desde = +hoy - ((p === "semana" ? 7 : 30) - 1) * DIA_MS;
    return visitas.filter((v) => +deTexto(v.fecha) >= desde && +deTexto(v.fecha) <= +hoy).length;
  };
  const PER_TXT: Record<Periodo, string> = { semana: "últimos 7 días", mes: "últimos 30 días", anio: "en " + anio };

  // ── Visitas por sucursal (donut) ──
  const { segmentos, visitadas } = useMemo(() => {
    const cnt = new Map<string, number>();
    for (const v of delAnio) cnt.set(v.sucursalId, (cnt.get(v.sucursalId) ?? 0) + 1);
    const porId = new Map(sucursales.map((s) => [s.id, s]));
    const nombre = (id: string) => { const s = porId.get(id); return s ? nombreLocal(s.nombre, marcasCli) : id; };
    const orden = [...cnt].sort((a, b) => b[1] - a[1] || nombre(a[0]).localeCompare(nombre(b[0]), "es"));
    const top = orden.slice(0, PALETA.length);
    const resto = orden.slice(PALETA.length);
    const restoN = resto.reduce((a, r) => a + r[1], 0);
    const segs: Segmento[] = top.map(([id, n], i) => ({ id, n, color: PALETA[i], nombre: nombre(id), titulo: porId.get(id)?.nombre ?? id }));
    if (restoN) segs.push({ id: null, n: restoN, color: OTRO, nombre: "Otras", extra: `${resto.length} ${plural(resto.length, "sucursal", "sucursales")}` });
    return { segmentos: segs, visitadas: cnt.size };
  }, [delAnio, sucursales, marcasCli]);

  // ── Navegación de los elementos (prototipo: go) ──
  const bajar = (el: HTMLElement | null, block: ScrollLogicalPosition) => el?.scrollIntoView({ behavior: "smooth", block });
  const ir = (donde: "ms" | "ms-obs" | "tickets" | "garantia") => {
    if (donde === "garantia") bajar(refGar.current, "center");
    else if (donde === "tickets") router.push("/portal/tickets");
    else if (donde === "ms") router.push("/portal/sucursales");
    else router.push("/portal/sucursales?k=observaciones");
  };
  const elegirSucursal = (id: string) => {
    const s = sucursales.find((x) => x.id === id);
    if (!s) return;
    setQ(local(s));
    setMarca("");
    bajar(refSucs.current, "start");
  };

  // ── Requiere atención ──
  const atencion: { c: string; t: string; s: string; go: "tickets" | "garantia" | "ms-obs"; puede: boolean }[] = [];
  if (alta) atencion.push({ c: "red", t: `${alta} ${plural(alta, "ticket de prioridad alta", "tickets de prioridad alta")}`, s: "Revisa el detalle y el técnico asignado", go: "tickets", puede: puede.tickets });
  if (tk - alta > 0) atencion.push({ c: "amber", t: `${tk - alta} ${plural(tk - alta, "ticket abierto", "tickets abiertos")}`, s: "En gestión por Grupo DMC", go: "tickets", puede: puede.tickets });
  if (venc) atencion.push({ c: "amber", t: "Garantía por vencer", s: `Vence en ${venc} ${plural(venc, "día", "días")}`, go: "garantia", puede: true });
  if (obs) atencion.push({ c: "amber", t: `${obs} ${plural(obs, "sucursal con observaciones", "sucursales con observaciones")}`, s: "Revisa el detalle en Mis sucursales", go: "ms-obs", puede: puede.sucursales });

  // ── Tabla de sucursales ──
  const marcas = [...new Set(sucursales.map((s) => s.marca))].sort((a, b) => a.localeCompare(b, "es"));
  const qn = normalizar(q.trim());
  const filas = sucursales
    .filter((s) => (!marca || s.marca === marca) && (!qn || normalizar(s.nombre + " " + s.comuna).includes(qn)))
    .sort((a, b) => {
      const porNombre = local(a).localeCompare(local(b), "es");
      const r = orden === "tickets" ? a.tickets - b.tickets : orden === "nombre" ? local(a).localeCompare(local(b), "es", { sensitivity: "base" }) : a.comuna.localeCompare(b.comuna, "es", { sensitivity: "base" });
      return (r || porNombre) * dir;
    });
  const visibles = todas || qn ? filas : filas.slice(0, VISIBLES);
  const resto = filas.length - VISIBLES;
  const ordenarPor = (k: Orden) => {
    setDir(orden === k ? -dir : k === "tickets" ? -1 : 1);
    setOrden(k);
  };
  const valorOrden = `${orden}:${dir}`;
  const ariaSort = (k: Orden) => (orden === k ? (dir > 0 ? "ascending" : "descending") : undefined);

  const kpiSuc = (
    <>
      {puede.sucursales && <IcIr />}
      <div className="pc-k-l"><span><IcSuc />Sucursales</span></div>
      <div className="pc-k-n">{sucursales.length}</div>
      <div className="pc-k-s">{operativas} operativas · {nMarcas} {plural(nMarcas, "marca", "marcas")}</div>
    </>
  );
  const kpiTk = (
    <>
      {puede.tickets && <IcIr />}
      <div className="pc-k-l"><span><IcTic />Tickets abiertos</span></div>
      <div className="pc-k-n">{tk}</div>
      <div className="pc-k-s">{alta ? `${alta} de prioridad alta` : "Ninguno de prioridad alta"}</div>
    </>
  );

  return (
    <main className="pc-main">
      {/* Identidad del cliente + lo que requiere atención */}
      <section className="card pc-id" aria-label="Cliente">
        <div className="pc-who">
          <div className="pc-logo">
            {/* eslint-disable-next-line @next/next/no-img-element -- logo subido por el cliente (data URL o ruta autenticada) */}
            {cliente?.logo ? <img src={cliente.logo} alt={`Logo de ${cliente.nombre}`} /> : iniciales(cliente?.nombre ?? "").slice(0, 2)}
          </div>
          <div style={{ minWidth: 0 }}>
            <div className="pc-hi">Hola, {saludo}</div>
            <h2 className="pc-name">{cliente?.nombre}</h2>
            <div className="pc-legal">
              <b>{cliente?.razonSocial}</b>
              <span className="pc-pill"><span>RUT</span><b>{cliente?.rut}</b></span>
            </div>
          </div>
        </div>
        <div className="pc-att">
          <h3 className="pc-att-t">Requiere atención</h3>
          {atencion.length ? (
            <ul>
              {atencion.map((i) => {
                const cuerpo = (
                  <>
                    <span className={`pc-dot ${i.c}`} />
                    <span className="pc-ok" style={{ display: "block" }}><b>{i.t}</b><span>{i.s}</span></span>
                  </>
                );
                return (
                  <li key={i.t}>
                    {i.puede ? <button type="button" onClick={() => ir(i.go)}>{cuerpo}</button> : <div className="pc-att-i">{cuerpo}</div>}
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="pc-ok"><span className="pc-dot" /><div><b>Todo en orden</b><span>No hay tickets abiertos ni garantías por vencer.</span></div></div>
          )}
        </div>
      </section>

      {/* Indicadores */}
      <section className="card pc-kpis" aria-label="Indicadores">
        {puede.sucursales ? <button type="button" className="pc-k" onClick={() => ir("ms")}>{kpiSuc}</button> : <div className="pc-k">{kpiSuc}</div>}
        {puede.tickets ? <button type="button" className="pc-k" onClick={() => ir("tickets")}>{kpiTk}</button> : <div className="pc-k">{kpiTk}</div>}
        <button type="button" className="pc-k" onClick={() => ir("garantia")}>
          <IcIr />
          <div className="pc-k-l"><span><IcGar />Garantías por vencer</span></div>
          <div className="pc-k-n">{venc ? 1 : 0}</div>
          <div className="pc-k-s">{finGar ? `Plan vigente hasta ${fechaLarga(finGar)}` : "Sin plan de garantía registrado"}</div>
        </button>
        <div className="pc-k">
          <div className="pc-k-l">
            <span><IcVis />Visitas</span>
            <span className="pc-seg" role="group" aria-label="Periodo">
              {(["semana", "mes", "anio"] as Periodo[]).map((p) => (
                <button key={p} type="button" aria-pressed={periodo === p} onClick={() => setPeriodo(p)}>{{ semana: "Semana", mes: "Mes", anio: "Año" }[p]}</button>
              ))}
            </span>
          </div>
          <div className="pc-k-n">{visitasPeriodo(periodo)}</div>
          <div className="pc-k-s">{PER_TXT[periodo]}</div>
        </div>
      </section>

      <div className="pc-row">
        <GraficoMeses porMes={porMes} mesActual={mesActual} anio={anio} />
        <Donut segmentos={segmentos} total={delAnio.length} anio={anio} badge={`${visitadas} de ${sucursales.length} visitadas`} onElegir={elegirSucursal} />
      </div>

      {/* Garantía */}
      <section className="card pc-gar" ref={refGar} aria-label="Plan de garantía">
        {garantia && finGar ? (
          <TarjetaGarantia garantia={garantia} fin={finGar} hoy={hoy} total={sucursales.length} />
        ) : (
          <>
            <div className="ic"><IcGar tam={14} /></div>
            <div className="pc-gar-t"><b>Plan de garantía</b><span>Sin plan de garantía registrado. Cuando esté activo verás aquí su vigencia y cobertura.</span></div>
            <span className="pc-gar-d">Hoy, {fechaLarga(hoy)}</span>
          </>
        )}
      </section>

      {/* Sucursales */}
      <section className="card pc-sucs" ref={refSucs} aria-labelledby="sT">
        <div className="pc-s-h">
          <h2 className="pc-h2" id="sT">Sucursales</h2>
          <div className="pc-s-tools">
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {[["", "Todas", sucursales.length] as const, ...marcas.map((m) => [m, m, sucursales.filter((s) => s.marca === m).length] as const)].map(([v, l, n]) => (
                <button key={v || "todas"} type="button" className="pc-chip" aria-pressed={marca === v} onClick={() => { setMarca(v); setTodas(false); }}>
                  {l}<span>{n}</span>
                </button>
              ))}
            </div>
            <label className="pc-search">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
              <input type="search" placeholder="Buscar sucursal o comuna" aria-label="Buscar sucursal o comuna" value={q} onChange={(e) => setQ(e.target.value)} />
            </label>
            <select
              className="pc-sort"
              aria-label="Ordenar sucursales"
              value={["nombre:1", "nombre:-1", "comuna:1", "tickets:-1"].includes(valorOrden) ? valorOrden : undefined}
              onChange={(e) => { const [k, d] = e.target.value.split(":"); setOrden(k as Orden); setDir(Number(d)); }}
            >
              <option value="nombre:1">Sucursal A–Z</option>
              <option value="nombre:-1">Sucursal Z–A</option>
              <option value="comuna:1">Comuna A–Z</option>
              <option value="tickets:-1">Más tickets primero</option>
            </select>
          </div>
        </div>
        <table className="pc-tbl">
          <thead>
            <tr>
              <th aria-sort={ariaSort("nombre")}><button type="button" onClick={() => ordenarPor("nombre")}>Sucursal<IcOrden /></button></th>
              <th>Marca</th>
              <th aria-sort={ariaSort("comuna")}><button type="button" onClick={() => ordenarPor("comuna")}>Comuna<IcOrden /></button></th>
              <th className="num" aria-sort={ariaSort("tickets")}><button type="button" onClick={() => ordenarPor("tickets")}>Tickets abiertos<IcOrden /></button></th>
              <th>Estado</th>
            </tr>
          </thead>
          <tbody>
            {visibles.length ? (
              visibles.map((s) => {
                const e = EST[s.estado] ?? EST.operativa;
                return (
                  <tr key={s.id}>
                    <td className="pc-sn" title={s.nombre}>{local(s)}<small>{s.comuna}</small></td>
                    <td className="c-m"><span className="pc-tag">{s.marca}</span></td>
                    <td className="c-c">{s.comuna}</td>
                    <td className={"num" + (s.tickets ? " has" : "")}>{s.tickets}</td>
                    <td className="c-e"><span className={`pb-st ${e[0]}`}>{e[1]}</span></td>
                  </tr>
                );
              })
            ) : (
              <tr><td colSpan={5} className="pc-none">No hay sucursales que coincidan con “{q}”.</td></tr>
            )}
          </tbody>
        </table>
        {!qn && resto > 0 && (
          <button type="button" className="pc-more" aria-expanded={todas} onClick={() => setTodas(!todas)}>
            {todas ? "Ver menos" : `Ver ${resto} ${plural(resto, "sucursal más", "sucursales más")}`}
          </button>
        )}
        <div className="pc-s-f">
          <span>Mostrando {visibles.length} de {filas.length}</span>
          {puede.sucursales && <Link href="/portal/sucursales">Ir a Mis sucursales</Link>}
        </div>
      </section>
    </main>
  );
}

function TarjetaGarantia({ garantia, fin, hoy, total }: { garantia: Garantia; fin: Date; hoy: Date; total: number }) {
  const ini = deTexto(garantia.inicio);
  const p = Math.min(100, Math.max(0, ((+hoy - +ini) / (+fin - +ini)) * 100));
  const resto = Math.max(0, Math.ceil((+fin - +hoy) / DIA_MS));
  return (
    <>
      <div className="ic on"><IcGar tam={14} /></div>
      <div className="pc-gar-t"><b>{garantia.nombre}</b><span>{garantia.cobertura} · {garantia.sucursales} de {total} sucursales</span></div>
      <div className="pc-gar-v">
        <div className="pc-prog"><i style={{ width: `${p.toFixed(1)}%` }} /></div>
        <div className="row"><span>{fechaLarga(ini)}</span><span><b style={{ color: "var(--ink)" }}>{resto}</b> {plural(resto, "día restante", "días restantes")}</span><span>{fechaLarga(fin)}</span></div>
      </div>
    </>
  );
}
