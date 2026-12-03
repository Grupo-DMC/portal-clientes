"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Buscador, Chips, EstadoVacio, MenuFiltros, Orden, Segmentado } from "@/components/ui/Barra";
import { IcDescargar } from "@/components/ui/Iconos";
import { Kpis, type DefKpi } from "@/components/ui/Kpis";
import { Lista } from "@/components/ui/Lista";
import { Paginacion, paginar } from "@/components/ui/Paginacion";
import { Selector } from "@/components/ui/Selector";
import { useToast } from "@/components/ui/Toast";
import type { ClienteAdm } from "@/lib/datos/contratos/modulos";
import { dmy } from "@/lib/datos/reglas/fechas";
import { normalizar, plural } from "@/lib/datos/reglas/texto";
import { AvatarCliente, cmp, descargarCsv, diasDesde, fechaCorta, fechaDe, MarcaPrueba, MenuCliente, PillCliente, SIN_VISITA, UltimaVisita, useAdmin } from "../comun";

// Clientes (prototipo: data-view="adm-clientes", renderCL): KPIs que filtran,
// buscador por nombre, razón social o RUT, filtros (estado y cantidad de
// sucursales), orden, chips, tabla ↔ tarjetas, paginación y «+ Nuevo cliente».

const F0 = { k: "", q: "", est: "", tam: "", orden: "nombre:1", pagina: 1, por: 20 };
// Se conserva al ir a la ficha y volver (prototipo: el estado CL vive mientras la página está abierta).
let memo = { ...F0 };

const TAM: [string, string][] = [["", "Cualquiera"], ["0", "Sin sucursales"], ["1", "1 sucursal"], ["2-10", "De 2 a 10"], ["11-30", "De 11 a 30"], ["31-", "Más de 30"]];
const tamOk = (c: ClienteAdm, t: string) => {
  if (!t) return true;
  if (t === "0") return c.sucursales === 0;
  if (t === "1") return c.sucursales === 1;
  const [a, b] = t.split("-").map((x) => (x ? Number(x) : NaN));
  return c.sucursales >= a && (isNaN(b) || c.sucursales <= b);
};
const ORDEN: [string, string][] = [["nombre:1", "Nombre (A–Z)"], ["suc:-1", "Más sucursales"], ["vis:-1", "Más visitas en el año"], ["ult:-1", "Visita más reciente"], ["ult:1", "Visita más antigua"], ["cta:-1", "Más cuentas del portal"]];

const Cuentas = ({ n }: { n: number }) => (n ? <span className="cl-cta si">{n} {plural(n, "cuenta", "cuentas")}</span> : <span className="cl-cta no">Sin cuenta</span>);

