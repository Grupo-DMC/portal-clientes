"use client";
import { useIrA } from "@/components/shell/Shell";
import { IcDer, IcIr } from "@/components/ui/Iconos";
import type { DashboardAdm as Datos } from "@/lib/datos/contratos/modulos";
import { DIA_MS, DIAS_L, dmy, hhmm, MESES_L } from "@/lib/datos/reglas/fechas";
import { iniciales, plural } from "@/lib/datos/reglas/texto";
import { diasDesde, fechaCorta, fechaDe, fmt, haceTxt, MES3 } from "../comun";
import { Apilada, BarrasH, Dona, LineaMeses, nombresMeses } from "../Graficos";

// Dashboard de la administración (prototipo: data-view="adm-dashboard", renderAdm):
// KPIs generales, visitas realizadas por mes, problemas abiertos por tipo,
// clientes con más visitas este mes, antigüedad de los problemas abiertos,
// próximas visitas, problemas recientes y actividad.

const DONA = ["#6a4ce2", "#00b894", "#f47230", "#257de0", "#ee7fac", "#f2a600", "#008a17"];
const mayus = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : "");
const n0 = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? n : 0);
const lista = <T,>(x: T[] | null | undefined): T[] => (Array.isArray(x) ? x : []);
const Ic = {
  doc: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6M8 13h8M8 17h5" /></svg>,
  suc: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 9 4.5 4h15L21 9" /><path d="M4 9v11h16V9" /><path d="M3 9h18" /><path d="M10 20v-5h4v5" /></svg>,
  vis: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /><path d="m9 15 2 2 4-4" /></svg>,
  tic: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 9a2 2 0 0 0 0 4v4a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1v-4a2 2 0 0 1 0-4V6a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1z" /><path d="M14 6v12" strokeDasharray="2 2" /></svg>,
};

