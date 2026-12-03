"use client";
import { useEffect, useRef, useState } from "react";
import { MESES_L } from "@/lib/datos/reglas/fechas";
import { plural } from "@/lib/datos/reglas/texto";
import { fmt } from "./comun";

// Gráficos de la vista de administración, en SVG propio como el prototipo
// (admLine, lineChart, donutSVG, .ad-hb y .ad-stack).

const num = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? n : 0);

/** Estado vacío de un gráfico: sin datos (series vacías o todo en cero) no se dibuja nada roto. */
export function GraficoVacio({ titulo = "Sin datos todavía", texto }: { titulo?: string; texto?: string }) {
  return (
    <div className="ms-empty" style={{ padding: "32px 12px" }}>
      <b>{titulo}</b>
      {texto}
    </div>
  );
}

const nice = (n: number) => [1, 2, 4, 5, 10, 20, 25, 50, 100, 200, 250, 500].find((x) => x >= n) ?? Math.ceil(n / 500) * 500;
const mayus = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : "");

function useAncho<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [ancho, setAncho] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const medir = () => setAncho(el.clientWidth);
    medir();
    const ro = new ResizeObserver(() => {
      clearTimeout(t);
      t = setTimeout(medir, 80);
    });
    ro.observe(el);
    return () => {
      clearTimeout(t);
      ro.disconnect();
    };
  }, []);
  return [ref, ancho] as const;
}

/**
 * Visitas por mes: línea hasta el mes en curso, promedio de los meses anteriores
 * (punteado) y el valor del mes en curso. `nombres` son los nombres largos para
 * el tooltip («noviembre»).
 */
export function LineaMeses({ etiquetas, nombres, valores, cur: curIn, alto = 200, etiqueta, vacio }: { etiquetas: string[]; nombres?: string[]; valores: number[]; cur: number; alto?: number; etiqueta: string; vacio?: { titulo?: string; texto?: string } }) {
  const n = Math.min(etiquetas.length, valores.length);
  const cur = Math.max(0, Math.min(Number.isFinite(curIn) ? curIn : n - 1, n - 1));
  if (n < 2 || !valores.slice(0, cur + 1).some((v) => num(v) > 0)) return <GraficoVacio titulo={vacio?.titulo ?? "Sin visitas registradas"} texto={vacio?.texto ?? "Cuando haya visitas, verás aquí su evolución por mes."} />;
  return <LineaDibujo etiquetas={etiquetas.slice(0, n)} nombres={nombres} valores={valores.slice(0, n).map(num)} cur={cur} alto={alto} etiqueta={etiqueta} />;
}

