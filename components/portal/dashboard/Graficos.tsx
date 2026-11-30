"use client";
import { useEffect, useRef, useState } from "react";
import { MESES, MESES_L } from "@/lib/datos/reglas/fechas";
import { plural } from "@/lib/datos/reglas/texto";

// Gráficos del dashboard del cliente, en SVG propio como el prototipo
// (drawLine y renderDonut): mismas medidas, colores y textos.

const fmt = (n: number) => n.toLocaleString("es-CL", { maximumFractionDigits: 1 });
const nice = (n: number) => [1, 2, 4, 5, 10, 20, 25, 50, 100, 200, 250, 500].find((x) => x >= n) ?? Math.ceil(n / 500) * 500;
const mayus = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Ancho del contenedor; se vuelve a medir al cambiar de tamaño (prototipo: ResizeObserver con 80 ms). */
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

// ── Visitas por mes ─────────────────────────────────────────────────────────
export function GraficoMeses({ porMes, mesActual, anio }: { porMes: number[]; mesActual: number; anio: number }) {
  const [ref, ancho] = useAncho<HTMLDivElement>();
  const [activo, setActivo] = useState<number | null>(null);
  const cerrados = porMes.slice(0, mesActual);
  const prom = cerrados.length ? cerrados.reduce((a, b) => a + b, 0) / cerrados.length : 0;
  const total = porMes.slice(0, mesActual + 1).reduce((a, b) => a + b, 0);
  const sobre = cerrados.filter((v) => v > prom).length;
  const mes = MESES_L[mesActual];
  const nMes = porMes[mesActual];

  return (
    <section className="card pc-chart" aria-labelledby="chT">
      <div className="pc-ch-h">
        <div>
          <h2 className="pc-h2" id="chT">Visitas por mes</h2>
          <div className="pc-sub">Visitas realizadas en tus sucursales durante {anio}.</div>
        </div>
        <span className="pc-badge">{mayus(mes)} en curso</span>
      </div>
      <div className="pc-plot" ref={ref} style={ancho == null ? { height: 200 } : undefined}>
        {ancho != null && <Linea W={Math.max(260, ancho)} porMes={porMes} cur={mesActual} prom={prom} anio={anio} activo={activo} setActivo={setActivo} />}
      </div>
      <p className="pc-note">
        La línea punteada es el promedio de los meses cerrados (<b>{fmt(prom)}</b>). {sobre} {plural(sobre, "mes quedó", "meses quedaron")} sobre el promedio; {mes} ya lleva <b>{nMes}</b> {plural(nMes, "visita", "visitas")}. Total del año: <b>{total}</b>.
      </p>
    </section>
  );
}

interface PropsLinea {
  W: number;
  porMes: number[];
  cur: number;
  prom: number;
  anio: number;
  activo: number | null;
  setActivo: (i: number | null) => void;
}

function Linea({ W, porMes, cur, prom, anio, activo, setActivo }: PropsLinea) {
  const H = 200;
  const angosto = W < 480;
  const pL = 26, pR = angosto ? 50 : 60, pT = 10, pB = 24;
  const vals = porMes.slice(0, cur + 1);
  const tick = nice(Math.ceil((Math.max(...vals, prom, 1) * 1.05) / 3));
  const top = tick * 3;
  const x = (i: number) => pL + ((W - pL - pR) * i) / 11;
  const y = (v: number) => pT + (H - pT - pB) * (1 - v / top);
  const y0 = y(0);
  const pts = vals.map((v, i) => [x(i), y(v)] as const);
  const linea = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
  const ya = y(prom);
  const [ex, ey] = pts[cur];
  const medio = (W - pL - pR) / 22;
  const F = { fontFamily: "Figtree,sans-serif" };
  const ticks: number[] = [];
  for (let t = 0; t <= top; t += tick) ticks.push(t);

  return (
    <>
      <div
        className={"pc-tip" + (activo != null ? " on" : "")}
        style={activo != null ? { left: Math.min(W - 60, Math.max(60, x(activo))), top: y(porMes[activo]) } : undefined}
        aria-hidden="true"
      >
        {activo != null && `${mayus(MESES_L[activo])} · ${porMes[activo]} ${plural(porMes[activo], "visita", "visitas")}`}
      </div>
      <svg width={W} height={H} role="img" aria-label={`Visitas por mes en ${anio}`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pL} x2={W - pR} y1={y(t)} y2={y(t)} stroke={t ? "var(--track)" : "var(--line)"} />
            <text x={pL - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--grey)" style={F}>{t}</text>
          </g>
        ))}
        {MESES.map((m, i) => (
          <text key={m} x={x(i)} y={H - 4} textAnchor="middle" fontSize="11" style={F} fontWeight={i === cur ? 700 : undefined} fill={i === cur ? "var(--purple)" : i > cur ? "#C9C0CF" : "var(--grey)"}>
            {angosto ? m[0] : m}
          </text>
        ))}
        <path d={`${linea} L${x(cur).toFixed(1)} ${y0} L${x(0)} ${y0} Z`} fill="var(--purple)" fillOpacity=".07" />
        <path d={linea} fill="none" stroke="var(--purple)" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />
        <line x1={pL} x2={W - pR} y1={ya} y2={ya} stroke="var(--purple)" strokeOpacity=".55" strokeWidth="1.3" strokeDasharray="5 4" />
        <text x={W - pR + 6} y={ya + 4} fontSize="11" fontWeight="700" fill="var(--purple)" style={F}>Prom. {fmt(prom)}</text>
        <circle cx={ex} cy={ey} r="4" fill="var(--purple)" stroke="#fff" strokeWidth="2" />
        <text x={ex} y={ey - 10} textAnchor="middle" fontSize="12" fontWeight="700" fill="var(--ink)" style={{ fontFamily: "Outfit,sans-serif" }}>{vals[cur]}</text>
        <line x1={activo != null ? x(activo) : 0} x2={activo != null ? x(activo) : 0} y1={pT} y2={y0} stroke="var(--lilac)" strokeWidth="1" opacity={activo != null ? 1 : 0} />
        <circle cx={activo != null ? x(activo) : 0} cy={activo != null ? y(porMes[activo]) : 0} r="3.5" fill="#fff" stroke="var(--purple)" strokeWidth="2" opacity={activo != null && activo !== cur ? 1 : 0} />
        {vals.map((v, i) => (
          <rect
            key={i}
            className="hit"
            tabIndex={0}
            x={x(i) - medio}
            y={pT}
            width={medio * 2}
            height={y0 - pT}
            fill="transparent"
            aria-label={`${MESES_L[i]}: ${v} ${plural(v, "visita", "visitas")}`}
            onMouseEnter={() => setActivo(i)}
            onFocus={() => setActivo(i)}
            onMouseLeave={() => setActivo(null)}
            onBlur={() => setActivo(null)}
          />
        ))}
      </svg>
    </>
  );
}

