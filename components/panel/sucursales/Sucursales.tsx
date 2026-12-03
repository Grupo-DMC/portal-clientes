"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Buscador, Chips, EstadoVacio, MenuFiltros, Orden } from "@/components/ui/Barra";
import { IcDescargar } from "@/components/ui/Iconos";
import { Kpis, type DefKpi } from "@/components/ui/Kpis";
import { Paginacion, paginar } from "@/components/ui/Paginacion";
import { Selector } from "@/components/ui/Selector";
import { useToast } from "@/components/ui/Toast";
import type { SucursalAdm } from "@/lib/datos/contratos/modulos";
import { claveMall, normalizar, plural } from "@/lib/datos/reglas/texto";
import { cmp, descargarCsv, diasDesde, ESTADO_SUC, fechaCorta, fechaDe, SIN_VISITA, useAdmin } from "../comun";
import { AS_CAB, asCsvFilas, ordenarSucursales, TablaSucursales } from "../clientes/FichaCliente";

// Sucursales de todos los clientes (prototipo: data-view="adm-sucursales",
// renderAS): KPIs, buscador por sucursal, cliente, mall o código, filtros
// (cliente, región, comuna, garantía y estado), orden, chips, tabla ↔
// tarjetas, paginación, panel de detalle y crear o editar. Las que llevan más
// de 6 meses sin visita (SIN_VISITA) salen marcadas y tienen su KPI.

const F0 = { k: "", q: "", cli: "", reg: "", com: "", gar: "", est: "", mall: "", orden: "cli:1", pagina: 1, por: 20 };
let memo = { ...F0 };

