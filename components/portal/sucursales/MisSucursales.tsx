"use client";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Buscador, Chips, EstadoVacio, MenuFiltros, Orden, Segmentado } from "@/components/ui/Barra";
import { IcDer } from "@/components/ui/Iconos";
import { Kpis, type DefKpi } from "@/components/ui/Kpis";
import { useMedia } from "@/components/ui/Menus";
import { PanelLateral } from "@/components/ui/PanelLateral";
import { paginar, Paginacion } from "@/components/ui/Paginacion";
import { Selector } from "@/components/ui/Selector";
import type { EstadoSucursal, Sucursal } from "@/lib/datos/contratos/modulos";
import { deTexto, diasDesde, dmy, hace, MESES } from "@/lib/datos/reglas/fechas";
import { nombreLocal, normalizar, plural } from "@/lib/datos/reglas/texto";
import { useEntradaUrl } from "../useEntradaUrl";
import { guardarNavVisitas } from "../visitas/navegacion";

// Mis sucursales (prototipo: MSK, msRows, renderMS, msOpen). Las sucursales y
// visitas llegan ya filtradas por cliente y alcance desde el servidor.

export interface VisitaSuc {
  folio: string;
  fecha: string;
  sucursalId: string;
  motivo: string;
  tecnico: string;
}

interface Props {
  hoy: string;
  marcasCliente: string[];
  sucursales: Sucursal[];
  visitas: VisitaSuc[];
  conGarantia: boolean;
  puede: { visitas: boolean; tickets: boolean };
  kInicial: string;
  idInicial: string | null;
  /** Vista cliente del admin: sin «Reportar problema». */
  soloLectura?: boolean;
}

/** Días sin visita para considerarla «sin visita reciente». */
const SIN_VISITA = 180;
const EST: Record<EstadoSucursal, [string, string]> = { operativa: ["ok", "Operativa"], observaciones: ["obs", "Con observaciones"], inactiva: ["off", "Inactiva"] };
const ORDENES: [string, string][] = [
  ["nombre:1", "Nombre (A–Z)"],
  ["nombre:-1", "Nombre (Z–A)"],
  ["visita:-1", "Visita más reciente"],
  ["visita:1", "Visita más antigua"],
  ["tickets:-1", "Más tickets abiertos"],
  ["comuna:1", "Comuna (A–Z)"],
];

interface Filtros {
  q: string;
  k: string;
  ub: "" | "mall" | "calle";
  reg: string;
  com: string;
  marca: string;
}
const F0: Filtros = { q: "", k: "", ub: "", reg: "", com: "", marca: "" };

