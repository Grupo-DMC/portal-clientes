"use client";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { DIA_MS, MESES_L, deTexto, dmy } from "@/lib/datos/reglas/fechas";
import { IcCalendario, IcDer, IcIzq } from "./Iconos";

// Selector de fechas compartido del prototipo (dpCal): un día o un rango, con
// atajos opcionales, puntos en los días con datos, mínimo/máximo, flechas del
// teclado, Limpiar/Aplicar/Hoy. Se abre junto al botón (fijo en pantallas
// chicas), se cierra con Escape o al tocar afuera y devuelve el foco.
// Y el calendario mensual de agenda (Trabajos planificados: .tp-grid).

// ── «Hoy» del sistema (DEMO_HOY en el demo): lo baja el layout ──────────────
const CtxHoy = createContext<string>("2026-11-25");
export const ProveedorHoy = ({ hoy, children }: { hoy: string; children: React.ReactNode }) => <CtxHoy.Provider value={hoy}>{children}</CtxHoy.Provider>;
/** Hoy a medianoche (hora local). */
export function useHoy(): Date {
  return deTexto(useContext(CtxHoy));
}

const MES3 = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const dia0 = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** «3 nov – 25 nov 2026» (prototipo rangoTxt). */
export function textoRango(a: Date, b: Date | null) {
  const f = (d: Date, y: boolean) => `${d.getDate()} ${MES3[d.getMonth()]}${y ? " " + d.getFullYear() : ""}`;
  if (!b || +a === +b) return f(a, true);
  return `${f(a, a.getFullYear() !== b.getFullYear())} – ${f(b, true)}`;
}

export interface Atajo {
  etiqueta: string;
  rango: () => [Date, Date];
}

export interface PropsCalendario {
  modo: "dia" | "rango";
  a: Date | null;
  b: Date | null;
  min?: Date;
  max?: Date;
  /** Días marcados con un punto («con visitas»). */
  puntos?: Set<number>;
  atajos?: Atajo[];
  onAplicar: (a: Date | null, b: Date | null) => void;
}

