"use client";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useEntradaUrl } from "@/components/portal/useEntradaUrl";
import { Buscador, Chips, MenuFiltros } from "@/components/ui/Barra";
import { IcDescargar } from "@/components/ui/Iconos";
import { Selector } from "@/components/ui/Selector";
import { useToast } from "@/components/ui/Toast";
import type { Problema } from "@/lib/datos/contratos/modulos";
import { deTexto, dmy } from "@/lib/datos/reglas/fechas";
import { claveMall, normalizar, plural } from "@/lib/datos/reglas/texto";
import { cmp, descargarCsv, diasDesde, fmt, useAdmin } from "../comun";
import { abierto, color, dias, ESTADOS, fechaTxt, tramoDe, TRAMOS } from "./comun";
import { DetalleTienda } from "./DetalleTienda";

// «Tiendas con problemas» (prototipo: data-view="adm-problemas", renderPB,
// pbItems y pbTiendas): resumen de lo que está sin cerrar, cuadros por tramo de
// antigüedad, indicadores, filtros, lista de tiendas y detalle. Entradas por
// URL: ?id= (problema), ?folio= (visita), ?sucursal= y ?mall=.

interface Filtros { q: string; est: string; tipo: string; cli: string; mall: string; tramo: number }
const F0: Filtros = { q: "", est: "", tipo: "", cli: "", mall: "", tramo: -1 };
/** Filtros y tienda elegida se conservan al ir y volver, como en el prototipo. */
let memo: { f: Filtros; sel: string | null } = { f: F0, sel: null };

const PARAMETROS = ["id", "folio", "sucursal", "mall"];
const ESTADO_FILTRO: [string, string][] = [["", "Sin cerrar"], ["abierto", "Abierto"], ["agendado", "Agendado"], ["repuesto", "Espera repuesto"], ["sinagenda", "Sin visita agendada"], ["resuelto", "Resuelto"], ["todos", "Todos"]];
const CSV_CAB = ["Problema", "Descripción", "Componente", "Sucursal", "Cliente", "Visita", "Reportado", "Resuelto", "Días", "Estado", "Técnico"];

interface Vista {
  f: Filtros;
  sel: string | null;
  /** En pantallas chicas: mostrando el detalle en vez de la lista. */
  det: boolean;
  /** Problema al que hay que desplazarse. */
  ir: { id: string; n: number } | null;
  aviso: string;
}