export function MisSucursales({ hoy: hoyTxt, marcasCliente, sucursales, visitas, conGarantia, puede, kInicial, idInicial, soloLectura = false }: Props) {
  const router = useRouter();
  const hoy = useMemo(() => deTexto(hoyTxt), [hoyTxt]);
  const marcas = useMemo(() => [...new Set([...marcasCliente, ...sucursales.map((s) => s.marca)])].sort((a, b) => a.localeCompare(b, "es")), [marcasCliente, sucursales]);
  const local = (s: Sucursal) => nombreLocal(s.nombre, marcas);
  const ultima = (s: Sucursal) => (s.ultimaVisita ? deTexto(s.ultimaVisita) : null);

  const KPIS: { k: string; l: string; c: string; f: (s: Sucursal) => boolean; sub: (n: number) => string }[] = [
    { k: "operativa", l: "Operativas", c: "var(--green)", f: (s) => s.estado === "operativa", sub: () => `de ${sucursales.length} ${plural(sucursales.length, "sucursal", "sucursales")}` },
    { k: "observaciones", l: "Con observaciones", c: "var(--amber-bar)", f: (s) => s.estado === "observaciones", sub: (n) => (n ? "Revisa el detalle de cada una" : "Ninguna por ahora") },
    {
      k: "tickets",
      l: "Con tickets abiertos",
      c: "var(--red)",
      f: (s) => s.ticketsAbiertos > 0,
      sub: () => {
        const t = sucursales.reduce((a, s) => a + s.ticketsAbiertos, 0);
        return `${t} ${plural(t, "ticket abierto", "tickets abiertos")} en total`;
      },
    },
    { k: "sinvisita", l: "Sin visita reciente", c: "var(--grey)", f: (s) => { const d = diasDesde(ultima(s), hoy); return d === null || d > SIN_VISITA; }, sub: () => "Más de 6 meses o nunca" },
  ];

  const [f, setF] = useState<Filtros>({ ...F0, k: KPIS.some((x) => x.k === kInicial) ? kInicial : "" });
  const [orden, setOrden] = useState("nombre:1");
  const [vista, setVista] = useState<"tarjetas" | "tabla">("tarjetas");
  const [pagina, setPagina] = useState(1);
  const [porPagina, setPorPagina] = useState(20);
  const chico = useMedia("(max-width:820px)");
  const cambiar = (c: Partial<Filtros>) => {
    setF((x) => ({ ...x, ...c }));
    setPagina(1);
  };
  const limpiar = () => {
    setF(F0);
    setPagina(1);
  };

  // ── Opciones de los filtros ──
  const regiones = [...new Set(sucursales.map((s) => s.region))].sort((a, b) => a.localeCompare(b, "es"));
  const comunas = [...new Set(sucursales.filter((s) => !f.reg || s.region === f.reg).map((s) => s.comuna))].sort((a, b) => a.localeCompare(b, "es"));
  const com = f.com && comunas.includes(f.com) ? f.com : "";

  // ── Filas ──
  const filas = useMemo(() => {
    const q = normalizar(f.q.trim());
    const kf = KPIS.find((x) => x.k === f.k);
    const [k, d] = orden.split(":");
    const dir = Number(d);
    const porNombre = (a: Sucursal, b: Sucursal) => local(a).localeCompare(local(b), "es", { sensitivity: "base" });
    return sucursales
      .filter(
        (s) =>
          (!kf || kf.f(s)) &&
          (!f.ub || (f.ub === "mall" ? !!s.mall : !s.mall)) &&
          (!f.reg || s.region === f.reg) &&
          (!com || s.comuna === com) &&
          (!f.marca || s.marca === f.marca) &&
          (!q || normalizar([s.nombre, s.codigo, s.mall ?? "", s.comuna, s.region].join(" ")).includes(q)),
      )
      .sort((a, b) => {
        let r = 0;
        if (k === "nombre") r = porNombre(a, b);
        else if (k === "comuna") r = a.comuna.localeCompare(b.comuna, "es");
        else if (k === "tickets") r = a.ticketsAbiertos - b.ticketsAbiertos;
        else if (k === "visita") r = (ultima(a) ? +ultima(a)! : -Infinity) - (ultima(b) ? +ultima(b)! : -Infinity);
        return r * dir || porNombre(a, b);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- KPIS y local dependen solo de sucursales, marcas y hoy
  }, [sucursales, f, com, orden, marcas, hoy]);
  const pag = paginar(filas, pagina, porPagina);

  // ── Chips ──
  const chips: { clave: keyof Filtros; texto: string }[] = [];
  const kAct = KPIS.find((x) => x.k === f.k);
  if (kAct) chips.push({ clave: "k", texto: kAct.l });
  if (f.ub) chips.push({ clave: "ub", texto: f.ub === "mall" ? "En mall" : "A la calle" });
  if (f.reg) chips.push({ clave: "reg", texto: "Región: " + f.reg });
  if (com) chips.push({ clave: "com", texto: "Comuna: " + com });
  if (f.marca) chips.push({ clave: "marca", texto: "Marca: " + f.marca });
  const nFiltros = chips.filter((c) => c.clave !== "k").length;

  // ── Detalle (panel lateral) ──
  const [abierta, setAbierta] = useState<{ id: string; lista: string[] } | null>(() => (idInicial && sucursales.some((s) => s.id === idInicial) ? { id: idInicial, lista: [idInicial] } : null));
  const fijarUrl = (id: string | null) => {
    const u = new URL(window.location.href);
    if (id) u.searchParams.set("id", id);
    else u.searchParams.delete("id");
    u.searchParams.delete("k");
    window.history.replaceState(null, "", u.pathname + u.search);
  };
  // La campana o «Mis cambios» piden otra sucursal (?id=) estando ya en la ruta.
  useEntradaUrl(["id"], ({ id }) => {
    if (id && id !== abierta?.id && sucursales.some((s) => s.id === id)) setAbierta({ id, lista: [id] });
  });
  const abrir = (id: string) => {
    setAbierta({ id, lista: filas.map((s) => s.id) });
    fijarUrl(id);
  };
  const cerrar = () => {
    setAbierta(null);
    fijarUrl(null);
  };
  const mover = (d: number) => {
    if (!abierta) return;
    const n = abierta.lista[abierta.lista.indexOf(abierta.id) + d];
    if (n) {
      setAbierta({ ...abierta, id: n });
      fijarUrl(n);
    }
  };
  const actual = abierta ? sucursales.find((s) => s.id === abierta.id) ?? null : null;
  const iActual = abierta ? abierta.lista.indexOf(abierta.id) : -1;

  // ── Encabezado ──
  const malls = new Set(sucursales.filter((s) => s.mall).map((s) => normalizar(s.mall!))).size;
  const calle = sucursales.filter((s) => !s.mall).length;
  // Singular cuando hay una sola (jefe de tienda, cuenta de local): el prototipo siempre tiene varias.
  const lead = `${sucursales.length} ${plural(sucursales.length, "sucursal", "sucursales")} ${marcas.length === 1 ? "de " + marcas[0] : `en ${marcas.length} marcas`}, en ${malls} ${plural(malls, "mall", "malls")} y ${calle} ${plural(calle, "local a la calle", "locales a la calle")}.`;

  const kpis: DefKpi[] = KPIS.map((x) => {
    const n = sucursales.filter(x.f).length;
    return { clave: x.k, etiqueta: x.l, color: x.c, valor: n, sub: x.sub(n) };
  });

  const visitaCelda = (s: Sucursal, tarjeta: boolean) => {
    const u = ultima(s);
    if (!u) return <span className="ms-none">Sin visitas</span>;
    const n = diasDesde(u, hoy)!;
    const vieja = n > SIN_VISITA;
    return tarjeta ? (
      <b className={vieja ? "ms-old" : ""}>{dmy(u)}</b>
    ) : (
      <>
        <span>{dmy(u)}</span>
        <small className={vieja ? "ms-old" : ""}>{hace(n)}</small>
      </>
    );
  };
  const ubicacion = (s: Sucursal) => {
    if (!s.mall) return (<><span>A la calle</span><small>Local con frente a la calle</small></>);
    return normalizar(s.mall) === normalizar(local(s)) ? <span>Dentro del mall</span> : (<><b>{s.mall}</b><small>Dentro del mall</small></>);
  };
  const modo = chico ? "tarjetas" : vista;

  return (
    <main className="pc-main">
      <div className="ms-head">
        <div>
          <h2 className="ms-title">Mis sucursales</h2>
          <p className="pc-sub ms-lead">{lead}</p>
        </div>
      </div>

      <Kpis kpis={kpis} activo={f.k || null} onElegir={(k) => cambiar({ k: k ?? "" })} etiqueta="Resumen de sucursales" />

      <section className="card">
        <div className="ms-bar">
          <Buscador valor={f.q} onCambio={(q) => cambiar({ q })} placeholder="Buscar sucursal, código, mall o comuna" />
          <span className="ms-count">{filas.length} {plural(filas.length, "sucursal", "sucursales")}</span>
          <MenuFiltros cantidad={nFiltros} onLimpiar={limpiar}>
            <div className="ms-fl">Ubicación</div>
            <Segmentado etiqueta="Ubicación" valor={f.ub} onCambio={(v) => cambiar({ ub: v as Filtros["ub"] })} opciones={[["", "Todas"], ["mall", "En mall"], ["calle", "A la calle"]]} />
            <label className="ms-fl" htmlFor="msReg">Región</label>
            <Selector id="msReg" etiqueta="Región" valor={f.reg} onCambio={(v) => cambiar({ reg: v })} placeholder="Todas las regiones" opciones={[{ valor: "", texto: "Todas las regiones" }, ...regiones.map((r) => ({ valor: r, texto: r }))]} />
            <label className="ms-fl" htmlFor="msCom">Comuna</label>
            <Selector id="msCom" etiqueta="Comuna" valor={com} onCambio={(v) => cambiar({ com: v })} placeholder="Todas las comunas" opciones={[{ valor: "", texto: "Todas las comunas" }, ...comunas.map((c) => ({ valor: c, texto: c }))]} />
            {marcas.length > 1 && (
              <div>
                <label className="ms-fl" htmlFor="msMarca">Marca</label>
                <Selector id="msMarca" etiqueta="Marca" valor={f.marca} onCambio={(v) => cambiar({ marca: v })} placeholder="Todas las marcas" opciones={[{ valor: "", texto: "Todas las marcas" }, ...marcas.map((m) => ({ valor: m, texto: m }))]} />
              </div>
            )}
          </MenuFiltros>
          <Orden valor={orden} onCambio={(v) => { setOrden(v); setPagina(1); }} opciones={ORDENES} />
          <Segmentado clase="ms-view" etiqueta="Vista" valor={vista} onCambio={(v) => setVista(v as typeof vista)} opciones={[["tarjetas", "Tarjetas"], ["tabla", "Tabla"]]} />
        </div>
        <Chips chips={chips} onQuitar={(c) => cambiar({ [c]: "" } as Partial<Filtros>)} onLimpiar={limpiar} />

        {!filas.length ? (
          <EstadoVacio titulo="No hay sucursales con esos criterios" onLimpiar={limpiar} />
        ) : modo === "tabla" ? (
          <div className="ms-tw">
            <table className="ms-tbl">
              <thead>
                <tr>
                  <th>Sucursal</th><th>Ubicación</th><th>Comuna</th><th className="c-cod">Código</th><th>Estado</th><th className="num">Tickets</th><th>Última visita</th>
                  <th><span style={{ position: "absolute", left: -9999 }}>Detalle</span></th>
                </tr>
              </thead>
              <tbody>
                {pag.visibles.map((s) => {
                  const e = EST[s.estado] ?? EST.operativa;
                  return (
                    <tr
                      key={s.id}
                      className="ms-row"
                      tabIndex={0}
                      aria-label={`Ver detalle de ${local(s)}`}
                      onClick={() => abrir(s.id)}
                      onKeyDown={(ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); abrir(s.id); } }}
                    >
                      <td><b>{local(s)}</b>{marcas.length > 1 && <small>{s.marca}</small>}</td>
                      <td>{ubicacion(s)}</td>
                      <td><span>{s.comuna}</span><small>{s.region}</small></td>
                      <td className="c-cod">{s.codigo ? <span className="ms-code">{s.codigo}</span> : <span className="ms-dash">—</span>}</td>
                      <td><span className={`pb-st ${e[0]}`}>{e[1]}</span></td>
                      <td className={"num" + (s.ticketsAbiertos ? " has" : "")}>{s.ticketsAbiertos}</td>
                      <td>{visitaCelda(s, false)}</td>
                      <td style={{ width: 36 }}><IcDer className="vs-go" /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="ms-grid">
            {pag.visibles.map((s) => {
              const e = EST[s.estado] ?? EST.operativa;
              return (
                <article key={s.id} className="ms-cd" onClick={() => abrir(s.id)}>
                  <div className="ms-cd-h">
                    <div><b>{local(s)}</b><small>{s.mall ? "En mall" : "A la calle"} · {s.comuna}</small></div>
                    <span className={`pb-st ${e[0]}`}>{e[1]}</span>
                  </div>
                  <div className="ms-cd-m">
                    <div><span>Código</span><b>{s.codigo || <span className="ms-dash">—</span>}</b></div>
                    <div><span>Tickets</span><b className={s.ticketsAbiertos ? "has" : ""}>{s.ticketsAbiertos}</b></div>
                    <div><span>Última visita</span>{visitaCelda(s, true)}</div>
                  </div>
                  <button type="button" className="ms-cd-more" aria-haspopup="dialog" onClick={(ev) => { ev.stopPropagation(); abrir(s.id); }}>
                    Ver detalle<IcDer tam={14} />
                  </button>
                </article>
              );
            })}
          </div>
        )}
        <Paginacion total={filas.length} pagina={pag.pagina} porPagina={porPagina} onPagina={setPagina} onPorPagina={setPorPagina} />
      </section>

      <div onKeyDown={(e) => { if (e.key === "ArrowLeft") mover(-1); if (e.key === "ArrowRight") mover(1); }}>
        {actual && (
          <DetalleSucursal
            s={actual}
            local={local(actual)}
            hoy={hoy}
            visitas={visitas.filter((v) => v.sucursalId === actual.id).sort((a, b) => b.fecha.localeCompare(a.fecha))}
            conGarantia={conGarantia}
            puede={{ ...puede, tickets: puede.tickets && !soloLectura }}
            onCerrar={cerrar}
            anterior={{ onClick: () => mover(-1), deshabilitado: iActual <= 0, etiqueta: "Sucursal anterior" }}
            siguiente={{ onClick: () => mover(1), deshabilitado: iActual < 0 || iActual >= (abierta?.lista.length ?? 0) - 1, etiqueta: "Sucursal siguiente" }}
            ir={(href) => router.push(href)}
          />
        )}
      </div>
    </main>
  );
}

interface PropsDetalle {
  s: Sucursal;
  local: string;
  hoy: Date;
  visitas: VisitaSuc[];
  conGarantia: boolean;
  puede: { visitas: boolean; tickets: boolean };
  onCerrar: () => void;
  anterior: { onClick: () => void; deshabilitado: boolean; etiqueta: string };
  siguiente: { onClick: () => void; deshabilitado: boolean; etiqueta: string };
  ir: (href: string) => void;
}

function DetalleSucursal({ s, local, hoy, visitas, conGarantia, puede, onCerrar, anterior, siguiente, ir }: PropsDetalle) {
  const e = EST[s.estado] ?? EST.operativa;
  const ult = visitas[0];
  const fUlt = ult ? deTexto(ult.fecha) : null;
  const dias = fUlt ? diasDesde(fUlt, hoy)! : null;
  const vieja = dias != null && dias > SIN_VISITA;
  const verVisitas = `/portal/visitas?sucursal=${encodeURIComponent(s.id)}`;
  // El detalle navega entre las visitas de esta sucursal (prototipo: openActa desde Mis sucursales).
  const verActa = (folio: string) => {
    guardarNavVisitas(visitas.map((v) => v.folio));
    ir(`/portal/visitas/${encodeURIComponent(folio)}`);
  };

  return (
    <PanelLateral
      abierto
      onCerrar={onCerrar}
      etiquetaCerrar="Cerrar detalle"
      titulo={<>{local}<span className={`pb-st ${e[0]}`}>{e[1]}</span></>}
      subtitulo={`${s.mall ? "En mall" : "A la calle"} · ${s.comuna}, ${s.region}`}
      anterior={anterior}
      siguiente={siguiente}
      pie={
        puede.tickets || puede.visitas ? (
          <>
            {/* API: POST /portal/tickets {sucursal}: el formulario llega con Tickets (fase 5) */}
            {puede.tickets && <button type="button" className="btn-out" onClick={() => ir(`/portal/tickets?nueva=${encodeURIComponent(s.id)}`)}>Reportar problema</button>}
            {puede.visitas && <button type="button" className="btn-pri" onClick={() => ir(verVisitas)}>Ver sus visitas</button>}
          </>
        ) : undefined
      }
    >
      <div className="vs-facts">
        <div><span>Código</span><b>{s.codigo ? <span className="ms-code">{s.codigo}</span> : <span className="ms-dash">Sin código</span>}</b></div>
        <div><span>Tickets abiertos</span><b>{s.ticketsAbiertos}</b></div>
        <div><span>Visitas</span><b>{visitas.length}</b></div>
        <div><span>Garantía</span><b>{conGarantia ? "Vigente" : <span className="ms-dash">Sin plan</span>}</b></div>
      </div>
      <section className="vs-sec">
        <h3><i>1</i>Datos de la sucursal</h3>
        <dl className="ms-dl">
          <div><dt>Marca</dt><dd>{s.marca}</dd></div>
          <div><dt>Ubicación</dt><dd>{s.mall ?? "A la calle"}</dd></div>
          <div><dt>Comuna</dt><dd>{s.comuna}</dd></div>
          <div><dt>Región</dt><dd>{s.region}</dd></div>
        </dl>
      </section>
      {puede.visitas && (
        <section className="vs-sec">
          <h3><i>2</i>Última visita</h3>
          {ult && fUlt ? (
            <button type="button" className={"ms-ult" + (vieja ? " old" : "")} onClick={() => verActa(ult.folio)}>
              <span className="vs-day"><b>{fUlt.getDate()}</b><span>{MESES[fUlt.getMonth()].toLowerCase()}</span></span>
              <span>
                <b>{ult.motivo}</b>
                <small>{ult.folio} · {ult.tecnico} · {hace(dias!)}</small>
                {vieja && <small className="ms-old">Lleva más de 6 meses sin visita.</small>}
              </span>
              <IcDer className="vs-go" />
            </button>
          ) : (
            <span className="vs-none">Esta sucursal aún no tiene visitas registradas.</span>
          )}
        </section>
      )}
      {puede.visitas && visitas.length > 1 && (
        <section className="vs-sec ms-hist">
          <h3><i>3</i>Visitas anteriores<em>{visitas.length - 1}</em></h3>
          <ol>
            {visitas.slice(1, 6).map((v) => (
              <li key={v.folio}>
                <button type="button" className="ms-hv" aria-label={`Ver acta ${v.folio}`} onClick={() => verActa(v.folio)}>
                  <i />
                  <div>{v.motivo}<small>{v.folio} · {dmy(deTexto(v.fecha))} · {v.tecnico}</small></div>
                </button>
              </li>
            ))}
          </ol>
          {visitas.length > 6 && <button type="button" className="ms-clear" style={{ marginTop: 8 }} onClick={() => ir(verVisitas)}>Ver las {visitas.length} visitas</button>}
        </section>
      )}
    </PanelLateral>
  );
}