// ── Visitas por sucursal ────────────────────────────────────────────────────
export interface Segmento {
  /** null = «Otras» (no filtra). */
  id: string | null;
  n: number;
  color: string;
  nombre: string;
  /** Nombre completo (title del botón). */
  titulo?: string;
  extra?: string;
}

interface PropsDonut {
  segmentos: Segmento[];
  total: number;
  anio: number;
  badge: string;
  onElegir: (id: string) => void;
}

export function Donut({ segmentos, total, anio, badge, onElegir }: PropsDonut) {
  const [resaltado, setResaltado] = useState<number | null>(null);
  const S0 = 176, R = 74, Wd = 24, c = S0 / 2;
  const gap = segmentos.length > 1 ? 0.035 : 0;
  const pt = (a: number) => [c + R * Math.sin(a), c - R * Math.cos(a)] as const;
  let a0 = 0;
  const arcos = segmentos.map((sg, i) => {
    const a1 = a0 + (sg.n / total) * Math.PI * 2;
    const s1 = a0 + gap / 2;
    // Un solo segmento ocupa toda la vuelta: se dibuja casi completo (un arco SVG no cierra 360°).
    const e1 = Math.max(s1 + 0.001, Math.min(a1 - gap / 2, s1 + Math.PI * 2 - 0.0001));
    const [x1, y1] = pt(s1);
    const [x2, y2] = pt(e1);
    a0 = a1;
    return { i, sg, d: `M${x1.toFixed(2)} ${y1.toFixed(2)} A${R} ${R} 0 ${e1 - s1 > Math.PI ? 1 : 0} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}` };
  });
  const sobre = (e: React.SyntheticEvent) => {
    const k = (e.target as Element).closest("[data-k]")?.getAttribute("data-k");
    setResaltado(k != null ? Number(k) : null);
  };

  return (
    <section className="card pc-chart" aria-labelledby="dT">
      <div className="pc-ch-h">
        <div>
          <h2 className="pc-h2" id="dT">Visitas por sucursal</h2>
          <div className="pc-sub">Toca una sucursal para verla en la tabla.</div>
        </div>
        <span className="pc-badge">{badge}</span>
      </div>
      <div className={"pc-dn" + (resaltado != null ? " hi" : "")} onMouseOver={sobre} onFocus={sobre} onMouseLeave={() => setResaltado(null)} onBlur={() => setResaltado(null)}>
        <div>
          <svg width={S0} height={S0} viewBox={`0 0 ${S0} ${S0}`} role="img" aria-label="Visitas por sucursal">
            {total > 0 &&
              arcos.map(({ i, sg, d }) => (
                <path key={i} data-k={i} className={resaltado === i ? "on" : undefined} d={d} fill="none" stroke={sg.color} strokeWidth={Wd}>
                  <title>{`${sg.nombre}: ${sg.n}`}</title>
                </path>
              ))}
            {total === 0 && <circle cx={c} cy={c} r={R} fill="none" stroke="var(--track)" strokeWidth={Wd} />}
            <text x={c} y={c + 6} textAnchor="middle" fontSize="34" fontWeight="600" fill="var(--ink)" style={{ fontFamily: "Outfit,sans-serif" }}>{total}</text>
            <text x={c} y={c + 26} textAnchor="middle" fontSize="12" fill="var(--muted)" style={{ fontFamily: "Figtree,sans-serif" }}>{plural(total, "visita", "visitas")} en {anio}</text>
          </svg>
        </div>
        <ul className="pc-lg">
          {segmentos.map((sg, i) => {
            const interior = (
              <>
                <i style={{ background: sg.color }} />
                <span className="nm">{sg.nombre}{sg.extra && <small>{sg.extra}</small>}</span>
                <b>{sg.n}</b>
                <span className="pct">{Math.round((sg.n / total) * 100)}%</span>
              </>
            );
            return (
              <li key={i}>
                {sg.id ? (
                  <button type="button" data-k={i} title={sg.titulo} onClick={() => onElegir(sg.id!)}>{interior}</button>
                ) : (
                  <div data-k={i}>{interior}</div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
