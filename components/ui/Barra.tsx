"use client";
import { useEffect, useId, useRef, useState } from "react";
import { IcAbajo, IcBuscar, IcFiltros, IcQuitar } from "./Iconos";

// Piezas de la barra de herramientas del prototipo (.ms-bar): buscador con el
// atajo «/», menú «Filtros» con su contador, orden, chips de filtros activos,
// pestañas, segmentado y estado vacío.

// ── Buscador ────────────────────────────────────────────────────────────────
interface PropsBuscador {
  valor: string;
  onCambio: (v: string) => void;
  placeholder: string;
  etiqueta?: string;
  /** Muestra la tecla «/» y responde al atajo (una sola vista por pantalla). */
  atajo?: boolean;
  id?: string;
}

/** Atajo «/»: enfoca el buscador de la vista si el foco no está escribiendo en otro campo. */
export function Buscador({ valor, onCambio, placeholder, etiqueta, atajo = true, id }: PropsBuscador) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!atajo) return;
    const fn = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      const a = document.activeElement as HTMLElement | null;
      if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
      if (document.querySelector(".vs-sheet:not([hidden]), .ed-mo:not([hidden])")) return;
      e.preventDefault();
      ref.current?.focus();
    };
    document.addEventListener("keydown", fn);
    return () => document.removeEventListener("keydown", fn);
  }, [atajo]);
  return (
    <label className="ms-search">
      <IcBuscar />
      <input
        ref={ref}
        id={id}
        type="search"
        value={valor}
        onChange={(e) => onCambio(e.target.value)}
        placeholder={placeholder}
        aria-label={etiqueta ?? placeholder}
        autoComplete="off"
      />
      {atajo && <kbd aria-hidden="true">/</kbd>}
    </label>
  );
}

// ── Menú desplegable (.pc-dd > .pc-menu) ────────────────────────────────────
/** Abre/cierra un .pc-menu: clic afuera y Escape lo cierran y el foco vuelve al botón. */
export function useMenu() {
  const [abierto, setAbierto] = useState(false);
  const caja = useRef<HTMLDivElement>(null);
  const boton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!abierto) return;
    const clic = (e: MouseEvent) => {
      if (caja.current && !caja.current.contains(e.target as Node)) setAbierto(false);
    };
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setAbierto(false);
        boton.current?.focus();
      }
    };
    document.addEventListener("mousedown", clic);
    document.addEventListener("keydown", tecla);
    return () => {
      document.removeEventListener("mousedown", clic);
      document.removeEventListener("keydown", tecla);
    };
  }, [abierto]);
  return { abierto, setAbierto, caja, boton };
}

interface PropsFiltros {
  /** Filtros activos (sin contar el KPI): el número del botón. */
  cantidad: number;
  etiqueta?: string;
  children: React.ReactNode;
  onLimpiar: () => void;
}

export function MenuFiltros({ cantidad, etiqueta = "Filtros", children, onLimpiar }: PropsFiltros) {
  const m = useMenu();
  const id = useId();
  return (
    <div className="pc-dd" ref={m.caja}>
      <button ref={m.boton} type="button" className="btn-out ms-btn" aria-haspopup="true" aria-expanded={m.abierto} aria-controls={id} onClick={() => m.setAbierto(!m.abierto)}>
        <IcFiltros />
        Filtros
        {cantidad > 0 && <span className="ms-fn">{cantidad}</span>}
      </button>
      <div id={id} className={"pc-menu ms-fil" + (m.abierto ? " open" : "")} role="dialog" aria-label={etiqueta}>
        <div className="mh">
          <b>Filtros</b>
        </div>
        <div className="ms-f">
          {children}
          <button type="button" className="ms-clear" onClick={onLimpiar}>
            Limpiar filtros
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Orden ───────────────────────────────────────────────────────────────────
export function Orden({ valor, onCambio, opciones, etiqueta = "Ordenar" }: { valor: string; onCambio: (v: string) => void; opciones: [string, string][]; etiqueta?: string }) {
  return (
    <label className="ms-sel">
      <select value={valor} onChange={(e) => onCambio(e.target.value)} aria-label={etiqueta}>
        {opciones.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
      <IcAbajo />
    </label>
  );
}

// ── Chips de filtros activos ────────────────────────────────────────────────
export function Chips({ chips, onQuitar, onLimpiar }: { chips: { clave: string; texto: string }[]; onQuitar: (clave: string) => void; onLimpiar: () => void }) {
  if (!chips.length) return null;
  return (
    <div className="ms-chips">
      {chips.map((c) => (
        <button key={c.clave} type="button" className="ms-chip" onClick={() => onQuitar(c.clave)} aria-label={`Quitar filtro ${c.texto}`}>
          {c.texto}
          <IcQuitar />
        </button>
      ))}
      <button type="button" className="ms-clear" onClick={onLimpiar}>
        Limpiar todo
      </button>
    </div>
  );
}

// ── Pestañas (.nt-tabs) ─────────────────────────────────────────────────────
export function Pestanas({ pestanas, activa, onElegir, clase = "cu-tabs", etiqueta }: { pestanas: { clave: string; texto: string; cantidad?: number; alerta?: boolean }[]; activa: string; onElegir: (clave: string) => void; clase?: string; etiqueta?: string }) {
  return (
    <div className={"nt-tabs " + clase} role="tablist" aria-label={etiqueta}>
      {pestanas.map((p) => (
        <button key={p.clave} type="button" role="tab" aria-selected={activa === p.clave} onClick={() => onElegir(p.clave)}>
          {p.texto}
          {p.cantidad != null && <span className={p.alerta ? "al" : undefined}>{p.cantidad.toLocaleString("es-CL")}</span>}
        </button>
      ))}
    </div>
  );
}

// ── Segmentado (.pc-seg) ────────────────────────────────────────────────────
export function Segmentado({ opciones, valor, onCambio, etiqueta, clase }: { opciones: [string, string][]; valor: string; onCambio: (v: string) => void; etiqueta: string; clase?: string }) {
  return (
    <div className={"pc-seg" + (clase ? " " + clase : "")} role="group" aria-label={etiqueta}>
      {opciones.map(([v, l]) => (
        <button key={v} type="button" aria-pressed={valor === v} onClick={() => onCambio(v)}>
          {l}
        </button>
      ))}
    </div>
  );
}

// ── Estado vacío (.ms-empty) ────────────────────────────────────────────────
export function EstadoVacio({ titulo, children, onLimpiar }: { titulo: string; children?: React.ReactNode; onLimpiar?: () => void }) {
  return (
    <div className="ms-empty">
      <b>{titulo}</b>
      {children}
      {onLimpiar && (
        <>
          Prueba con otra búsqueda o{" "}
          <button type="button" className="ms-clear" onClick={onLimpiar} style={{ display: "inline", padding: 0 }}>
            limpia los filtros
          </button>
          .
        </>
      )}
    </div>
  );
}
