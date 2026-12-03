"use client";
import { useMemo, useRef, useState } from "react";
import { quitarLogoCliente, subirLogoCliente } from "@/app/actions/panel/admin";
import { BotonVerPortal } from "@/components/shell/SelectorVistaCliente";
import { useTituloPagina } from "@/components/shell/Shell";
import { Buscador, EstadoVacio, Orden } from "@/components/ui/Barra";
import { IcDescargar, IcIr, IcIzq } from "@/components/ui/Iconos";
import { Lista } from "@/components/ui/Lista";
import { Paginacion, paginar } from "@/components/ui/Paginacion";
import { useToast } from "@/components/ui/Toast";
import type { CuentaPortal, RolPortal, SolicitudClaveAdm, SucursalAdm } from "@/lib/datos/contratos/modulos";
import { MESES, MESES_L } from "@/lib/datos/reglas/fechas";
import { iniciales, normalizar, plural } from "@/lib/datos/reglas/texto";
import Link from "next/link";
import { AvatarCliente, cmp, descargarCsv, diasDesde, fechaCorta, fechaDe, fmt, Garantia, haceTxt, leerLogo, MarcaPrueba, MenuCliente, MenuSucursal, PillCliente, PillSucursal, ProblemasPill, SIN_VISITA, UltimaVisita, useAccion, useAdmin } from "../comun";
import { PanelCuenta, alcanceTexto, cuando, estadoCuenta, infoRol } from "../cuentas/PanelCuenta";
import { Apilada, BarrasH, LineaMeses } from "../Graficos";

// Ficha de un cliente (prototipo: data-view="adm-cliente", renderCD): logo,
// Editar, Ver su portal y menú ⋯; KPIs; visitas por mes, cobertura de visitas,
// problemas abiertos y sucursales por región; sus sucursales y sus cuentas del portal.

export const AS_CAB = (anio: string) => ["Sucursal", "Cliente", "Marca", "Código", "Mall", "Comuna", "Región", "Problemas abiertos", `Visitas ${anio}`, "Última visita", "Garantía hasta", "Estado"];
export const asCsvFilas = (rows: SucursalAdm[], nombreCli: (id: string) => string) =>
  rows.map((s) => [s.nombre, nombreCli(s.clienteId), s.marca, s.codigo, s.mall ?? "A la calle", s.comuna, s.region, s.problemas.length, s.visitasAnio, fechaDe(s.ultimaVisita) ? fechaCorta(s.ultimaVisita) : "", fechaDe(s.garantiaHasta) ? fechaCorta(s.garantiaHasta) : "Sin datos", s.estado]);

/** Orden de sucursales (prototipo: asSort). */
export function ordenarSucursales(rows: SucursalAdm[], orden: string, nombreCli: (id: string) => string) {
  const [k, d] = orden.split(":");
  const dir = Number(d);
  return rows.sort((a, b) => {
    let r = 0;
    if (k === "cli") r = cmp(nombreCli(a.clienteId), nombreCli(b.clienteId));
    else if (k === "nombre") r = cmp(a.nombre, b.nombre);
    else if (k === "prob") r = a.problemas.length - b.problemas.length;
    else if (k === "vis") r = a.visitasAnio - b.visitasAnio;
    else if (k === "ult") r = (a.ultimaVisita ?? "0000").localeCompare(b.ultimaVisita ?? "0000");
    return r * dir || cmp(a.nombre, b.nombre);
  });
}

