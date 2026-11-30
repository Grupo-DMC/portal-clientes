"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { IcMas } from "./Iconos";

// Menú de acciones «⋯» del prototipo (.ed-kb + #edMenu .pc-menu.ed-menu):
// role=menu, flechas arriba/abajo, Tab o Escape lo cierran, se ubica junto al
// botón y se reubica al hacer scroll. Y un hook para saber el ancho (tabla ↔ tarjetas).

export interface AccionMenu {
  clave: string;
  texto: string;
  icono?: React.ReactNode;
  peligro?: boolean;
  separadorAntes?: boolean;
  onClick: () => void;
}

export function MenuAcciones({ acciones, etiqueta, clase = "ed-kb" }: { acciones: AccionMenu[]; etiqueta: string; clase?: string }) {
  const [abierto, setAbierto] = useState(false);
  const boton = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    if (!abierto) return;
    const ubicar = () => {
      const b = boton.current;
      const mn = menu.current;
      if (!b || !mn) return;
      const r = b.getBoundingClientRect();
      if (r.bottom < 0 || r.top > innerHeight || !r.width) return setAbierto(false);
      const w = mn.offsetWidth;
      const h = mn.offsetHeight;
      setPos({ left: Math.max(8, Math.min(innerWidth - w - 8, r.right - w)), top: r.bottom + 6 + h > innerHeight - 8 && r.top - h - 6 > 8 ? r.top - h - 6 : r.bottom + 6 });
    };
    ubicar();
    addEventListener("scroll", ubicar, true);
    addEventListener("resize", ubicar);
    return () => {
      removeEventListener("scroll", ubicar, true);
      removeEventListener("resize", ubicar);
    };
  }, [abierto]);

  // El foco va al primer ítem cuando el menú ya está ubicado y visible.
  const ubicado = pos !== null;
  useEffect(() => {
    if (abierto && ubicado) menu.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus({ preventScroll: true });
  }, [abierto, ubicado]);

  useEffect(() => {
    if (!abierto) return;
    const clic = (e: MouseEvent) => {
      if (!menu.current?.contains(e.target as Node) && !boton.current?.contains(e.target as Node)) setAbierto(false);
    };
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setAbierto(false);
        boton.current?.focus();
      }
    };
    document.addEventListener("mousedown", clic, true);
    document.addEventListener("keydown", tecla);
    return () => {
      document.removeEventListener("mousedown", clic, true);
      document.removeEventListener("keydown", tecla);
    };
  }, [abierto]);

  const tecla = (e: React.KeyboardEvent) => {
    const items = [...(menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])];
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const i = items.indexOf(document.activeElement as HTMLButtonElement);
      items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
    }
    if (e.key === "Escape") {
      e.stopPropagation();
      setAbierto(false);
      boton.current?.focus();
    }
    if (e.key === "Tab") setAbierto(false);
  };

  return (
    <>
      <button
        ref={boton}
        type="button"
        className={clase}
        aria-label={etiqueta}
        aria-haspopup="menu"
        aria-expanded={abierto}
        onClick={(e) => {
          e.stopPropagation();
          if (abierto) setAbierto(false);
          else {
            setPos(null);
            setAbierto(true);
          }
        }}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && e.stopPropagation()}
      >
        <IcMas />
      </button>
      {abierto && (
        <div ref={menu} className="pc-menu ed-menu open" role="menu" aria-label="Acciones" style={pos ?? { visibility: "hidden" }} onKeyDown={tecla}>
          {acciones.map((a) => (
            <span key={a.clave} style={{ display: "contents" }}>
              {a.separadorAntes && <div className="sep" />}
              <button
                type="button"
                role="menuitem"
                className={a.peligro ? "dg" : undefined}
                onClick={() => {
                  setAbierto(false);
                  a.onClick();
                }}
              >
                {a.icono}
                {a.texto}
              </button>
            </span>
          ))}
        </div>
      )}
    </>
  );
}

/** true si la media query calza (p. ej. "(max-width:820px)" para pasar de tabla a tarjetas). */
export function useMedia(query: string): boolean {
  const [calza, setCalza] = useState(false);
  useEffect(() => {
    const mq = matchMedia(query);
    const fn = () => setCalza(mq.matches);
    fn();
    mq.addEventListener("change", fn);
    return () => mq.removeEventListener("change", fn);
  }, [query]);
  return calza;
}