/** El calendario en sí (.vc + .vc-f), sin el contenedor flotante. */
export function Calendario({ modo, a: a0, b: b0, min, max, puntos, atajos, onAplicar }: PropsCalendario) {
  const hoy = useHoy();
  const rango = modo === "rango";
  const [a, setA] = useState<Date | null>(a0 ? dia0(a0) : null);
  const [b, setB] = useState<Date | null>(b0 ? dia0(b0) : rango ? (a0 ? dia0(a0) : null) : null);
  const ref0 = b ?? a ?? (max && max < hoy ? max : hoy);
  const [y, setY] = useState(ref0.getFullYear());
  const [m, setM] = useState(ref0.getMonth());
  const [focoDia, setFocoDia] = useState<number | null>(null);
  const grid = useRef<HTMLDivElement>(null);

  const tMax = max ? +dia0(max) : Infinity;
  const tMin = min ? +dia0(min) : -Infinity;
  const hoy0 = +dia0(hoy);
  const primero = new Date(y, m, 1);
  const off = (primero.getDay() + 6) % 7;
  const nd = new Date(y, m + 1, 0).getDate();
  const finMes = +new Date(y, m + 1, 0);
  const iniMes = +new Date(y, m, 1);
  const ta = a ? +a : null;
  const tb = b ? +b : null;

  useEffect(() => {
    if (focoDia == null) return;
    grid.current?.querySelector<HTMLButtonElement>(`[data-dpd="${focoDia}"]:not(:disabled)`)?.focus({ preventScroll: true });
  }, [focoDia, y, m]);

  const mover = (dm: number) => {
    let nm = m + dm;
    let ny = y;
    if (nm < 0) {
      nm = 11;
      ny--;
    }
    if (nm > 11) {
      nm = 0;
      ny++;
    }
    setM(nm);
    setY(ny);
  };

  const tocar = (f: Date) => {
    if (!rango) return onAplicar(f, f);
    if (!a || b) {
      setA(f);
      setB(null);
    } else if (f < a) {
      setB(a);
      setA(f);
    } else setB(f);
    setFocoDia(+f);
  };

  const tecla = (e: React.KeyboardEvent, t: number) => {
    const paso = ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 } as Record<string, number>)[e.key];
    if (!paso) return;
    e.preventDefault();
    const f = new Date(t);
    f.setDate(f.getDate() + paso);
    if (f.getMonth() !== m || f.getFullYear() !== y) {
      setY(f.getFullYear());
      setM(f.getMonth());
    }
    setFocoDia(+f);
  };

  const yMin = min ? min.getFullYear() : hoy.getFullYear() - 15;
  const yMax = max ? max.getFullYear() : hoy.getFullYear() + 1;
  const preAct = (atajos ?? []).find((p) => {
    const [x, z] = p.rango();
    return ta === +dia0(x) && tb === +dia0(z);
  });
  const sel = rango ? (!a ? "Elige el día de inicio" : !b ? "Ahora elige el día final" : textoRango(a, b)) : a ? dmy(a) : "Elige un día";
  const celdas: React.ReactNode[] = [];
  for (let i = 0; i < off; i++) celdas.push(<button key={"o" + i} type="button" className="vc-d out" tabIndex={-1} disabled />);
  for (let d = 1; d <= nd; d++) {
    const t = +new Date(y, m, d);
    const fuera = t > tMax || t < tMin;
    const cls = ["vc-d", t === hoy0 && "hoy", ta && t === ta && "a", (tb ? t === tb : ta && t === ta) && "b", rango && ta && tb && t > ta && t < tb && "in"].filter(Boolean).join(" ");
    const punto = puntos?.has(t);
    celdas.push(
      <button
        key={t}
        type="button"
        className={cls}
        data-dpd={t}
        disabled={fuera}
        tabIndex={(ta ? t === ta : t === hoy0) || (!ta && d === 1 && (hoy0 < iniMes || hoy0 > finMes)) ? 0 : -1}
        aria-label={`${d} de ${MESES_L[m]} de ${y}${punto ? ", con visitas" : ""}`}
        onClick={() => tocar(new Date(t))}
        onKeyDown={(e) => tecla(e, t)}
      >
        <span>{d}</span>
        {punto && <i />}
      </button>
    );
  }
  return (
    <>
      <div className={"vc" + (atajos?.length ? "" : " solo")}>
        {!!atajos?.length && (
          <div className="vc-pre">
            {atajos.map((p) => (
              <button
                key={p.etiqueta}
                type="button"
                aria-pressed={preAct === p}
                onClick={() => {
                  const [x, z] = p.rango();
                  onAplicar(dia0(x), dia0(z));
                }}
              >
                {p.etiqueta}
              </button>
            ))}
          </div>
        )}
        <div className="vc-main">
          <div className="vc-h">
            <button type="button" className="vc-nav" aria-label="Mes anterior" disabled={iniMes <= tMin} onClick={() => mover(-1)}>
              <IcIzq tam={14} />
            </button>
            {rango ? (
              <b>
                {cap(MESES_L[m])} {y}
              </b>
            ) : (
              <span className="dp-sel">
                <select aria-label="Mes" value={m} onChange={(e) => setM(Number(e.target.value))}>
                  {MESES_L.map((x, i) => (
                    <option key={x} value={i}>
                      {cap(x)}
                    </option>
                  ))}
                </select>
                <select aria-label="Año" value={y} onChange={(e) => setY(Number(e.target.value))}>
                  {Array.from({ length: yMax - yMin + 1 }, (_, i) => yMax - i).map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </span>
            )}
            <button type="button" className="vc-nav" aria-label="Mes siguiente" disabled={finMes >= tMax} onClick={() => mover(1)}>
              <IcDer tam={14} />
            </button>
          </div>
          <div className="vc-g" ref={grid}>
            {["L", "M", "M", "J", "V", "S", "D"].map((w, i) => (
              <span key={i} className="wd">
                {w}
              </span>
            ))}
            {celdas}
          </div>
        </div>
      </div>
      <div className="vc-f">
        <small>{sel}</small>
        <div>
          <button type="button" className="btn-out sm" onClick={() => onAplicar(null, null)}>
            Limpiar
          </button>
          {rango ? (
            <button type="button" className="btn-pri sm" disabled={!a} onClick={() => a && onAplicar(a, b ?? a)}>
              Aplicar
            </button>
          ) : (
            hoy0 <= tMax &&
            hoy0 >= tMin && (
              <button type="button" className="btn-pri sm" onClick={() => onAplicar(dia0(hoy), dia0(hoy))}>
                Hoy
              </button>
            )
          )}
        </div>
      </div>
    </>
  );
}