/** Tabla de sucursales (prototipo: asTabla), con o sin la columna Cliente. */
export function TablaSucursales({ filas, conCliente, lista }: { filas: SucursalAdm[]; conCliente: boolean; lista: string[] }) {
  const a = useAdmin();
  const hoy = a.datos.hoy;
  const anio = hoy.slice(0, 4);
  const menu = (s: SucursalAdm) => (
    <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <MenuSucursal s={s} />
    </span>
  );
  const marcaCod = (s: SucursalAdm) => {
    const c = a.cli(s.clienteId);
    const t = [c && c.marcas.length > 1 ? s.marca : "", s.codigo].filter(Boolean).join(" · ");
    return t ? <small>{t}</small> : null;
  };
  return (
    <Lista
      filas={filas}
      clave={(s) => s.id}
      onAbrir={(s) => a.verSucursal(s.id, lista)}
      etiquetaFila={(s) => `Ver detalle de ${s.nombre}`}
      claseTabla="as-tbl"
      flecha={false}
      columnas={[
        { encabezado: "Sucursal", celda: (s) => <><b>{s.nombre}</b>{marcaCod(s)}</> },
        ...(conCliente ? [{ encabezado: "Cliente", celda: (s: SucursalAdm) => { const c = a.cli(s.clienteId); return c ? <span className="as-cli"><AvatarCliente c={c} /><b>{c.nombre}</b></span> : <span className="ms-none">—</span>; } }] : []),
        { encabezado: "Ubicación", clase: "c-mall", celda: (s) => (s.mall ? "En mall" : "A la calle") },
        { encabezado: "Comuna", celda: (s) => <><span>{s.comuna}</span><small>{s.region}</small></> },
        { encabezado: "Problemas", celda: (s) => <ProblemasPill n={s.problemas.length} /> },
        { encabezado: "Visitas", clase: "num", celda: (s) => s.visitasAnio },
        { encabezado: "Última visita", celda: (s) => <UltimaVisita iso={s.ultimaVisita} hoy={hoy} /> },
        { encabezado: "Garantía", clase: "c-gar", celda: (s) => <Garantia s={s} hoy={hoy} /> },
        { encabezado: "Estado", celda: (s) => <PillSucursal s={s} /> },
        { encabezado: "Acciones", oculto: true, celda: menu },
      ]}
      tarjeta={(s) => {
        const c = a.cli(s.clienteId);
        const old = diasDesde(s.ultimaVisita, hoy) > SIN_VISITA;
        return (
          <>
            <div className="ms-cd-h">
              <div><b>{s.nombre}</b><small>{[conCliente ? c?.nombre : "", s.comuna].filter(Boolean).join(" · ")}</small></div>
              <span className="ed-r"><PillSucursal s={s} />{menu(s)}</span>
            </div>
            <div className="ms-cd-m">
              <div><span>Problemas</span><b className={s.problemas.length ? "has" : undefined}>{s.problemas.length}</b></div>
              <div><span>Visitas {anio}</span><b>{s.visitasAnio}</b></div>
              <div><span>Última visita</span><b className={old ? "ms-old" : undefined}>{fechaDe(s.ultimaVisita) ? fechaCorta(s.ultimaVisita) : <span className="ms-dash">—</span>}</b></div>
            </div>
          </>
        );
      }}
    />
  );
}

const Ic = {
  suc: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 9 4.5 4h15L21 9" /><path d="M4 9v11h16V9" /><path d="M3 9h18" /><path d="M10 20v-5h4v5" /></svg>,
  tic: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 9a2 2 0 0 0 0 4v4a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1v-4a2 2 0 0 1 0-4V6a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1z" /><path d="M14 6v12" strokeDasharray="2 2" /></svg>,
  vis: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /><path d="m9 15 2 2 4-4" /></svg>,
  users: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></svg>,
  cam: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z" /><circle cx="12" cy="13" r="3" /></svg>,
};

interface Props {
  id: string;
  cuentas: CuentaPortal[];
  roles: RolPortal[];
  solicitudes: SolicitudClaveAdm[];
}

