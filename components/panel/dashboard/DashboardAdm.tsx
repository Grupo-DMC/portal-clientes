"use client";
import { useIrA } from "@/components/shell/Shell";
import { IcDer, IcIr } from "@/components/ui/Iconos";
import { useToast } from "@/components/ui/Toast";
import type { DashboardAdm as Datos } from "@/lib/datos/contratos/modulos";
import { DIA_MS, DIAS_L, deTexto, dmy, hace, hhmm, MESES_L } from "@/lib/datos/reglas/fechas";
import { iniciales, plural } from "@/lib/datos/reglas/texto";
import { diasDesde, fmt, MES3 } from "../comun";
import { Apilada, BarrasH, Dona, LineaMeses, nombresMeses } from "../Graficos";

// Dashboard de la administración (prototipo: data-view="adm-dashboard", renderAdm):
// KPIs generales, visitas realizadas por mes, problemas abiertos por tipo,
// clientes con más visitas este mes, antigüedad de los problemas abiertos,
// próximas visitas, problemas recientes y actividad.

const DONA = ["#6a4ce2", "#00b894", "#f47230", "#257de0", "#ee7fac", "#f2a600", "#008a17"];
const mayus = (s: string) => s[0].toUpperCase() + s.slice(1);
const Ic = {
  doc: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6M8 13h8M8 17h5" /></svg>,
  suc: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 9 4.5 4h15L21 9" /><path d="M4 9v11h16V9" /><path d="M3 9h18" /><path d="M10 20v-5h4v5" /></svg>,
  vis: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /><path d="m9 15 2 2 4-4" /></svg>,
  tic: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 9a2 2 0 0 0 0 4v4a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1v-4a2 2 0 0 1 0-4V6a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1z" /><path d="M14 6v12" strokeDasharray="2 2" /></svg>,
};