export function Sucursales({ mallInicial }: { mallInicial: string | null }) {
  const a = useAdmin();
  const router = useRouter();
  const toast = useToast();
  const { sucursales, hoy } = a.datos;
  const [f, setF] = useState(() => (mallInicial ? { ...F0, por: memo.por, mall: mallInicial } : memo));
  useEffect(() => {
    memo = f;
  }, [f]);
  // ?mall= llega desde Malls («Ver sus sucursales»): se aplica y se quita de la URL.
  useEffect(() => {
    if (mallInicial) router.replace("/panel/sucursales", { scroll: false });
  }, [mallInicial, router]);
  const cambia = (x: Partial<typeof F0>, pagina = true) => setF((y) => ({ ...y, ...x, ...(pagina ? { pagina: 1 } : {}) }));

  const sinVis = (s: SucursalAdm) => !fechaDe(s.ultimaVisita) || diasDesde(s.ultimaVisita, hoy) > SIN_VISITA;
  const kpis: (DefKpi & { f: (s: SucursalAdm) => boolean })[] = [
    { clave: "sinpb", etiqueta: "Sin problemas", color: "var(--green)", f: (s) => !s.problemas.length && s.estado !== "inactiva", valor: 0 },
    { clave: "conpb", etiqueta: "Con problemas abiertos", color: "var(--red)", f: (s) => s.problemas.length > 0, valor: 0, alerta: true, sub: `${sucursales.reduce((x, s) => x + s.problemas.length, 0)} problemas en total` },
    { clave: "sinvis", etiqueta: "Sin visita reciente", color: "var(--amber-bar)", f: sinVis, valor: 0, sub: "Más de 6 meses o nunca" },
    { clave: "gar", etiqueta: "Con garantía vigente", color: "var(--purple)", f: (s) => !!s.garantiaHasta && s.garantiaHasta >= hoy, valor: 0, sub: "El resto sin datos de garantía" },
  ];
  kpis.forEach((k) => (k.valor = sucursales.filter(k.f).length));
  kpis[0].sub = `${Math.round((Number(kpis[0].valor) / Math.max(1, sucursales.length)) * 100)}% de las sucursales`;
  const kf = kpis.find((k) => k.clave === f.k);
  const mallF = f.mall ? a.mall(f.mall) : undefined;

  const nombreCli = (id: string) => a.cli(id)?.nombre ?? "";
  const q = normalizar(f.q.trim());
  const filas = ordenarSucursales(
    sucursales.filter(
      (s) =>
        (!kf || kf.f(s)) &&
        (!mallF || (!!s.mall && (s.mallId === mallF.id || claveMall(s.mall) === claveMall(mallF.nombre)))) &&
        (!f.cli || s.clienteId === f.cli) &&
        (!f.reg || s.region === f.reg) &&
        (!f.com || s.comuna === f.com) &&
        (!f.gar || (f.gar === "vig" ? !!s.garantiaHasta && s.garantiaHasta >= hoy : !s.garantiaHasta)) &&
        (!f.est || s.estado === f.est) &&
        (!q || normalizar([s.nombre, s.codigo, s.mall, s.comuna, s.marca, nombreCli(s.clienteId)].join(" ")).includes(q))
    ),
    f.orden,
    nombreCli
  );
  const pg = paginar(filas, f.pagina, f.por);

  const clis = [...new Set(sucursales.map((s) => s.clienteId))].map((id) => a.cli(id)!).filter(Boolean).sort((x, y) => cmp(x.nombre, y.nombre));
  const regs = [...new Set(sucursales.map((s) => s.region))].sort(cmp);
  const coms = [...new Set(sucursales.filter((s) => !f.reg || s.region === f.reg).map((s) => s.comuna))].sort(cmp);
  const nCli = new Set(sucursales.map((s) => s.clienteId)).size;
  const act = sucursales.filter((s) => s.estado !== "inactiva").length;
  const nMalls = new Set(sucursales.filter((s) => s.mallId).map((s) => s.mallId)).size;

  const chips = [
    ...(kf ? [{ clave: "k", texto: kf.etiqueta }] : []),
    ...(mallF ? [{ clave: "mall", texto: "Mall: " + mallF.nombre }] : []),
    ...(f.cli ? [{ clave: "cli", texto: nombreCli(f.cli) }] : []),
    ...(f.reg ? [{ clave: "reg", texto: f.reg }] : []),
    ...(f.com ? [{ clave: "com", texto: f.com }] : []),
    ...(f.gar ? [{ clave: "gar", texto: f.gar === "vig" ? "Garantía vigente" : "Garantía sin datos" }] : []),
    ...(f.est ? [{ clave: "est", texto: ESTADO_SUC[f.est][1] }] : []),
  ];
  const limpiar = () => cambia({ k: "", q: "", cli: "", reg: "", com: "", gar: "", est: "", mall: "" });
  const sel = (id: string, etiqueta: string, valor: string, todos: string, opciones: [string, string][], onCambio: (v: string) => void) => (
    <>
      <label className="ms-fl" htmlFor={id}>{etiqueta}</label>
      <Selector id={id} etiqueta={etiqueta} className={valor ? "on" : undefined} valor={valor} onCambio={onCambio} placeholder={todos} opciones={[{ valor: "", texto: todos }, ...opciones.map(([v, l]) => ({ valor: v, texto: l }))]} />
    </>
  );

  return (
    <main className="pc-main">
      <div className="ms-head">
        <div>
          <h2 className="ms-title">Sucursales</h2>
          <p className="pc-sub ms-lead">{act} {plural(act, "sucursal activa", "sucursales activas")} de {nCli} {plural(nCli, "cliente", "clientes")}, en {nMalls} {plural(nMalls, "mall", "malls")}.</p>
        </div>
        <div className="ed-hb">
          <button type="button" className="btn-out ms-btn" onClick={() => descargarCsv(`sucursales-${fechaCorta(hoy).replace(/\//g, "-")}.csv`, AS_CAB(hoy.slice(0, 4)), asCsvFilas(filas, nombreCli), toast)}>
            <IcDescargar />Exportar CSV
          </button>
          {/* API: GET /admin/sucursales.csv */}
          <button type="button" className="btn-pri ms-btn" onClick={() => a.editarSucursal(null, { clienteId: f.cli || undefined, mallId: f.mall || undefined })}>+ Nueva sucursal</button>
        </div>
      </div>
      <Kpis kpis={kpis} activo={f.k || null} onElegir={(k) => cambia({ k: k ?? "" })} etiqueta="Resumen de sucursales" />
      <section className="card">
        <div className="ms-bar">
          <Buscador valor={f.q} onCambio={(v) => cambia({ q: v })} placeholder="Buscar sucursal, cliente, mall o código" etiqueta="Buscar sucursal" />
          <span className="ms-count">{filas.length} {plural(filas.length, "sucursal", "sucursales")}</span>
          <MenuFiltros cantidad={[f.cli, f.reg, f.com, f.gar, f.est].filter(Boolean).length} etiqueta="Filtros de sucursales" onLimpiar={() => cambia({ cli: "", reg: "", com: "", gar: "", est: "" })}>
            {sel("asCli", "Cliente", f.cli, "Todos los clientes", clis.map((c) => [c.id, c.nombre]), (v) => cambia({ cli: v }))}
            {sel("asReg", "Región", f.reg, "Todas las regiones", regs.map((r) => [r, r]), (v) => cambia({ reg: v, com: coms.includes(f.com) && (!v || sucursales.some((s) => s.region === v && s.comuna === f.com)) ? f.com : "" }))}
            {sel("asCom", "Comuna", f.com, "Todas las comunas", coms.map((c) => [c, c]), (v) => cambia({ com: v }))}
            {sel("asGar", "Garantía", f.gar, "Todas", [["vig", "Vigente"], ["sin", "Sin datos"]], (v) => cambia({ gar: v }))}
            {sel("asEst", "Estado", f.est, "Todos", [["activa", "Activa"], ["observaciones", "Con observaciones"], ["inactiva", "Inactiva"]], (v) => cambia({ est: v }))}
          </MenuFiltros>
          <Orden valor={f.orden} onCambio={(v) => cambia({ orden: v })} opciones={[["cli:1", "Cliente (A–Z)"], ["nombre:1", "Sucursal (A–Z)"], ["prob:-1", "Más problemas"], ["ult:1", "Visita más antigua"], ["ult:-1", "Visita más reciente"], ["vis:-1", "Más visitas"]]} />
        </div>
        <Chips chips={chips} onQuitar={(k) => cambia({ [k]: "" })} onLimpiar={limpiar} />
        {filas.length ? <TablaSucursales filas={pg.visibles} conCliente lista={filas.map((s) => s.id)} /> : sucursales.length ? <EstadoVacio titulo="No hay sucursales con esos criterios" onLimpiar={limpiar} /> : <EstadoVacio titulo="Aún no hay sucursales">Crea la primera con «+ Nueva sucursal».</EstadoVacio>}
        <Paginacion total={filas.length} pagina={pg.pagina} porPagina={f.por} onPagina={(p) => cambia({ pagina: p }, false)} onPorPagina={(n) => cambia({ por: n })} />
      </section>
    </main>
  );
}