export function DashboardAdm({ d, hoy }: { d: Datos; hoy: string }) {
  const ir = useIrA();
  const H = fechaDe(hoy) ?? new Date();
  // Con datos reales cualquier lista puede llegar vacía o con valores nulos: todo cae a 0 o a un estado vacío.
  const meses = lista(d.meses).map(([m, n]): [string, number] => [String(m ?? ""), n0(n)]);
  const tiposD = lista(d.tipos).map(([t, n]): [string, number] => [String(t || "Otro"), n0(n)]).filter(([, n]) => n > 0);
  const topD = lista(d.top).map(([t, n]): [string, number] => [String(t ?? ""), n0(n)]).filter(([t, n]) => t && n > 0);
  const edad = lista(d.edad).map(([l, n, c]): [string, number, string] => [String(l ?? ""), n0(n), c || "#C39BD3"]);
  const prox = lista(d.prox).filter((p) => Array.isArray(p) && Number.isFinite(p[0]));
  const probs = lista(d.probs).filter((p) => Array.isArray(p));
  const actD = lista(d.act).filter((x) => Array.isArray(x));
  const vals = meses.map((m) => m[1]);
  const hayMeses = vals.length > 0 && vals.some((v) => v > 0);
  const mes = vals.at(-1) ?? 0;
  const ant = vals.at(-2) ?? 0;
  const prom = vals.length > 1 ? vals.slice(0, -1).reduce((a, b) => a + b, 0) / (vals.length - 1) : 0;
  const varPct = Math.round(((mes - ant) / Math.max(1, ant)) * 100);
  const viejos = edad.slice(2).reduce((a, e) => a + e[1], 0);
  const mesL = MESES_L[H.getMonth()];
  const antL = MESES_L[(H.getMonth() + 11) % 12];
  const mejor = vals.length > 1 && mes >= Math.max(...vals);
  const bajos = meses
    .slice(0, -1)
    .slice()
    .sort((a, b) => a[1] - b[1])
    .slice(0, 2)
    .map(([m]) => nombresMeses([m])[0]);

  const totT = tiposD.reduce((a, t) => a + t[1], 0);
  const segs = tiposD.map(([nombre, n], i) => ({ nombre, n, color: nombre === "Otro" ? "#8E8696" : DONA[i % DONA.length], extra: nombre === "Otro" ? "(sin clasificar)" : undefined }));

  const topSum = topD.reduce((a, t) => a + t[1], 0);
  const otros = mes - topSum;
  const filasTop = [...topD.map(([nombre, n]) => ({ nombre, n })), ...(otros > 0 ? [{ nombre: "Otros clientes", n: otros, otro: true }] : [])];

  const totE = edad.reduce((a, e) => a + e[1], 0);
  const jov = (edad[0]?.[1] ?? 0) + (edad[1]?.[1] ?? 0);
  const mas90 = edad[3]?.[1] ?? 0;

  const diaTxt = (n: number) => {
    const f = new Date(+H + n * DIA_MS);
    const t = `${DIAS_L[f.getDay()]} ${f.getDate()} ${MES3[f.getMonth()]}`;
    return n === 0 ? "Hoy" : n === 1 ? "Mañana, " + t : mayus(t);
  };
  const prox7 = prox.filter((p) => p[0] > 0).length;
  const grupos = [...new Set(prox.map((p) => p[0]))];

  // Actividad: agrupa acciones iguales seguidas (prototipo).
  const act: { quien: string; que: string; rol: string; horas: string[] }[] = [];
  for (const [hr, quien, que, rol] of actD) {
    const prev = act[act.length - 1];
    if (prev && prev.quien === quien && prev.que === que) prev.horas.push(hr);
    else act.push({ quien, que, rol, horas: [hr] });
  }

  const kpi = ({ go, ic, l, n, sub, warn }: { go: string; ic: React.ReactNode; l: string; n: number; sub: React.ReactNode; warn?: boolean }) => (
    <button type="button" className={"ms-k" + (warn ? " ad-warn" : "")} onClick={() => ir(go)}>
      <IcIr />
      <div className="ms-kl">{ic}{l}</div>
      <div className="ms-kn">{n0(n).toLocaleString("es-CL")}</div>
      <div className="ms-ks">{sub}</div>
    </button>
  );

  return (
    <main className="pc-main">
      <div className="ms-head">
        <div>
          <h2 className="ms-title">Dashboard</h2>
          <p className="pc-sub ms-lead">Hola{d.correo ? `, ${d.correo}` : ""}. Resumen de todos los clientes con datos de DMC_Core al {dmy(H).replace(/\//g, "-")}.</p>
        </div>
      </div>
      <section className="card ms-kpis" aria-label="Indicadores generales">
        {kpi({ go: "/panel/clientes", ic: Ic.doc, l: "Clientes activos", n: d.clientesActivos, sub: d.clientesInactivos ? `${d.clientesInactivos} ${plural(d.clientesInactivos, "inactivo", "inactivos")}` : "Todos activos" })}
        {kpi({ go: "/panel/sucursales", ic: Ic.suc, l: "Sucursales activas", n: d.sucursales, sub: `${n0(d.malls)} ${plural(n0(d.malls), "mall", "malls")} · ${n0(d.cuentas)} ${plural(n0(d.cuentas), "cuenta", "cuentas")} del portal` })}
        {kpi({
          go: "/panel/visitas",
          ic: Ic.vis,
          l: `Visitas en ${mesL}`,
          n: mes,
          sub: (
            <>
              {vals.length > 1 ? <><span className="ad-up">{varPct >= 0 ? "▲" : "▼"} {Math.abs(varPct)}%</span> vs. {antL} ({ant})</> : "Sin datos del mes anterior"}
            </>
          ),
        })}
        {kpi({ go: "/panel/problemas", ic: Ic.tic, l: "Problemas abiertos", n: d.problemas, sub: `${viejos} con más de 30 días`, warn: true })}
      </section>

      <div className="ad-row ad-r1">
        <section className="card pc-chart" aria-labelledby="adT1">
          <div className="pc-ch-h">
            <div>
              <h2 className="pc-h2" id="adT1">Visitas realizadas por mes</h2>
              <div className="pc-sub">Últimos 12 meses, todos los clientes.</div>
            </div>
            <span className="pc-badge">{mayus(mesL)} en curso</span>
          </div>
          <LineaMeses etiquetas={meses.map((m) => m[0])} nombres={nombresMeses(meses.map((m) => m[0]))} valores={vals} cur={vals.length - 1} alto={210} etiqueta="Visitas realizadas por mes" vacio={{ titulo: "Sin visitas registradas", texto: "Cuando los técnicos completen visitas, verás aquí cuántas se hacen cada mes." }} />
          {hayMeses && (
            <p className="pc-note">
              {mayus(mesL)} lleva <b>{mes}</b> {plural(mes, "visita", "visitas")}
              {prom > 0 ? <>, {fmt(mes / prom)} veces el promedio de los {vals.length - 1} meses anteriores (<b>{fmt(prom)}</b>)</> : ""}
              {mejor ? " y es el mejor mes del periodo" : ""}.{bajos.length === 2 ? ` Los meses más bajos fueron ${bajos.join(" y ")}.` : ""}
            </p>
          )}
        </section>
        <section className="card pc-chart" aria-labelledby="adT2">
          <div className="pc-ch-h">
            <div>
              <h2 className="pc-h2" id="adT2">Problemas abiertos por tipo</h2>
              <div className="pc-sub">Lo que reportan los técnicos y sigue sin resolver.</div>
            </div>
            <span className="pc-badge red">{totT} abiertos</span>
          </div>
          <Dona segs={segs} total={totT} centro={totT} etiquetaCentro="abiertos" vacio={{ titulo: "Sin problemas abiertos", texto: "Cuando un técnico registre un problema, verás aquí de qué tipo es." }} />
        </section>
      </div>

      <div className="ad-row ad-r2">
        <section className="card pc-chart" aria-labelledby="adT3">
          <div className="pc-ch-h">
            <div>
              <h2 className="pc-h2" id="adT3">Clientes con más visitas este mes</h2>
              <div className="pc-sub">{topD.length ? `${topD.length} ${plural(topD.length, "cliente concentra", "clientes concentran")} el ${Math.round((topSum / Math.max(1, mes, topSum)) * 100)}% de las visitas de ${mesL}.` : `Aún no hay visitas en ${mesL}.`}</div>
            </div>
            <span className="pc-badge">{mes} visitas</span>
          </div>
          <BarrasH filas={filasTop} total={Math.max(mes, topSum)} vacio={{ titulo: "Sin visitas este mes", texto: "Cuando se completen visitas, verás aquí los clientes con más." }} />
        </section>
        <section className="card pc-chart" aria-labelledby="adT4">
          <div className="pc-ch-h">
            <div>
              <h2 className="pc-h2" id="adT4">Antigüedad de los problemas abiertos</h2>
              <div className="pc-sub">Días desde que se registraron.</div>
            </div>
            <span className="pc-badge amb">{viejos} con más de 30 días</span>
          </div>
          <Apilada tramos={edad} etiqueta="Antigüedad de los problemas abiertos" vacio={{ titulo: "Sin problemas abiertos", texto: "No hay problemas pendientes que medir." }} />
          {totE > 0 && (
            <p className="pc-note">
              El {Math.round((jov / Math.max(1, totE)) * 100)}% de los problemas tiene menos de un mes.
              {mas90 > 0 && (
                <>
                  {" "}<b>{mas90}</b> {plural(mas90, "lleva", "llevan")} más de 90 días abiertos: conviene revisarlos primero.
                </>
              )}
            </p>
          )}
        </section>
      </div>

      <div className="ad-row ad-r3">
        <section className="card ad-list" aria-labelledby="adT5">
          <div className="ad-lh"><h2 className="pc-h2" id="adT5">Próximas visitas</h2><span className="pc-badge">{prox7} en 7 días</span></div>
          <div>
            {!grupos.length && <div className="cd-empty"><div><b>Sin visitas próximas</b>No hay visitas agendadas para los próximos días.</div></div>}
            {grupos.map((g) => {
              const del = prox.filter((p) => p[0] === g);
              return (
                <div key={g}>
                  <div className="ad-gh"><b>{diaTxt(g)}</b>{del.length} {plural(del.length, "visita", "visitas")}</div>
                  {del.map(([, hr, cl, su, te, mo, st], i) => (
                    <div key={i} className="ad-it">
                      <span className={"hr" + (hr == null || !Number.isFinite(hr) ? " td" : "")}>{hr == null || !Number.isFinite(hr) ? "Todo el día" : hhmm(hr)}</span>
                      <span>
                        <b>{[cl, su].filter(Boolean).join(" · ") || "Visita"}</b>
                        {st === "en_curso" && <span className="pb-st" style={{ background: "#E6F0FC", color: "#1F5FAF", marginLeft: 4 }}>En curso</span>}
                        <small>{[te, mo].filter(Boolean).join(" · ")}</small>
                      </span>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
          <button type="button" className="ad-more" onClick={() => ir("/panel/visitas")}>Ver todas las visitas<IcDer tam={14} /></button>
        </section>
        <section className="card ad-list" aria-labelledby="adT6">
          <div className="ad-lh"><h2 className="pc-h2" id="adT6">Problemas abiertos recientes</h2><span className="pc-badge red">{n0(d.problemas)} {plural(n0(d.problemas), "abierto", "abiertos")}</span></div>
          <div>
            {!probs.length && <div className="cd-empty"><div><b>Sin problemas abiertos</b>Ninguna sucursal tiene problemas pendientes.</div></div>}
            {probs.map(([fo, fe, cl, su, tiposP, nota], i) => {
              const n = diasDesde(fe, hoy);
              const tipos = lista(tiposP);
              return (
                <div key={`${fo}-${i}`} className="ad-pb">
                  <div className="ad-pb-h">
                    <span><b>{[cl, su].filter(Boolean).join(" · ") || "Sucursal"}</b><small>{[fo, fechaDe(fe) ? fechaCorta(fe) : "", haceTxt(n)].filter(Boolean).join(" · ")}</small></span>
                    <span className="pb-st open">{tipos.length > 1 ? tipos.length + " abiertos" : "Abierto"}</span>
                  </div>
                  <div className="ad-pb-t">{tipos.map((t, k) => <span key={k}>{t}</span>)}</div>
                  {nota && <q>{nota}</q>}
                </div>
              );
            })}
          </div>
          <button type="button" className="ad-more" onClick={() => ir("/panel/problemas")}>Ver todos los problemas<IcDer tam={14} /></button>
        </section>
        <section className="card ad-list" aria-labelledby="adT7">
          <div className="ad-lh"><h2 className="pc-h2" id="adT7">Actividad reciente</h2></div>
          <div>
            {actD.length ? <div className="ad-gh"><b>Hoy</b>{actD.length} {plural(actD.length, "movimiento", "movimientos")}</div> : <div className="cd-empty"><div><b>Sin movimientos hoy</b>Lo que hagan los técnicos y el equipo aparecerá aquí.</div></div>}
            {act.map((x, i) => {
              const yo = x.rol === "yo";
              const que = String(x.que ?? "").replace(/^agendó/, yo ? "agendaste" : "agendó");
              return (
                <div key={i} className="ad-ac">
                  <span className={"av" + (yo ? " yo" : "")}>{yo ? "TÚ" : iniciales(String(x.quien ?? "")) || "?"}</span>
                  <span>
                    <b>{yo ? "Tú" : x.quien}</b>{" "}
                    {/* Texto fijo de los datos demo; <b> es el único marcado. */}
                    <span dangerouslySetInnerHTML={{ __html: que }} />
                    {x.horas.length > 1 && <span className="ad-rep">{x.horas.length} veces</span>}
                    <small>{yo ? "Desde el panel" : "Técnico, desde el celular"}{x.horas.length > 1 ? ` · también a las ${x.horas.slice(1).join(" y ")}` : ""}</small>
                  </span>
                  <time>{x.horas[0]}</time>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </main>
  );
}