export function FichaCliente({ id, cuentas, roles, solicitudes }: Props) {
  const a = useAdmin();
  const toast = useToast();
  const correr = useAccion();
  const c = a.cli(id)!;
  useTituloPagina(c.nombre);
  const { hoy } = a.datos;
  const H = fechaDe(hoy) ?? new Date();
  const anio = hoy.slice(0, 4);
  const cur = H.getMonth();
  const sucs = useMemo(() => a.datos.sucursales.filter((s) => s.clienteId === id), [a.datos.sucursales, id]);
  const conPb = sucs.filter((s) => s.problemas.length).sort((x, y) => y.problemas.length - x.problemas.length);
  const nPb = sucs.reduce((x, s) => x + s.problemas.length, 0);
  const regs = new Set(sucs.map((s) => s.region)).size;
  const ctas = cuentas.filter((u) => u.clienteId === id);
  const [cuenta, setCuenta] = useState<{ id: string | null } | null>(null);
  const [claveNueva, setClaveNueva] = useState<{ id: string; clave: string } | null>(null);
  const [errLogo, setErrLogo] = useState("");
  const [q, setQ] = useState("");
  const [orden, setOrden] = useState("prob:-1");
  const [pag, setPag] = useState({ p: 1, n: 10 });
  const secSuc = useRef<HTMLHeadingElement>(null);
  const secCta = useRef<HTMLHeadingElement>(null);

  // Visitas por mes del año en curso (fechas de las visitas de sus sucursales).
  const porMes = Array(12).fill(0) as number[];
  for (const s of sucs)
    for (const f of s.visitasFechas ?? []) {
      const x = fechaDe(f);
      if (x && String(x.getFullYear()) === anio) porMes[x.getMonth()]++;
    }
  const hasta = porMes.slice(0, cur + 1);
  const mejor = hasta.indexOf(Math.max(...hasta));

  // Cobertura: hace cuánto se visitó cada sucursal.
  const d = (s: SucursalAdm) => { const n = diasDesde(s.ultimaVisita, hoy); return Number.isFinite(n) ? n : null; };
  const tramos: [string, number, string][] = [
    ["Hasta 90 días", sucs.filter((s) => d(s) != null && d(s)! <= 90).length, "#6A1F7E"],
    ["91 a 180 días", sucs.filter((s) => d(s) != null && d(s)! > 90 && d(s)! <= 180).length, "#C39BD3"],
    ["Más de 180 días", sucs.filter((s) => d(s) != null && d(s)! > 180).length, "#F2A600"],
    ["Nunca", sucs.filter((s) => d(s) == null).length, "#B3261E"],
  ];
  const tot = Math.max(1, sucs.length);
  const atras = tramos[2][1] + tramos[3][1];

  const porReg = Object.entries(sucs.reduce<Record<string, number>>((x, s) => ((x[s.region] = (x[s.region] ?? 0) + 1), x), {})).sort((x, y) => y[1] - x[1]);

  const qn = normalizar(q.trim());
  const nombreCli = (cid: string) => a.cli(cid)?.nombre ?? "";
  const filas = ordenarSucursales(sucs.filter((s) => !qn || normalizar([s.nombre, s.mall, s.comuna, s.codigo, s.marca].join(" ")).includes(qn)), orden, nombreCli);
  const pg = paginar(filas, pag.p, pag.n);

  const ir = (r: React.RefObject<HTMLHeadingElement | null>) => r.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  const [subiendo, setSubiendo] = useState(false);
  const logo = (f: File | undefined) => {
    setErrLogo("");
    if (!f) return;
    // leerLogo valida el tipo y el tamaño (hasta 2 MB) en el navegador antes de enviarlo.
    leerLogo(
      f,
      async (url) => {
        setSubiendo(true);
        const r = await correr(subirLogoCliente(id, url));
        setSubiendo(false);
        if (r.ok) toast("Logo actualizado");
        else setErrLogo(r.error);
      },
      setErrLogo
    );
  };
  const activo = c.estado === "activo";
  const nuevaSucursal = () => (activo ? a.editarSucursal(null, { clienteId: id }) : toast("Activa el cliente para agregarle sucursales."));

  return (
    <main className="pc-main">
      <div className="cd-top">
        <Link className="cd-back" href="/panel/clientes"><IcIzq tam={14} />Clientes</Link>
        <div className="cd-head">
          <label className="cd-logo" title="Cambiar logo">
            <AvatarCliente c={c} clase="cd-av" />
            <span className="cd-logo-o" aria-hidden="true">{Ic.cam}</span>
            <input id="cdLogoIn" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden disabled={subiendo} aria-label="Subir logo del cliente" onChange={(e) => { logo(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
          <div className="cd-id">
            <h2 className="ms-title">{c.nombre}<PillCliente c={c} />{c.prueba && <MarcaPrueba />}</h2>
            <p className="pc-sub ms-lead">{[c.razonSocial, c.rut ? `RUT ${c.rut}` : "", (c.marcas ?? []).length > 1 ? c.marcas.join(", ") : (c.marcas ?? []).length === 1 ? "1 marca" : "Sin marcas", c.planCalibracion ? "en plan de calibración" : ""].filter(Boolean).join(" · ")}</p>
            <p className="cd-logo-a">
              <label className="pf-link" htmlFor="cdLogoIn">{c.logo ? "Cambiar logo" : "Subir logo"}</label>
              {c.logo && <button type="button" className="pf-link" disabled={subiendo} onClick={async () => { setErrLogo(""); const r = await correr(quitarLogoCliente(id)); if (r.ok) toast("Logo quitado"); }}>Quitar logo</button>}
              <span>PNG, JPG, WEBP o SVG de hasta 2 MB. Se ve en el portal del cliente.</span>
            </p>
            <p className="msg" role={errLogo ? "alert" : undefined}>{errLogo}</p>
          </div>
          <div className="cd-act">
            <button type="button" className="btn-out ms-btn" onClick={() => descargarCsv(`sucursales-${normalizar(c.nombre).replace(/[^a-z0-9]+/g, "-")}.csv`, AS_CAB(anio), asCsvFilas(filas, nombreCli), toast)}>
              <IcDescargar />Sucursales CSV
            </button>
            {/* API: GET /admin/clientes/{id}/sucursales.csv */}
            <button type="button" className="btn-out ms-btn" onClick={() => a.editarCliente(id)}>Editar</button>
            <BotonVerPortal clienteId={c.id} deshabilitado={!activo || c.prueba} titulo={!activo ? "El cliente está inactivo" : c.prueba ? "Es un cliente de prueba" : "Ver el portal como lo ve este cliente (solo lectura)"} />
            <MenuCliente c={c} enFicha clase="ed-kb ed-kb-b" />
          </div>
        </div>
      </div>

      <section className="card ms-kpis" aria-label="Resumen del cliente">
        <button type="button" className="ms-k" onClick={() => { setOrden("nombre:1"); ir(secSuc); }}>
          <IcIr /><div className="ms-kl">{Ic.suc}Sucursales</div><div className="ms-kn">{sucs.length}</div>
          <div className="ms-ks">en {regs} {plural(regs, "región", "regiones")} · {sucs.filter((s) => s.mall).length} en malls</div>
        </button>
        <button type="button" className={"ms-k" + (nPb ? " ad-warn" : "")} onClick={() => { setOrden("prob:-1"); setPag({ ...pag, p: 1 }); ir(secSuc); }}>
          <IcIr /><div className="ms-kl">{Ic.tic}Problemas abiertos</div><div className="ms-kn">{nPb}</div>
          <div className="ms-ks">{nPb ? `en ${conPb.length} ${plural(conPb.length, "sucursal", "sucursales")}` : "Todo en orden"}</div>
        </button>
        <div className="ms-k vs-ki">
          <div className="ms-kl">{Ic.vis}Visitas {anio}</div><div className="ms-kn">{c.visitasAnio}</div>
          <div className="ms-ks">{sucs.length ? fmt(c.visitasAnio / sucs.length) + " por sucursal" : "—"}</div>
        </div>
        <button type="button" className="ms-k" onClick={() => ir(secCta)}>
          <IcIr /><div className="ms-kl">{Ic.users}Cuentas del portal</div><div className="ms-kn">{ctas.length}</div>
          <div className="ms-ks">{ctas.length ? "Usan el portal" : "Aún sin cuentas"}</div>
        </button>
      </section>

      <div className="ad-row ad-r1">
        <section className="card pc-chart" aria-labelledby="cdT1">
          <div className="pc-ch-h"><div><h2 className="pc-h2" id="cdT1">Visitas por mes</h2><div className="pc-sub">{anio}, todas sus sucursales.</div></div><span className="pc-badge">{c.visitasAnio} en el año</span></div>
          <LineaMeses etiquetas={MESES} nombres={MESES_L} valores={porMes} cur={cur} alto={190} etiqueta={`Visitas por mes de ${c.nombre} en ${anio}`} vacio={{ titulo: "Sin visitas este año", texto: "Este cliente no tiene visitas registradas este año." }} />
          {hasta.some((v) => v > 0) && (
            <p className="pc-note">
              El mes con más visitas fue <b>{MESES_L[mejor]}</b> ({porMes[mejor]}). {fechaDe(c.ultimaVisita) && `La última fue el ${fechaCorta(c.ultimaVisita)}, ${haceTxt(diasDesde(c.ultimaVisita, hoy))}.`}
            </p>
          )}
        </section>
        <section className="card pc-chart" aria-labelledby="cdT2">
          <div className="pc-ch-h"><div><h2 className="pc-h2" id="cdT2">Cobertura de visitas</h2><div className="pc-sub">Hace cuánto se visitó cada sucursal.</div></div><span className="pc-badge">{Math.round((tramos[0][1] / tot) * 100)}% al día</span></div>
          <Apilada tramos={tramos} etiqueta="Cobertura de visitas" vacio={{ titulo: "Sin sucursales", texto: "Cuando tenga sucursales, verás aquí hace cuánto se visitó cada una." }} />
          <p className="pc-note">
            {sucs.length ? (atras ? <><b>{atras}</b> {plural(atras, "sucursal lleva", "sucursales llevan")} más de 6 meses sin visita o nunca se ha visitado.</> : "Todas sus sucursales se visitaron en los últimos 6 meses.") : "Este cliente no tiene sucursales."}
          </p>
        </section>
      </div>

      <div className="ad-row ad-r2">
        <section className="card ad-list" aria-labelledby="cdT3">
          <div className="ad-lh"><h2 className="pc-h2" id="cdT3">Problemas abiertos</h2><span className="pc-badge red">{nPb} {plural(nPb, "abierto", "abiertos")}</span></div>
          {conPb.length ? (
            <div>
              {conPb.slice(0, 6).map((s) => {
                const viejo = s.problemas.reduce((x, p) => (fechaDe(p.fecha) && p.fecha < x ? p.fecha : x), hoy);
                return (
                  <button key={s.id} type="button" className="ad-pb cd-pb" onClick={() => a.verSucursal(s.id, conPb.map((x) => x.id))}>
                    <div className="ad-pb-h">
                      <span><b>{s.nombre}</b><small>{[s.comuna, `el más antiguo ${haceTxt(diasDesde(viejo, hoy))}`].filter(Boolean).join(" · ")}</small></span>
                      <span className="pb-st open">{s.problemas.length} {plural(s.problemas.length, "abierto", "abiertos")}</span>
                    </div>
                    <div className="ad-pb-t">{s.problemas.map((p, i) => <span key={i}>{p.tipo || "Problema"}</span>)}</div>
                  </button>
                );
              })}
              {conPb.length > 6 && <button type="button" className="ad-more" onClick={() => { setOrden("prob:-1"); ir(secSuc); }}>Ver las {conPb.length} sucursales con problemas</button>}
            </div>
          ) : (
            <div className="cd-empty"><b>Sin problemas abiertos</b>Ninguna sucursal de este cliente tiene problemas pendientes.</div>
          )}
        </section>
        <section className="card pc-chart" aria-labelledby="cdT4">
          <div className="pc-ch-h"><div><h2 className="pc-h2" id="cdT4">Sucursales por región</h2><div className="pc-sub">{porReg.length ? `${porReg.length} ${plural(porReg.length, "región", "regiones")} con presencia.` : "Sin sucursales."}</div></div></div>
          <BarrasH filas={porReg.slice(0, 8).map(([nombre, n]) => ({ nombre: nombre && nombre !== "—" ? nombre : "Sin región", n }))} total={sucs.length} vacio={{ titulo: "Sin sucursales", texto: "Este cliente aún no tiene sucursales." }} />
        </section>
      </div>

      <section className="card" aria-labelledby="cdT5">
        <div className="cd-sh">
          <h2 className="pc-h2" id="cdT5" ref={secSuc}>Sucursales</h2>
          <button type="button" className="btn-out sm" onClick={nuevaSucursal} aria-disabled={!activo || undefined} title={activo ? undefined : "Activa el cliente para agregarle sucursales."}>+ Nueva sucursal</button>
          <Buscador valor={q} onCambio={(v) => { setQ(v); setPag({ ...pag, p: 1 }); }} placeholder="Buscar sucursal, mall, comuna o código" etiqueta="Buscar sucursal del cliente" atajo={false} />
          <Orden valor={orden} onCambio={(v) => { setOrden(v); setPag({ ...pag, p: 1 }); }} opciones={[["nombre:1", "Nombre (A–Z)"], ["prob:-1", "Más problemas"], ["ult:1", "Visita más antigua"], ["ult:-1", "Visita más reciente"], ["vis:-1", "Más visitas"]]} />
        </div>
        {filas.length ? <TablaSucursales filas={pg.visibles} conCliente={false} lista={filas.map((s) => s.id)} /> : <EstadoVacio titulo={sucs.length ? "Sin resultados" : "Este cliente aún no tiene sucursales"}>{sucs.length ? "Prueba con otra búsqueda." : activo ? "Agrega la primera con «+ Nueva sucursal»." : ""}</EstadoVacio>}
        <Paginacion total={filas.length} pagina={pg.pagina} porPagina={pag.n} onPagina={(p) => setPag({ ...pag, p })} onPorPagina={(n) => setPag({ p: 1, n })} />
      </section>

      <section className="card" aria-labelledby="cdT6">
        <div className="cd-sh">
          <h2 className="pc-h2" id="cdT6" ref={secCta}>Cuentas del portal</h2>
          {ctas.length > 0 && <span className="pc-sub">{ctas.length} {plural(ctas.length, "cuenta", "cuentas")}</span>}
          {ctas.length > 0 && activo && <button type="button" className="btn-out ms-btn" style={{ marginLeft: "auto" }} onClick={() => setCuenta({ id: null })}>+ Invitar cuenta</button>}
        </div>
        {ctas.length ? (
          <div className="ms-tw">
            <table className="cd-ctas">
              <thead><tr><th>Persona</th><th>Rol</th><th className="c-alc">Alcance</th><th className="c-ing">Último ingreso</th><th>Estado</th></tr></thead>
              <tbody>
                {ctas.map((u) => (
                  <tr key={u.id} className="ms-row" tabIndex={0} style={{ cursor: "pointer" }} aria-label={`Ver cuenta de ${u.nombre}`} onClick={() => setCuenta({ id: u.id })} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setCuenta({ id: u.id }); } }}>
                    <td><div className="who"><span className="av">{iniciales(u.nombre)}</span><div><b>{u.nombre}</b><small>{u.correo}</small></div></div></td>
                    <td>{infoRol(u, roles).nombre}</td>
                    <td className="c-alc">{alcanceTexto(u)}</td>
                    <td className="c-ing">{cuando(u.ultimoIngreso, hoy)}</td>
                    <td><span className={"pb-st " + estadoCuenta(u.estado)[0]}>{estadoCuenta(u.estado)[1]}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="cd-empty">
            <div><b>Este cliente aún no tiene cuentas en el portal</b>Invita a alguien de su equipo para que vea sus sucursales, visitas y actas.</div>
            {activo && <button type="button" className="btn-pri sm" onClick={() => setCuenta({ id: null })}>Invitar la primera cuenta</button>}
          </div>
        )}
      </section>

      {cuenta && (
        <PanelCuenta
          id={cuenta.id}
          clienteInicial={id}
          cuentas={cuentas}
          roles={roles}
          solicitudes={solicitudes}
          claveInicial={claveNueva}
          onCerrar={() => { setCuenta(null); setClaveNueva(null); }}
          onCreada={(nid, clave) => { setClaveNueva(clave ? { id: nid, clave } : null); setCuenta({ id: nid }); }}
        />
      )}
    </main>
  );
}
