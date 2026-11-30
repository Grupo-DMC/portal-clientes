"use client";
import { useEffect, useId, useRef } from "react";
import { atraparTab, useDialogo } from "./foco";
import { IcCerrar, IcDer, IcIzq } from "./Iconos";

// Panel lateral del prototipo (.vs-ov + .vs-sheet): role=dialog modal, foco al
// abrir en «Cerrar», Tab atrapado, Escape cierra y el foco vuelve al botón que
// lo abrió. Opcional: anterior/siguiente, avatar y acciones extra en la cabecera.

export interface PropsPanelLateral {
  abierto: boolean;
  onCerrar: () => void;
  titulo: React.ReactNode;
  subtitulo?: React.ReactNode;
  children: React.ReactNode;
  pie?: React.ReactNode;
  /** Etiqueta del botón cerrar (prototipo: «Cerrar detalle», «Cerrar acta»…). */
  etiquetaCerrar?: string;
  anterior?: { onClick: () => void; deshabilitado?: boolean; etiqueta: string };
  siguiente?: { onClick: () => void; deshabilitado?: boolean; etiqueta: string };
  /** Avatar o logo a la izquierda del título (.cl-sh-h). */
  avatar?: React.ReactNode;
  accionesCabecera?: React.ReactNode;
  /** Clase extra del panel (p. ej. «qd-sheet», «ed-sheet», «nt-sheet»). */
  clase?: string;
  /** Contenido entre la cabecera y el cuerpo (p. ej. pestañas). */
  subcabecera?: React.ReactNode;
}

export function PanelLateral(p: PropsPanelLateral) {
  const raiz = useRef<HTMLElement>(null);
  const cerrar = useRef<HTMLButtonElement>(null);
  const idT = useId();
  useDialogo(p.abierto, raiz, cerrar);
  // Escape también cierra cuando el foco quedó fuera del panel (p. ej. en el body
  // tras cerrar un formulario abierto desde él): solo el panel de más arriba y si
  // no hay un modal encima.
  const onCerrar = p.onCerrar;
  useEffect(() => {
    if (!p.abierto) return;
    const fn = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector(".ed-mo")) return;
      const abiertos = [...document.querySelectorAll(".vs-sheet")];
      if (abiertos[abiertos.length - 1] !== raiz.current || raiz.current?.contains(document.activeElement)) return;
      onCerrar();
    };
    document.addEventListener("keydown", fn);
    return () => document.removeEventListener("keydown", fn);
  }, [p.abierto, onCerrar]);
  if (!p.abierto) return null;
  const titulo = (
    <div>
      <h2 id={idT}>{p.titulo}</h2>
      {p.subtitulo != null && <p>{p.subtitulo}</p>}
    </div>
  );
  return (
    <>
      <div className="vs-ov" onClick={p.onCerrar} />
      <aside
        ref={raiz}
        className={"vs-sheet" + (p.clase ? " " + p.clase : "")}
        role="dialog"
        aria-modal="true"
        aria-labelledby={idT}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            p.onCerrar();
            return;
          }
          atraparTab(e, raiz.current);
        }}
      >
        <div className="m-head">
          {p.avatar ? (
            <div className="cl-sh-h">
              {p.avatar}
              {titulo}
            </div>
          ) : (
            titulo
          )}
          <div className="m-head-r">
            {p.anterior && (
              <button className="pc-ib" type="button" onClick={p.anterior.onClick} disabled={p.anterior.deshabilitado} aria-label={p.anterior.etiqueta}>
                <IcIzq />
              </button>
            )}
            {p.siguiente && (
              <button className="pc-ib" type="button" onClick={p.siguiente.onClick} disabled={p.siguiente.deshabilitado} aria-label={p.siguiente.etiqueta}>
                <IcDer />
              </button>
            )}
            {p.accionesCabecera}
            <button ref={cerrar} className="pc-ib" type="button" onClick={p.onCerrar} aria-label={p.etiquetaCerrar ?? "Cerrar"}>
              <IcCerrar />
            </button>
          </div>
        </div>
        {p.subcabecera}
        <div className="m-body">{p.children}</div>
        {p.pie && <div className="m-foot">{p.pie}</div>}
      </aside>
    </>
  );
}