export function DashboardAdm({ d, hoy }: { d: Datos; hoy: string }) {
  const ir = useIrA();
  const toast = useToast();
  const H = deTexto(hoy);
  const vals = d.meses.map((m) => m[1]);
  const mes = vals[vals.length - 1];
  const ant = vals[vals.length - 2];
  const prom = vals.slice(0, -1).reduce((a, b) => a + b, 0) / (vals.length - 1);
  const varPct = Math.round(((mes - ant) / Math.max(1, ant)) * 100);
  const viejos = d.edad.slice(2).reduce((a, e) => a + e[1], 0);
  const mesL = MESES_L[H.getMonth()];
  const antL = MESES_L[(H.getMonth() + 11) % 12];
  const mejor = mes >= Math.max(...vals);
  const bajos = d.meses
    .slice(0, -1)
    .slice()
    .sort((a, b) => a[1] - b[1])
    .slice(0, 2)
    .map(([m]) => nombresMeses([m])[0]);

  const totT = d.tipos.reduce((a, t) => a + t[1], 0);
  const segs = d.tipos.map(([nombre, n], i) => ({ nombre, n, color: nombre === "Otro" ? "#8E8696" : DONA[i % DONA.length], extra: nombre === "Otro" ? "(sin clasificar)" : undefined }));

  const topSum = d.top.reduce((a, t) => a + t[1], 0);
  const otros = mes - topSum;
  const filasTop = [...d.top.map(([nombre, n]) => ({ nombre, n })), ...(otros > 0 ? [{ nombre: "Otros clientes", n: otros, otro: true }] : [])];

  const totE = d.edad.reduce((a, e) => a + e[1], 0);
  const jov = d.edad[0][1] + d.edad[1][1];

  const diaTxt = (n: number) => {
    const f = new Date(+H + n * DIA_MS);
    const t = `${DIAS_L[f.getDay()]} ${f.getDate()} ${MES3[f.getMonth()]}`;
    return n === 0 ? "Hoy" : n === 1 ? "Mañana, " + t : mayus(t);
  };
  const prox7 = d.prox.filter((p) => p[0] > 0).length;
  const grupos = [...new Set(d.prox.map((p) => p[0]))];

  // Actividad: agrupa acciones iguales seguidas (prototipo).
  const act: { quien: string; que: string; rol: string; horas: string[] }[] = [];
  for (const [hr, quien, que, rol] of d.act) {
    const prev = act[act.length - 1];
    if (prev && prev.quien === quien && prev.que === que) prev.horas.push(hr);
    else act.push({ quien, que, rol, horas: [hr] });
  }

  const kpi = ({ go, ic, l, n, sub, warn }: { go: string; ic: React.ReactNode; l: string; n: number; sub: React.ReactNode; warn?: boolean }) => (
    <button type="button" className={"ms-k" + (warn ? " ad-warn" : "")} onClick={() => ir(go)}>
      <IcIr />
      <div className="ms-kl">{ic}{l}</div>
      <div className="ms-kn">{n.toLocaleString("es-CL")}</div>
      <div className="ms-ks">{sub}</div>
    </button>
  );

  return (
    <main className="pc-main">
      <div className="ms-head">
        <div>
          <h2 className="ms-title">Dashboard</h2>
          <p className="pc-sub ms-lead">Hola, {d.correo}. Resumen de todos los clientes con datos de DMC_Core al {dmy(H).replace(/\//g, "-")}.</p>
        </div>
      </div>
      <section className="card ms-kpis" aria-label="Indicadores generales">
        {kpi({ go: "/panel/clientes", ic: Ic.doc, l: "Clientes activos", n: d.clientesActivos, sub: d.clientesInactivos ? `${d.clientesInactivos} ${plural(d.clientesInactivos, "inactivo", "inactivos")}` : "Todos activos" })}
        {kpi({ go: "/panel/sucursales", ic: Ic.suc, l: "Sucursales activas", n: d.sucursales, sub: `${d.malls} malls · ${d.cuentas} cuentas del portal` })}
        {kpi({
          go: "/panel/visitas",
          ic: Ic.vis,
          l: `Visitas en ${mesL}`,
          n: mes,
          sub: (
            <>
              <span className="ad-up">{varPct >= 0 ? "▲" : "▼"} {Math.abs(varPct)}%</span> vs. {antL} ({ant})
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
          <LineaMeses etiquetas={d.meses.map((m) => m[0])} nombres={nombresMeses(d.meses.map((m) => m[0]))} valores={vals} cur={vals.length - 1} alto={210} etiqueta="Visitas realizadas por mes" />
          <p className="pc-note">
            {mayus(mesL)} lleva <b>{mes}</b> visitas, {fmt(mes / prom)} veces el promedio de los 11 meses anteriores (<b>{fmt(prom)}</b>){mejor ? " y es el mejor mes del periodo" : ""}. Los meses más bajos fueron {bajos.join(" y ")}.
          </p>
        </section>
        <section className="card pc-chart" aria-labelledby="adT2">
          <div className="pc-ch-h">
            <div>
              <h2 className="pc-h2" id="adT2">Problemas abiertos por tipo</h2>
              <div className="pc-sub">Lo que reportan los técnicos y sigue sin resolver.</div>
            </div>
            <span className="pc-badge red">{totT} abiertos</span>
          </div>
          <Dona segs={segs} total={totT} centro={totT} etiquetaCentro="abiertos" />
        </section>
      </div>

      <div className="ad-row ad-r2">
        <section className="card pc-chart" aria-labelledby="adT3">
          <div className="pc-ch-h">
            <div>
              <h2 className="pc-h2" id="adT3">Clientes con más visitas este mes</h2>
              <div className="pc-sub">{d.top.length} clientes concentran el {Math.round((topSum / Math.max(1, mes)) * 100)}% de las visitas de {mesL}.</div>
            </div>
            <span className="pc-badge">{mes} visitas</span>
          </div>
          <BarrasH filas={filasTop} total={mes} />
        </section>
        <section className="card pc-chart" aria-labelledby="adT4">
          <div className="pc-ch-h">
            <div>
              <h2 className="pc-h2" id="adT4">Antigüedad de los problemas abiertos</h2>
              <div className="pc-sub">Días desde que se registraron.</div>
            </div>
            <span className="pc-badge amb">{viejos} con más de 30 días</span>
          </div>
          <Apilada tramos={d.edad} etiqueta="Antigüedad de los problemas abiertos" />
          <p className="pc-note">
            El {Math.round((jov / Math.max(1, totE)) * 100)}% de los problemas tiene menos de un mes.
            {d.edad[3][1] > 0 && (
              <>
                {" "}<b>{d.edad[3][1]}</b> {plural(d.edad[3][1], "lleva", "llevan")} más de 90 días abiertos: conviene revisarlos primero.
              </>
            )}
          </p>
        </section>
      </div>

      <div className="ad-row ad-r3">
        <section className="card ad-list" aria-labelledby="adT5">
          <div className="ad-lh"><h2 className="pc-h2" id="adT5">Próximas visitas</h2><span className="pc-badge">{prox7} en 7 días</span></div>
          <div>
            {grupos.map((g) => {
              const del = d.prox.filter((p) => p[0] === g);
              return (
                <div key={g}>
                  <div className="ad-gh"><b>{diaTxt(g)}</b>{del.length} {plural(del.length, "visita", "visitas")}</div>
                  {del.map(([, hr, cl, su, te, mo, st], i) => (
                    <div key={i} className="ad-it">
                      <span className={"hr" + (hr == null ? " td" : "")}>{hr == null ? "Todo el día" : hhmm(hr)}</span>
                      <span>
                        <b>{cl} · {su}</b>
                        {st === "en_curso" && <span className="pb-st" style={{ background: "#E6F0FC", color: "#1F5FAF", marginLeft: 4 }}>En curso</span>}
                        <small>{te} · {mo}</small>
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
          <div className="ad-lh"><h2 className="pc-h2" id="adT6">Problemas abiertos recientes</h2><span className="pc-badge red">{d.problemas} abiertos</span></div>
          <div>
            {d.probs.map(([fo, fe, cl, su, tipos, nota]) => {
              const n = diasDesde(fe, hoy);
              return (
                <div key={fo} className="ad-pb">
                  <div className="ad-pb-h">
                    <span><b>{cl} · {su}</b><small>{fo} · {dmy(deTexto(fe))} · {hace(n)}</small></span>
                    <span className="pb-st open">{tipos.length > 1 ? tipos.length + " abiertos" : "Abierto"}</span>
                  </div>
                  <div className="ad-pb-t">{tipos.map((t) => <span key={t}>{t}</span>)}</div>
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
            <div className="ad-gh"><b>Hoy</b>{d.act.length} movimientos</div>
            {act.map((x, i) => {
              const yo = x.rol === "yo";
              const que = x.que.replace(/^agendó/, yo ? "agendaste" : "agendó");
              return (
                <div key={i} className="ad-ac">
                  <span className={"av" + (yo ? " yo" : "")}>{yo ? "TÚ" : iniciales(x.quien)}</span>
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
          <button type="button" className="ad-more" onClick={() => toast("«Toda la actividad» aún no está rediseñada.")}>Ver toda la actividad<IcDer tam={14} /></button>
        </section>
      </div>
    </main>
  );
}