interface PropsSelector extends Omit<PropsCalendario, "onAplicar"> {
  onAplicar: (a: Date | null, b: Date | null) => void;
  /** Botón disparador; sin él, un campo con el aspecto de input (.dp-in). */
  disparador?: (p: { abierto: boolean; abrir: () => void; ref: React.RefObject<HTMLButtonElement | null> }) => React.ReactNode;
  placeholder?: string;
  id?: string;
  etiqueta?: string;
}

/** Selector flotante (.pc-menu.vs-cal.dp-cal). */
export function SelectorFechas({ disparador, placeholder = "Elige una fecha", id, etiqueta, ...cal }: PropsSelector) {
  const [abierto, setAbierto] = useState(false);
  const boton = useRef<HTMLButtonElement>(null);
  const caja = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left?: number; top?: number }>({});

  const ubicar = useCallback(() => {
    const el = caja.current;
    const b = boton.current;
    if (!el || !b) return;
    if (innerWidth <= 640) return setPos({});
    const r = b.getBoundingClientRect();
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    setPos({
      left: Math.max(8, Math.min(innerWidth - w - 8, r.left)),
      top: r.bottom + 6 + h > innerHeight - 8 && r.top - h - 6 > 8 ? r.top - h - 6 : Math.min(r.bottom + 6, innerHeight - h - 8),
    });
  }, []);

  useLayoutEffect(() => {
    if (abierto) ubicar();
  }, [abierto, ubicar]);

  useEffect(() => {
    if (!abierto) return;
    const t = setTimeout(() => {
      const el = caja.current;
      (el?.querySelector<HTMLButtonElement>(".vc-d.a:not(:disabled)") || el?.querySelector<HTMLButtonElement>(".vc-d.hoy:not(:disabled)") || el?.querySelector<HTMLButtonElement>(".vc-d:not(:disabled):not(.out)"))?.focus({ preventScroll: true });
    }, 10);
    const clic = (e: MouseEvent) => {
      if (!caja.current?.contains(e.target as Node) && !boton.current?.contains(e.target as Node)) setAbierto(false);
    };
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setAbierto(false);
        boton.current?.focus();
      }
    };
    const mover = () => ubicar();
    document.addEventListener("mousedown", clic, true);
    document.addEventListener("keydown", tecla, true);
    addEventListener("resize", mover);
    addEventListener("scroll", mover, true);
    return () => {
      clearTimeout(t);
      document.removeEventListener("mousedown", clic, true);
      document.removeEventListener("keydown", tecla, true);
      removeEventListener("resize", mover);
      removeEventListener("scroll", mover, true);
    };
  }, [abierto, ubicar]);

  const aplicar = (a: Date | null, b: Date | null) => {
    setAbierto(false);
    boton.current?.focus();
    cal.onAplicar(a, b);
  };
  const texto = cal.a ? (cal.modo === "rango" ? textoRango(cal.a, cal.b) : dmy(cal.a)) : null;
  return (
    <>
      {disparador ? (
        disparador({ abierto, abrir: () => setAbierto(!abierto), ref: boton })
      ) : (
        <button ref={boton} id={id} type="button" className="input dp-in" aria-haspopup="dialog" aria-expanded={abierto} aria-label={etiqueta} onClick={() => setAbierto(!abierto)}>
          <span className={texto ? undefined : "ph"}>{texto ?? placeholder}</span>
          <IcCalendario />
        </button>
      )}
      {abierto && (
        <div ref={caja} className="pc-menu vs-cal dp-cal on" role="dialog" aria-label={cal.modo === "rango" ? "Elegir fechas" : "Elegir fecha"} style={pos}>
          <Calendario {...cal} onAplicar={aplicar} />
        </div>
      )}
    </>
  );
}