export function ProblemasAdm({ problemas, tipos }: { problemas: Problema[]; tipos: string[] }) {
  const a = useAdmin();
  const toast = useToast();
  const sp = useSearchParams();
  const { hoy } = a.datos;

  const mallDe = (p: Problema, id: string) => {
    const s = a.suc(p.sucursalId);
    const m = a.mall(id);
    return !!s && !!m && (s.mallId === m.id || (!!s.mall && claveMall(s.mall) === claveMall(m.nombre)));
  };

  function filtrar(f: Filtros): Problema[] {
    const q = normalizar(f.q.trim());
    return problemas.filter((p) => {
      const s = a.suc(p.sucursalId);
      const okEst = f.est === "todos" ? true : f.est === "sinagenda" ? p.estado === "abierto" || p.estado === "repuesto" : f.est ? p.estado === f.est : abierto(p);
      return (
        okEst &&
        (!f.tipo || p.tipo === f.tipo) &&
        (!f.cli || p.clienteId === f.cli) &&
        (!f.mall || mallDe(p, f.mall)) &&
        (f.tramo < 0 || (abierto(p) && tramoDe(dias(p, hoy)) === f.tramo)) &&
        (!q || normalizar([s?.nombre, s?.mall, s?.comuna, a.cli(p.clienteId)?.nombre, p.folio, p.tipo, p.nota, p.componente].filter(Boolean).join(" ")).includes(q))
      );
    });
  }

  /** Muestra un problema: si los filtros lo esconden, los quita. */
  const enfocar = (p: Problema, v: Vista): Vista => ({
    ...v,
    f: filtrar(v.f).includes(p) ? v.f : { ...F0, est: abierto(p) ? "" : "todos" },
    sel: p.sucursalId,
    det: true,
    ir: { id: p.id, n: (v.ir?.n ?? 0) + 1 },
  });

  const entrada = (u: Record<string, string | null>, v: Vista): Vista => {
    if (u.id || u.folio) {
      const folio = (u.folio ?? "").toUpperCase();
      const p = u.id ? problemas.find((x) => x.id === u.id) : problemas.find((x) => x.folio === folio && abierto(x)) ?? problemas.find((x) => x.folio === folio);
      return p ? enfocar(p, v) : { ...v, aviso: "No encontramos ese problema." };
    }
    if (u.sucursal) {
      const de = problemas.filter((x) => x.sucursalId === u.sucursal);
      if (!de.length) return { ...v, aviso: "Esa tienda no tiene problemas registrados." };
      return { ...v, f: { ...F0, est: de.some(abierto) ? "" : "todos" }, sel: u.sucursal, det: true };
    }
    if (u.mall && a.mall(u.mall)) return { ...v, f: { ...F0, mall: u.mall }, sel: null, det: false };
    return v;
  };

  const [v, setV] = useState<Vista>(() => entrada(Object.fromEntries(PARAMETROS.map((p) => [p, sp.get(p)])), { f: memo.f, sel: memo.sel, det: false, ir: null, aviso: "" }));
  useEffect(() => {
    memo = { f: v.f, sel: v.sel };
  }, [v.f, v.sel]);
  useEntradaUrl(PARAMETROS, (u) => {
    if (PARAMETROS.some((p) => u[p])) setV((x) => entrada(u, { ...x, aviso: "" }));
  });
  // Leídos los parámetros se quitan de la URL: volver a pedir el mismo cuenta como cambio.
  useEffect(() => {
    if (PARAMETROS.some((p) => sp.has(p))) window.history.replaceState(null, "", window.location.pathname);
  }, [sp]);
  useEffect(() => {
    if (v.aviso) toast(v.aviso);
  }, [v.aviso, toast]);
  useEffect(() => {
    if (!v.ir) return;
    const id = v.ir.id;
    const t = setTimeout(() => document.getElementById(`pbc-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 60);
    return () => clearTimeout(t);
  }, [v.ir]);

  const f = v.f;
  const cambiar = (c: Partial<Filtros>) => setV((x) => ({ ...x, f: { ...x.f, ...c }, aviso: "" }));
  const abrirProblema = (p: Problema) => setV((x) => enfocar(p, x));

  // ── Resumen (siempre sobre todos los problemas) ──
  const abiertos = problemas.filter(abierto);
  const tiendasAbiertas = new Set(abiertos.map((p) => p.sucursalId)).size;
  const cuenta = (e: Problema["estado"]) => abiertos.filter((p) => p.estado === e).length;
  const nAb = cuenta("abierto");
  const nRep = cuenta("repuesto");
  const nAg = cuenta("agendado");
  const lead = `${abiertos.length} ${plural(abiertos.length, "problema", "problemas")} sin cerrar en ${tiendasAbiertas} ${plural(tiendasAbiertas, "tienda", "tiendas")} · ${problemas.length} ${plural(problemas.length, "reportado", "reportados")} en total.`;
  const desglose = [`${nAb} ${plural(nAb, "abierto", "abiertos")}`, nRep ? `${nRep} ${plural(nRep, "espera", "esperan")} repuesto` : "", nAg ? `${nAg} ${plural(nAg, "agendado", "agendados")}` : ""].filter(Boolean).join(", ");

  const entre = (iso: string | null, de: number, hasta: number) => {
    const n = diasDesde(iso, hoy);
    return n >= de && n < hasta;
  };
  const levantados = problemas.filter((p) => entre(p.fecha, 0, 30)).length;
  const levantadosAntes = problemas.filter((p) => entre(p.fecha, 30, 60)).length;
  const resueltos30 = problemas.filter((p) => !abierto(p) && entre(p.resueltoEn, 0, 30)).length;
  const resueltosAntes = problemas.filter((p) => !abierto(p) && entre(p.resueltoEn, 30, 60)).length;
  const resueltos = problemas.filter((p) => !abierto(p));
  const medio = resueltos.length ? resueltos.reduce((s, p) => s + dias(p, hoy), 0) / resueltos.length : 0;
  const viejo = abiertos.slice().sort((x, y) => dias(y, hoy) - dias(x, hoy))[0];
  const sinAgenda = abiertos.filter((p) => p.estado !== "agendado").length;
  const diferencia = (ahora: number, antes: number, subirEsMalo: boolean) => {
    const d = ahora - antes;
    if (!d) return "igual que los 30 días anteriores";
    return (
      <>
        <span className={d > 0 === subirEsMalo ? "up" : "dn"}>{d > 0 ? "+" : ""}{d}</span> vs. 30 días anteriores
      </>
    );
  };

  // ── Lista de tiendas ──
  const items = filtrar(f);
  const porTienda = new Map<string, Problema[]>();
  for (const p of items) (porTienda.get(p.sucursalId) ?? porTienda.set(p.sucursalId, []).get(p.sucursalId)!).push(p);
  const tiendas = [...porTienda]
    .map(([id, ps]) => ({ id, ps: ps.sort((x, y) => dias(y, hoy) - dias(x, hoy)) }))
    .sort((x, y) => y.ps.length - x.ps.length || dias(y.ps[0], hoy) - dias(x.ps[0], hoy));
  const actual = tiendas.find((t) => t.id === v.sel) ?? tiendas[0];

  const tiposFiltro = [...new Set([...tipos, ...problemas.map((p) => p.tipo)])];
  const clientes = [...new Set(problemas.map((p) => p.clienteId))].map((id) => ({ id, nombre: a.cli(id)?.nombre ?? "Cliente" })).sort((x, y) => cmp(x.nombre, y.nombre));
  const etiquetaEstado = ESTADO_FILTRO.find(([k]) => k === f.est)?.[1] ?? "";

  const chips = [
    ...(f.tramo >= 0 ? [{ clave: "tramo", texto: TRAMOS[f.tramo][0] }] : []),
    ...(f.mall ? [{ clave: "mall", texto: "Mall: " + (a.mall(f.mall)?.nombre ?? "") }] : []),
    ...(f.est ? [{ clave: "est", texto: etiquetaEstado }] : []),
    ...(f.tipo ? [{ clave: "tipo", texto: f.tipo }] : []),
    ...(f.cli ? [{ clave: "cli", texto: a.cli(f.cli)?.nombre ?? "Cliente" }] : []),
  ];

  const csv = () =>
    descargarCsv(
      `problemas-${dmy(deTexto(hoy)).replace(/\//g, "-")}.csv`,
      CSV_CAB,
      items.map((p) => [p.tipo, p.nota, p.componente, a.suc(p.sucursalId)?.nombre ?? "", a.cli(p.clienteId)?.nombre ?? "", p.folio, fechaTxt(p.fecha), p.resueltoEn ? fechaTxt(p.resueltoEn) : "", dias(p, hoy), ESTADOS[p.estado], p.tecnico.nombre]),
      toast
    );

  const elegirTienda = (id: string) => {
    setV((x) => ({ ...x, sel: id, det: true, ir: null, aviso: "" }));
    if (matchMedia("(max-width:900px)").matches) setTimeout(() => document.getElementById("pbDet")?.scrollIntoView({ block: "start" }), 30);
  };

  return (
    <main className="pc-main" id="pbView">
      <div className="ms-head">
        <div>
          <h2 className="ms-title">Tiendas con problemas</h2>
          <p className="pc-sub ms-lead">{lead}</p>
        </div>
        <button type="button" className="btn-out ms-btn" onClick={csv}>
          <IcDescargar />
          Exportar CSV
        </button>
      </div>

      <section className="card pb-top" aria-label="Resumen de problemas">
        <div className="pb-sum">
          <div className="pb-big"><span>Sin cerrar</span><b>{abiertos.length}</b><small>{desglose}</small></div>
          <div className="pb-waf">
            <p>Cada cuadro es un problema, por días desde que se levantó. Toca uno para ir a su tienda, o un tramo para filtrar.</p>
            <div className="pb-grp">
              {TRAMOS.map(([nombre, , , tono], t) => {
                const ps = abiertos.filter((p) => tramoDe(dias(p, hoy)) === t).sort((x, y) => dias(x, hoy) - dias(y, hoy));
                return (
                  <div key={nombre} className={"pb-g" + (f.tramo === t ? " on" : f.tramo >= 0 ? " off" : "")} style={{ flex: `${Math.max(ps.length, 3)} 1 0` }}>
                    <div className="sq">
                      {ps.map((p) => {
                        const s = a.suc(p.sucursalId);
                        const d = dias(p, hoy);
                        return (
                          <button
                            key={p.id}
                            type="button"
                            style={{ background: tono }}
                            title={`${a.cli(p.clienteId)?.nombre ?? ""} · ${s?.nombre ?? ""} · ${p.tipo} · ${d} ${plural(d, "día", "días")}`}
                            aria-label={`${p.tipo} en ${s?.nombre ?? "una tienda"}, ${d} ${plural(d, "día", "días")}`}
                            onClick={() => abrirProblema(p)}
                          />
                        );
                      })}
                    </div>
                    <button type="button" className="lg" aria-pressed={f.tramo === t} onClick={() => cambiar({ tramo: f.tramo === t ? -1 : t, ...(f.est === "resuelto" ? { est: "" } : {}) })}>
                      <span><i style={{ background: tono }} />{nombre}</span>
                      <b>{ps.length}</b>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        <div className="pb-stats">
          <div><span>Levantados, 30 días</span><b>{levantados}</b><em>{diferencia(levantados, levantadosAntes, true)}</em></div>
          <div><span>Resueltos, 30 días</span><b>{resueltos30}</b><em>{diferencia(resueltos30, resueltosAntes, false)}</em></div>
          <div><span>Tiempo medio de resolución</span><b>{resueltos.length ? <>{fmt(medio)}<small>días</small></> : "—"}</b><em>{resueltos.length} {plural(resueltos.length, "resuelto", "resueltos")}</em></div>
          <div>
            <span>El más antiguo</span>
            {viejo ? (
              <>
                <b>{dias(viejo, hoy)}<small>{plural(dias(viejo, hoy), "día", "días")}</small></b>
                <em>{[a.cli(viejo.clienteId)?.nombre, a.suc(viejo.sucursalId)?.nombre].filter(Boolean).join(", ")}</em>
                <button type="button" onClick={() => abrirProblema(viejo)}>Ver tienda</button>
              </>
            ) : (
              <b>—</b>
            )}
          </div>
          <div>
            <span>Sin visita agendada</span>
            <b>{sinAgenda}<small>de {abiertos.length}</small></b>
            <button
              type="button"
              onClick={() => {
                cambiar({ est: "sinagenda" });
                document.getElementById("pbSplit")?.scrollIntoView({ behavior: "smooth", block: "start" });
              }}
            >
              Ver cuáles
            </button>
          </div>
        </div>
      </section>

      <section className="card pb-bar">
        <Buscador valor={f.q} onCambio={(q) => cambiar({ q })} placeholder="Buscar tienda, cliente, folio o detalle" etiqueta="Buscar problema" />
        <span className="ms-count">{items.length} {plural(items.length, "problema", "problemas")} en {tiendas.length} {plural(tiendas.length, "tienda", "tiendas")}</span>
        <MenuFiltros cantidad={[f.est, f.tipo, f.cli].filter(Boolean).length} etiqueta="Filtros de problemas" onLimpiar={() => cambiar({ est: "", tipo: "", cli: "" })}>
          <label className="ms-fl" htmlFor="pbEst">Estado</label>
          <Selector id="pbEst" etiqueta="Estado" className={f.est ? "on" : undefined} valor={f.est} onCambio={(v) => cambiar({ est: v, ...(v === "resuelto" ? { tramo: -1 } : {}) })} opciones={ESTADO_FILTRO.map(([k, l]) => ({ valor: k, texto: l }))} />
          <label className="ms-fl" htmlFor="pbTipo">Tipo</label>
          <Selector id="pbTipo" etiqueta="Tipo" className={f.tipo ? "on" : undefined} valor={f.tipo} onCambio={(v) => cambiar({ tipo: v })} placeholder="Todos los tipos" opciones={[{ valor: "", texto: "Todos los tipos" }, ...tiposFiltro.map((t) => ({ valor: t, texto: t }))]} />
          <label className="ms-fl" htmlFor="pbCli">Cliente</label>
          <Selector id="pbCli" etiqueta="Cliente" className={f.cli ? "on" : undefined} valor={f.cli} onCambio={(v) => cambiar({ cli: v })} placeholder="Todos los clientes" opciones={[{ valor: "", texto: "Todos los clientes" }, ...clientes.map((c) => ({ valor: c.id, texto: c.nombre }))]} />
        </MenuFiltros>
      </section>

      {chips.length > 0 && (
        <div className="pb-chips">
          <Chips chips={chips} onQuitar={(k) => cambiar(k === "tramo" ? { tramo: -1 } : { [k]: "" })} onLimpiar={() => cambiar(F0)} />
        </div>
      )}

      {!problemas.length ? (
        <div className="card pb-empty"><b>Todavía no hay problemas registrados</b>Cuando un técnico anote un problema en una visita, aparecerá aquí.</div>
      ) : (
        <div className={"pb-split" + (v.det ? " det" : "")} id="pbSplit">
          <section className="card pb-list" aria-label="Tiendas">
            <div className="pb-lh"><span>Tienda</span><span>{f.est === "resuelto" ? "Resueltos" : f.est === "todos" ? "Problemas" : "Sin cerrar"}</span></div>
            <div>
              {tiendas.length ? (
                tiendas.map((t) => {
                  const s = a.suc(t.id);
                  return (
                    <button key={t.id} type="button" className="pb-ti" aria-current={t.id === actual?.id} onClick={() => elegirTienda(t.id)}>
                      <small>{a.cli(t.ps[0].clienteId)?.nombre ?? "—"}</small>
                      <b>{s?.nombre ?? "Sucursal"}</b>
                      <span className="dots">{t.ps.slice(0, 8).map((p) => <i key={p.id} style={{ background: color(p, hoy) }} />)}</span>
                      <span className="n">{t.ps.length}</span>
                    </button>
                  );
                })
              ) : (
                <div className="pb-empty"><b>Sin resultados</b>Prueba con otra búsqueda.</div>
              )}
            </div>
          </section>
          <section className="pb-det" id="pbDet" aria-live="polite">
            {actual ? (
              <DetalleTienda key={actual.id} sucursalId={actual.id} visibles={actual.ps} todos={problemas.filter((p) => p.sucursalId === actual.id)} tipos={tipos} onVolver={() => setV((x) => ({ ...x, det: false, ir: null }))} />
            ) : (
              <div className="card pb-empty">
                <b>No hay problemas con esos criterios</b>
                Cambia los filtros o la búsqueda.
              </div>
            )}
          </section>
        </div>
      )}
    </main>
  );
}