function LineaDibujo({ etiquetas, nombres, valores, cur, alto, etiqueta }: { etiquetas: string[]; nombres?: string[]; valores: number[]; cur: number; alto: number; etiqueta: string }) {
  const [ref, ancho] = useAncho<HTMLDivElement>();
  const [activo, setActivo] = useState<number | null>(null);
  const W = Math.max(260, ancho ?? 0);
  const H = alto;
  const angosto = W < 480;
  const pL = 28, pR = angosto ? 50 : 62, pT = 14, pB = 24;
  const vs = valores.slice(0, cur + 1);
  const prom = cur ? vs.slice(0, -1).reduce((a, b) => a + b, 0) / cur : vs[0] ?? 0;
  const tick = nice(Math.max(1, Math.ceil((Math.max(...vs, prom, 1) * 1.05) / 4)));
  const top = tick * Math.max(1, Math.ceil((Math.max(...vs, prom, 1) * 1.05) / tick));
  const x = (i: number) => pL + ((W - pL - pR) * i) / (etiquetas.length - 1);
  const y = (v: number) => pT + (H - pT - pB) * (1 - v / top);
  const y0 = y(0);
  const linea = vs.map((v, i) => (i ? "L" : "M") + x(i).toFixed(1) + " " + y(v).toFixed(1)).join(" ");
  const medio = (W - pL - pR) / (etiquetas.length - 1) / 2;
  const F = { fontFamily: "Figtree,sans-serif" };
  const ticks: number[] = [];
  for (let t = 0; t <= top; t += tick) ticks.push(t);
  const nom = (i: number) => mayus(nombres?.[i] ?? etiquetas[i] ?? "");
  return (
    <div className="pc-plot" ref={ref} style={ancho == null ? { height: H } : undefined}>
      <div className={"pc-tip" + (activo != null ? " on" : "")} style={activo != null ? { left: Math.min(W - 60, Math.max(60, x(activo))), top: y(vs[activo]) } : undefined} aria-hidden="true">
        {activo != null && `${nom(activo)} · ${vs[activo]} ${plural(vs[activo], "visita", "visitas")}`}
      </div>
      {ancho != null && (
        <svg width={W} height={H} role="img" aria-label={etiqueta}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pL} x2={W - pR} y1={y(t)} y2={y(t)} stroke={t ? "var(--track)" : "var(--line)"} />
              <text x={pL - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--grey)" style={F}>{t}</text>
            </g>
          ))}
          {etiquetas.map((m, i) => (
            <text key={i} x={x(i)} y={H - 4} textAnchor="middle" fontSize="11" style={F} fontWeight={i === cur ? 700 : undefined} fill={i === cur ? "var(--purple)" : i > cur ? "#C9C0CF" : "var(--grey)"}>
              {angosto ? (m[0] ?? "").toUpperCase() : mayus(m)}
            </text>
          ))}
          <path d={`${linea} L${x(cur)} ${y0} L${x(0)} ${y0} Z`} fill="var(--purple)" fillOpacity=".07" />
          <path d={linea} fill="none" stroke="var(--purple)" strokeWidth="1.8" strokeLinejoin="round" />
          {cur > 0 && (
            <>
              <line x1={pL} x2={W - pR} y1={y(prom)} y2={y(prom)} stroke="var(--purple)" strokeOpacity=".55" strokeWidth="1.3" strokeDasharray="5 4" />
              <text x={W - pR + 6} y={y(prom) + 4} fontSize="11" fontWeight="700" fill="var(--purple)" style={F}>Prom. {fmt(prom)}</text>
            </>
          )}
          <circle cx={x(cur)} cy={y(vs[cur])} r="4" fill="var(--purple)" stroke="#fff" strokeWidth="2" />
          <text x={x(cur)} y={y(vs[cur]) - 10} textAnchor="middle" fontSize="12" fontWeight="700" fill="var(--ink)" style={{ fontFamily: "Outfit,sans-serif" }}>{vs[cur]}</text>
          <line x1={activo != null ? x(activo) : 0} x2={activo != null ? x(activo) : 0} y1={pT} y2={y0} stroke="var(--lilac)" opacity={activo != null ? 1 : 0} />
          {vs.map((v, i) => (
            <rect
              key={i}
              className="hit"
              tabIndex={0}
              x={x(i) - medio}
              y={pT}
              width={medio * 2}
              height={y0 - pT}
              fill="transparent"
              aria-label={`${nom(i)}: ${v} ${plural(v, "visita", "visitas")}`}
              onMouseEnter={() => setActivo(i)}
              onFocus={() => setActivo(i)}
              onMouseLeave={() => setActivo(null)}
              onBlur={() => setActivo(null)}
            />
          ))}
        </svg>
      )}
    </div>
  );
}

/** Nombres largos de los meses a partir de etiquetas cortas («nov» → «noviembre»). */
export const nombresMeses = (cortas: string[]) => cortas.map((m) => MESES_L.find((l) => l.startsWith(m.toLowerCase().slice(0, 3))) ?? m);

export interface SegDona {
  nombre: string;
  n: number;
  color: string;
  extra?: string;
}

