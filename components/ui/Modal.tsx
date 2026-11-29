"use client";
import { useId, useRef } from "react";
import { atraparTab, useDialogo } from "./foco";
import { IcCerrar } from "./Iconos";

// Modal del prototipo (.ed-mo > .ed-modal) y su variante de confirmación
// (.ed-cfmo > .ed-cf, role=alertdialog, con botón de peligro). Escape y clic
// en el fondo cierran; Tab queda atrapado; el foco vuelve al disparador.

interface PropsModal {
  abierto: boolean;
  onCerrar: () => void;
  titulo: string;
  subtitulo?: string;
  children: React.ReactNode;
  pie?: React.ReactNode;
}

export function Modal(p: PropsModal) {
  const raiz = useRef<HTMLDivElement>(null);
  const idT = useId();
  useDialogo(p.abierto, raiz);
  if (!p.abierto) return null;
  return (
    <div className="ed-mo" onMouseDown={(e) => e.target === e.currentTarget && p.onCerrar()}>
      <div
        ref={raiz}
        className="ed-modal"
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
        <div className="ed-mh">
          <div>
            <h2 id={idT}>{p.titulo}</h2>
            {p.subtitulo && <p>{p.subtitulo}</p>}
          </div>
          <button className="pc-ib" type="button" onClick={p.onCerrar} aria-label="Cerrar">
            <IcCerrar />
          </button>
        </div>
        <div className="ed-mb">{p.children}</div>
        {p.pie && <div className="ed-mf">{p.pie}</div>}
      </div>
    </div>
  );
}

interface PropsConfirmacion {
  abierto: boolean;
  onCerrar: () => void;
  onConfirmar: () => void;
  titulo: string;
  children: React.ReactNode;
  textoConfirmar: string;
}

export function DialogoConfirmacion(p: PropsConfirmacion) {
  const raiz = useRef<HTMLDivElement>(null);
  const ok = useRef<HTMLButtonElement>(null);
  const idT = useId();
  const idB = useId();
  useDialogo(p.abierto, raiz, ok);
  if (!p.abierto) return null;
  return (
    <div className="ed-mo ed-cfmo" onMouseDown={(e) => e.target === e.currentTarget && p.onCerrar()}>
      <div
        ref={raiz}
        className="ed-modal ed-cf"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={idT}
        aria-describedby={idB}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            p.onCerrar();
            return;
          }
          atraparTab(e, raiz.current);
        }}
      >
        <div className="ed-mh">
          <div>
            <h2 id={idT}>{p.titulo}</h2>
          </div>
          <button className="pc-ib" type="button" onClick={p.onCerrar} aria-label="Cerrar">
            <IcCerrar />
          </button>
        </div>
        <div className="ed-mb" id={idB}>
          {p.children}
        </div>
        <div className="ed-mf">
          <button className="btn-out" type="button" onClick={p.onCerrar}>
            Cancelar
          </button>
          <button
            ref={ok}
            className="ed-danger"
            type="button"
            onClick={() => {
              p.onCerrar();
              p.onConfirmar();
            }}
          >
            {p.textoConfirmar}
          </button>
        </div>
      </div>
    </div>
  );
}