// ── Calendario mensual de agenda (Trabajos planificados) ────────────────────
export interface EventoAgenda {
  id: string;
  inicio: Date;
  color: string;
  /** Texto corto en la celda (hora en negrita + lugar). */
  hora?: string;
  texto: string;
}

interface PropsAgenda {
  anio: number;
  mes: number;
  eventos: EventoAgenda[];
  seleccionado: number | null;
  onMes: (anio: number, mes: number) => void;
  onDia: (t: number) => void;
  leyenda: { color: string; texto: string }[];
  /** Detalle del día elegido (o el aviso «Toca un día…»). */
  detalle: React.ReactNode;
}

export function CalendarioMes({ anio: y, mes: m, eventos, seleccionado, onMes, onDia, leyenda, detalle }: PropsAgenda) {
  const hoy = +dia0(useHoy());
  const primero = new Date(y, m, 1);
  const off = (primero.getDay() + 6) % 7;
  const nd = new Date(y, m + 1, 0).getDate();
  const porDia = (d: number) => eventos.filter((x) => x.inicio.getFullYear() === y && x.inicio.getMonth() === m && x.inicio.getDate() === d).sort((a, b) => +a.inicio - +b.inicio);
  const mover = (dm: number) => {
    const f = new Date(y, m + dm, 1);
    onMes(f.getFullYear(), f.getMonth());
  };
  const celdas: React.ReactNode[] = [];
  for (let i = 0; i < off; i++) celdas.push(<span key={"o" + i} className="tp-c out" />);
  for (let d = 1; d <= nd; d++) {
    const t = +new Date(y, m, d);
    const es = porDia(d);
    celdas.push(
      <button
        key={t}
        type="button"
        className={["tp-c", t === hoy && "hoy", seleccionado === t && "sel", t < hoy && "pas"].filter(Boolean).join(" ")}
        aria-label={`${d} de ${MESES_L[m]}: ${es.length ? es.length + " trabajos" : "sin trabajos"}`}
        onClick={() => onDia(t)}
      >
        <span className="n">{d}</span>
        {es.slice(0, 3).map((x) => (
          <span key={x.id} className="tp-ev" style={{ "--c": x.color } as React.CSSProperties}>
            {x.hora && <b>{x.hora}</b>} {x.texto}
          </span>
        ))}
        {es.length > 3 && <span className="tp-more">+{es.length - 3} más</span>}
        <span className="tp-dots">
          {es.slice(0, 4).map((x) => (
            <i key={x.id} style={{ background: x.color }} />
          ))}
        </span>
      </button>
    );
  }
  return (
    <>
      <div className="tp-ch">
        <div className="tp-nav">
          <button type="button" className="pc-ib" aria-label="Mes anterior" onClick={() => mover(-1)}>
            <IcIzq />
          </button>
          <h3>
            {cap(MESES_L[m])} {y}
          </h3>
          <button type="button" className="pc-ib" aria-label="Mes siguiente" onClick={() => mover(1)}>
            <IcDer />
          </button>
          <button
            type="button"
            className="btn-out sm"
            onClick={() => {
              const h = new Date(hoy);
              onMes(h.getFullYear(), h.getMonth());
              onDia(hoy);
            }}
          >
            Hoy
          </button>
        </div>
        <div className="tp-ley">
          {leyenda.map((l) => (
            <span key={l.texto}>
              <i style={{ background: l.color }} />
              {l.texto}
            </span>
          ))}
        </div>
      </div>
      <div className="tp-grid">
        {["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"].map((w) => (
          <span key={w} className="tp-wd">
            {w}
          </span>
        ))}
        {celdas}
      </div>
      {detalle}
    </>
  );
}

export { DIA_MS };