/** Dona con leyenda; pasar sobre un ítem resalta su arco (prototipo: donutSVG + .pc-dn.hi). */
export function Dona({ segs: segsIn, total: totalIn, centro, etiquetaCentro, tam = 156, vacio }: { segs: SegDona[]; total: number; centro: string | number; etiquetaCentro: string; tam?: number; vacio?: { titulo?: string; texto?: string } }) {
  const [res, setRes] = useState<number | null>(null);
  const segs = segsIn.map((sg) => ({ ...sg, n: num(sg.n) })).filter((sg) => sg.n > 0);
  const total = num(totalIn);
  if (!segs.length || total <= 0) return <GraficoVacio titulo={vacio?.titulo} texto={vacio?.texto} />;
  const R = tam * 0.42, Wd = tam * 0.136, c = tam / 2, gap = segs.length > 1 ? 0.035 : 0;
  const pt = (a: number) => [c + R * Math.sin(a), c - R * Math.cos(a)] as const;
  let a0 = 0;
  const arcos = segs.map((sg, i) => {
    const a1 = a0 + (sg.n / Math.max(1, total)) * Math.PI * 2;
    const s1 = a0 + gap / 2;
    const e1 = Math.max(s1 + 0.001, Math.min(a1 - gap / 2, s1 + Math.PI * 2 - 0.0001));
    const [x1, y1] = pt(s1);
    const [x2, y2] = pt(e1);
    a0 = a1;
    return { i, sg, d: `M${x1.toFixed(2)} ${y1.toFixed(2)} A${R} ${R} 0 ${e1 - s1 > Math.PI ? 1 : 0} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}` };
  });
  const sobre = (e: React.SyntheticEvent) => {
    const k = (e.target as Element).closest("[data-k]")?.getAttribute("data-k");
    setRes(k != null ? Number(k) : null);
  };
  return (
    <div className={"pc-dn" + (res != null ? " hi" : "")} onMouseOver={sobre} onFocus={sobre} onMouseLeave={() => setRes(null)} onBlur={() => setRes(null)}>
      <div>
        <svg width={tam} height={tam} viewBox={`0 0 ${tam} ${tam}`} role="img" aria-label={etiquetaCentro}>
          {total > 0 ? (
            arcos.map(({ i, sg, d }) => (
              <path key={i} data-k={i} className={res === i ? "on" : undefined} d={d} fill="none" stroke={sg.color} strokeWidth={Wd}>
                <title>{`${sg.nombre}: ${sg.n}`}</title>
              </path>
            ))
          ) : (
            <circle cx={c} cy={c} r={R} fill="none" stroke="var(--track)" strokeWidth={Wd} />
          )}
          <text x={c} y={c + 6} textAnchor="middle" fontSize="34" fontWeight="600" fill="var(--ink)" style={{ fontFamily: "Outfit,sans-serif" }}>{centro}</text>
          <text x={c} y={c + 26} textAnchor="middle" fontSize="12" fill="var(--muted)" style={{ fontFamily: "Figtree,sans-serif" }}>{etiquetaCentro}</text>
        </svg>
      </div>
      <ul className="pc-lg">
        {segs.map((sg, i) => (
          <li key={i}>
            <div data-k={i} tabIndex={0}>
              <i style={{ background: sg.color }} />
              <span className="nm">
                {sg.nombre}
                {sg.extra && <small> {sg.extra}</small>}
              </span>
              <b>{sg.n}</b>
              <span className="pct">{Math.round((sg.n / Math.max(1, total)) * 100)}%</span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Barras horizontales (.ad-hb): nombre, barra, valor y porcentaje. */
export function BarrasH({ filas: filasIn, total, vacio }: { filas: { nombre: string; n: number; otro?: boolean }[]; total: number; vacio?: { titulo?: string; texto?: string } }) {
  const filas = filasIn.map((f) => ({ ...f, n: num(f.n) }));
  if (!filas.some((f) => f.n > 0)) return <GraficoVacio titulo={vacio?.titulo} texto={vacio?.texto} />;
  const max = Math.max(1, ...filas.filter((f) => !f.otro).map((f) => f.n));
  return (
    <ol className="ad-hb">
      {filas.map((f, i) => (
        <li key={i} className={f.otro ? "otro" : undefined}>
          <span className="n">{f.nombre}</span>
          <span className="bar"><i style={{ width: `${((Math.min(f.n, max) / max) * 100).toFixed(1)}%` }} /></span>
          <b>{f.n}</b>
          <span className="p">{Math.round((f.n / Math.max(1, num(total))) * 100)}%</span>
        </li>
      ))}
    </ol>
  );
}

/** Barra apilada con su leyenda (.ad-stack + .ad-sl). */
export function Apilada({ tramos: tramosIn, etiqueta, vacio }: { tramos: [string, number, string][]; etiqueta: string; vacio?: { titulo?: string; texto?: string } }) {
  const tramos = tramosIn.map(([l, n, c]): [string, number, string] => [l, num(n), c]);
  const tot = tramos.reduce((a, t) => a + t[1], 0);
  if (!tot) return <GraficoVacio titulo={vacio?.titulo} texto={vacio?.texto} />;
  return (
    <>
      <div className="ad-stack" role="img" aria-label={`${etiqueta}: ${tramos.map(([l, n]) => `${l} ${n}`).join(", ")}`}>
        {tot ? tramos.filter((t) => t[1]).map(([l, n, c]) => <i key={l} style={{ width: `${(n / tot) * 100}%`, background: c }} title={`${l}: ${n}`} />) : <i style={{ width: "100%", background: "var(--track)" }} />}
      </div>
      <ul className="ad-sl">
        {tramos.map(([l, n, c]) => (
          <li key={l}>
            <span><i style={{ background: c }} />{l}</span>
            <b>{n}</b>
          </li>
        ))}
      </ul>
    </>
  );
}