export function Clientes() {
  const a = useAdmin();
  const router = useRouter();
  const toast = useToast();
  const { clientes, hoy } = a.datos;
  const anio = hoy.slice(0, 4);
  const [f, setF] = useState(memo);
  useEffect(() => {
    memo = f;
  }, [f]);
  const cambia = (x: Partial<typeof F0>, pagina = true) => setF((y) => ({ ...y, ...x, ...(pagina ? { pagina: 1 } : {}) }));

  const kpis: (DefKpi & { f: (c: ClienteAdm) => boolean })[] = [
    { clave: "activos", etiqueta: "Clientes activos", color: "var(--green)", f: (c) => c.estado === "activo", valor: 0, sub: (() => { const n = clientes.filter((c) => c.estado !== "activo").length; return `${n} ${plural(n, "inactivo", "inactivos")}`; })() },
    { clave: "portal", etiqueta: "Usan el portal", color: "var(--purple)", f: (c) => c.cuentas > 0, valor: 0, sub: (() => { const t = clientes.reduce((x, c) => x + c.cuentas, 0); return `${t} ${plural(t, "cuenta", "cuentas")} en total`; })() },
    { clave: "sinportal", etiqueta: "Sin cuenta en el portal", color: "var(--grey)", f: (c) => c.cuentas === 0 && !c.prueba, valor: 0, sub: "Candidatos a invitar" },
    { clave: "sinvis", etiqueta: "Sin visitas este año", color: "var(--amber-bar)", f: (c) => c.visitasAnio === 0 && !c.prueba, valor: 0, sub: "Revisar con el área comercial" },
  ];
  kpis.forEach((k) => (k.valor = clientes.filter(k.f).length));
  const kf = kpis.find((k) => k.clave === f.k);

  const q = normalizar(f.q.trim());
  const qr = q.replace(/[.\-\s]/g, "");
  const filas = clientes
    .filter((c) => (!kf || kf.f(c)) && (!f.est || c.estado === f.est) && tamOk(c, f.tam) && (!q || normalizar([c.nombre, c.razonSocial, ...(c.marcas ?? [])].join(" ")).includes(q) || (!!qr && String(c.rut ?? "").replace(/[.\-]/g, "").toLowerCase().includes(qr))))
    .sort((x, y) => {
      const [k, dd] = f.orden.split(":");
      const dir = Number(dd);
      let r = 0;
      if (k === "suc") r = x.sucursales - y.sucursales;
      else if (k === "vis") r = x.visitasAnio - y.visitasAnio;
      else if (k === "cta") r = x.cuentas - y.cuentas;
      else if (k === "ult") r = (x.ultimaVisita ?? "0000").localeCompare(y.ultimaVisita ?? "0000");
      return k === "nombre" ? cmp(x.nombre, y.nombre) * dir : r * dir || cmp(x.nombre, y.nombre);
    });
  const pg = paginar(filas, f.pagina, f.por);
  const maxS = Math.max(1, ...clientes.map((c) => c.sucursales));
  const act = clientes.filter((c) => c.estado === "activo").length;
  const sucAct = a.datos.sucursales.filter((s) => s.estado !== "inactiva").length;

  const chips = [
    ...(kf ? [{ clave: "k", texto: kf.etiqueta }] : []),
    ...(f.est ? [{ clave: "est", texto: f.est === "activo" ? "Activos" : "Inactivos" }] : []),
    ...(f.tam ? [{ clave: "tam", texto: TAM.find((t) => t[0] === f.tam)![1] }] : []),
  ];
  const limpiar = () => cambia({ k: "", q: "", est: "", tam: "" });
  const abrir = (c: ClienteAdm) => router.push(`/panel/clientes/${c.id}`);
  const ultOld = (c: ClienteAdm) => diasDesde(c.ultimaVisita, hoy) > SIN_VISITA;
  const menu = (c: ClienteAdm) => (
    // El menú ⋯ no abre la fila.
    <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <MenuCliente c={c} />
    </span>
  );
  const csv = () =>
    descargarCsv(
      `clientes-${dmy(new Date()).replace(/\//g, "-")}.csv`,
      ["Cliente", "Razón social", "RUT", "Marcas", "Sucursales", "Cuentas portal", `Visitas ${anio}`, "Última visita", "Estado"],
      filas.map((c) => [c.nombre, c.razonSocial, c.rut, (c.marcas ?? []).length, c.sucursales, c.cuentas, c.visitasAnio, fechaDe(c.ultimaVisita) ? fechaCorta(c.ultimaVisita) : "", c.estado]),
      toast
    ); // API: GET /admin/clientes.csv (con muchos clientes conviene generarlo en el servidor)

  return (
    <main className="pc-main">
      <div className="ms-head">
        <div>
          <h2 className="ms-title">Clientes</h2>
          <p className="pc-sub ms-lead">{act} clientes activos de {clientes.length} registrados en DMC_Core · {sucAct} sucursales activas.</p>
        </div>
        <div className="ed-hb">
          <button type="button" className="btn-out ms-btn" onClick={csv}><IcDescargar />Exportar CSV</button>
          <button type="button" className="btn-pri ms-btn" onClick={() => a.editarCliente(null)}>+ Nuevo cliente</button>
        </div>
      </div>
      <Kpis kpis={kpis} activo={f.k || null} onElegir={(k) => cambia({ k: k ?? "" })} etiqueta="Resumen de clientes" />
      <section className="card">
        <div className="ms-bar">
          <Buscador valor={f.q} onCambio={(v) => cambia({ q: v })} placeholder="Buscar por nombre, razón social o RUT" etiqueta="Buscar cliente" />
          <span className="ms-count">{filas.length} {plural(filas.length, "cliente", "clientes")}</span>
          <MenuFiltros cantidad={[f.est, f.tam].filter(Boolean).length} etiqueta="Filtros de clientes" onLimpiar={() => cambia({ est: "", tam: "" })}>
            <div className="ms-fl">Estado</div>
            <Segmentado opciones={[["", "Todos"], ["activo", "Activos"], ["inactivo", "Inactivos"]]} valor={f.est} onCambio={(v) => cambia({ est: v })} etiqueta="Estado" />
            <label className="ms-fl" htmlFor="clTam">Cantidad de sucursales</label>
            <Selector id="clTam" etiqueta="Cantidad de sucursales" className={f.tam ? "on" : undefined} valor={f.tam} onCambio={(v) => cambia({ tam: v })} opciones={TAM.map(([v, l]) => ({ valor: v, texto: l }))} />
          </MenuFiltros>
          <Orden valor={f.orden} onCambio={(v) => cambia({ orden: v })} opciones={ORDEN} />
        </div>
        <Chips chips={chips} onQuitar={(k) => cambia({ [k]: "" })} onLimpiar={limpiar} />
        {filas.length ? (
          <Lista
            filas={pg.visibles}
            clave={(c) => c.id}
            onAbrir={abrir}
            etiquetaFila={(c) => `Ver detalle de ${c.nombre}`}
            claseTabla="cl-tbl"
            flecha={false}
            columnas={[
              { encabezado: "Cliente", celda: (c) => <div className="cl-cell"><AvatarCliente c={c} /><div><b>{c.nombre}{c.prueba && <MarcaPrueba />}</b><small>{c.razonSocial}</small></div></div> },
              { encabezado: "RUT", clase: "c-rut cl-rut", celda: (c) => c.rut },
              { encabezado: "Sucursales", celda: (c) => <div className="cl-suc"><b>{c.sucursales}</b><span className="bar"><i style={{ width: `${((c.sucursales / maxS) * 100).toFixed(1)}%` }} /></span><small>{(c.marcas ?? []).length} {plural((c.marcas ?? []).length, "marca", "marcas")}{c.planCalibracion ? " · en plan de calibración" : ""}</small></div> },
              { encabezado: "Portal", celda: (c) => <Cuentas n={c.cuentas} /> },
              { encabezado: `Visitas ${anio}`, clase: "num", celda: (c) => <b>{c.visitasAnio}</b> },
              { encabezado: "Última visita", celda: (c) => <UltimaVisita iso={c.ultimaVisita} hoy={hoy} /> },
              { encabezado: "Estado", clase: "c-est", celda: (c) => <PillCliente c={c} /> },
              { encabezado: "Acciones", oculto: true, celda: menu },
            ]}
            tarjeta={(c) => (
              <>
                <div className="ms-cd-h">
                  <div className="cl-cell"><AvatarCliente c={c} /><div><b>{c.nombre}{c.prueba && <MarcaPrueba />}</b><small>{c.rut}</small></div></div>
                  <span className="ed-r">{c.estado === "activo" ? <Cuentas n={c.cuentas} /> : <PillCliente c={c} />}{menu(c)}</span>
                </div>
                <div className="ms-cd-m">
                  <div><span>Sucursales</span><b>{c.sucursales}</b></div>
                  <div><span>Visitas {anio}</span><b>{c.visitasAnio}</b></div>
                  <div><span>Última visita</span><b className={ultOld(c) ? "ms-old" : undefined}>{fechaDe(c.ultimaVisita) ? fechaCorta(c.ultimaVisita) : <span className="ms-dash">—</span>}</b></div>
                </div>
              </>
            )}
          />
        ) : (
          clientes.length ? <EstadoVacio titulo="No hay clientes con esos criterios" onLimpiar={limpiar} /> : <EstadoVacio titulo="Aún no hay clientes">Crea el primero con «+ Nuevo cliente».</EstadoVacio>
        )}
        <Paginacion total={filas.length} pagina={pg.pagina} porPagina={f.por} onPagina={(p) => cambia({ pagina: p }, false)} onPorPagina={(n) => cambia({ por: n })} />
      </section>
    </main>
  );
}
