"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Evidencia } from "@/lib/datos/contratos/modulos";
import { atraparTab, useDialogo } from "./foco";
import { IcCerrar, IcDer, IcIzq } from "./Iconos";

// Evidencia de una visita, igual en el portal y en el panel: miniaturas con visor,
// videos que se reproducen en la página y la imagen de la firma. `base` es la ruta de
// la visita (/api/portal/visitas/{folio} o /api/panel/visitas/{folio}).

const urlDe = (base: string, e: Evidencia) => `${base}/archivo/${encodeURIComponent(e.id)}`;
const sinExtension = (nombre: string) => nombre.replace(/\.(jpe?g|png|webp|mp4|mov)$/i, "");
/** La etiqueta que escribió el técnico; "" si el nombre es solo el correlativo («Foto 03»). */
const etiqueta = (e: Evidencia) => (/^(foto|video) \d+$/i.test(sinExtension(e.nombre)) ? "" : sinExtension(e.nombre));

// El HTML llega del servidor: una imagen puede haber fallado antes de que React
// escuche su onError, así que al montar también se revisa.
const yaFallo = (i: HTMLImageElement | null) => Boolean(i?.complete && i.currentSrc && !i.naturalWidth);

function Miniatura({ src }: { src: string }) {
  const [fallo, setFallo] = useState(false);
  if (fallo) return <span className="md-no">No se pudo cargar</span>;
  // eslint-disable-next-line @next/next/no-img-element -- ruta autenticada: el optimizador de Next no lleva la sesión.
  return <img ref={(i) => { if (yaFallo(i)) setFallo(true); }} src={src} alt="" loading="lazy" decoding="async" onError={() => setFallo(true)} />;
}

export function FotosVisita({ base, folio, fotos }: { base: string; folio: string; fotos: Evidencia[] }) {
  const [abierta, setAbierta] = useState<number | null>(null);
  return (
    <>
      <ul className="md-fotos">
        {fotos.map((f, k) => (
          <li key={f.id}>
            <button type="button" className="md-ft" aria-haspopup="dialog" aria-label={`Ver foto ${k + 1} de ${fotos.length}${etiqueta(f) ? `: ${etiqueta(f)}` : ""}`} onClick={() => setAbierta(k)}>
              <Miniatura src={`${urlDe(base, f)}?mini=1`} />
              {etiqueta(f) && <span className="md-pie">{etiqueta(f)}</span>}
            </button>
          </li>
        ))}
      </ul>
      {abierta !== null && fotos[abierta] && (
        <Visor base={base} folio={folio} fotos={fotos} i={abierta} onIr={(n) => setAbierta(Math.max(0, Math.min(fotos.length - 1, n)))} onCerrar={() => setAbierta(null)} />
      )}
    </>
  );
}

function FotoGrande({ src, alt }: { src: string; alt: string }) {
  const [estado, setEstado] = useState<"cargando" | "lista" | "fallo">("cargando");
  return (
    <>
      {estado !== "lista" && (
        <p className="md-estado" role="status">
          {estado === "fallo" ? "No se pudo cargar esta foto." : "Cargando foto…"}
        </p>
      )}
      {estado !== "fallo" && (
        // eslint-disable-next-line @next/next/no-img-element -- ruta autenticada: el optimizador de Next no lleva la sesión.
        <img ref={(i) => { if (i?.complete && i.naturalWidth) setEstado("lista"); }} src={src} alt={alt} onLoad={() => setEstado("lista")} onError={() => setEstado("fallo")} />
      )}
    </>
  );
}

interface PropsVisor {
  base: string;
  folio: string;
  fotos: Evidencia[];
  i: number;
  onIr: (n: number) => void;
  onCerrar: () => void;
}

/** Visor a pantalla completa: anterior y siguiente (también con las flechas), Escape cierra y el foco vuelve a la miniatura. */
function Visor({ base, folio, fotos, i, onIr, onCerrar }: PropsVisor) {
  const raiz = useRef<HTMLDivElement>(null);
  const cerrar = useRef<HTMLButtonElement>(null);
  useDialogo(true, raiz, cerrar);

  // Se escucha en la captura de window: con el visor abierto las flechas y Escape son
  // suyos, no del panel lateral ni de «visita anterior / siguiente» que hay debajo.
  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      if (e.key === "Tab") {
        if (raiz.current?.contains(document.activeElement)) atraparTab(e, raiz.current);
        else {
          e.preventDefault();
          cerrar.current?.focus();
        }
      } else if (e.key === "Escape") {
        e.preventDefault();
        onCerrar();
      } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        onIr(i + (e.key === "ArrowLeft" ? -1 : 1));
      } else if (e.key === "Home" || e.key === "End") {
        e.preventDefault();
        onIr(e.key === "Home" ? 0 : fotos.length - 1);
      } else return;
      e.stopPropagation();
    };
    window.addEventListener("keydown", fn, true);
    return () => window.removeEventListener("keydown", fn, true);
  });

  const f = fotos[i];
  const titulo = etiqueta(f) || `Foto ${i + 1}`;
  const primera = i === 0;
  const ultima = i === fotos.length - 1;
  // En el body: dentro del panel lateral quedaría recortado por su animación.
  return createPortal(
    <div ref={raiz} className="md-ov" role="dialog" aria-modal="true" aria-label={`Fotos de la visita ${folio}`}>
      <div className="md-barra">
        <div aria-live="polite">
          <b>{titulo}</b>
          <small>{i + 1} de {fotos.length} · {folio}</small>
        </div>
        <button ref={cerrar} type="button" className="md-bt" aria-label="Cerrar el visor" onClick={onCerrar}>
          <IcCerrar />
        </button>
      </div>
      <div className="md-escena">
        {/* aria-disabled y no disabled: un botón deshabilitado perdería el foco al llegar al final. */}
        <button type="button" className="md-bt md-ant" aria-label="Foto anterior" aria-disabled={primera} onClick={() => !primera && onIr(i - 1)}>
          <IcIzq />
        </button>
        <div className="md-lienzo" onClick={(e) => e.target === e.currentTarget && onCerrar()}>
          <FotoGrande key={f.id} src={urlDe(base, f)} alt={`${titulo}, visita ${folio}`} />
        </div>
        <button type="button" className="md-bt md-sig" aria-label="Foto siguiente" aria-disabled={ultima} onClick={() => !ultima && onIr(i + 1)}>
          <IcDer />
        </button>
      </div>
    </div>,
    document.body
  );
}

function Video({ src, titulo }: { src: string; titulo: string }) {
  const [fallo, setFallo] = useState(false);
  return (
    <figure>
      {/* «#t=0.1»: algunos navegadores no pintan el primer cuadro sin pedir un instante. */}
      <video ref={(v) => { if (v?.error) setFallo(true); }} src={`${src}#t=0.1`} controls playsInline preload="metadata" aria-label={titulo} onError={() => setFallo(true)} />
      <figcaption>
        {titulo}
        {fallo && (
          <span role="status">
            {" · No se pudo reproducir en este navegador. "}
            <a href={src} download={`${titulo}.mp4`}>Descargar el video</a>
          </span>
        )}
      </figcaption>
    </figure>
  );
}

export function VideosVisita({ base, videos }: { base: string; videos: Evidencia[] }) {
  return (
    <ul className="md-videos">
      {videos.map((v, k) => (
        <li key={v.id}>
          <Video src={urlDe(base, v)} titulo={etiqueta(v) || `Video ${k + 1}`} />
        </li>
      ))}
    </ul>
  );
}

export const SIN_IMAGEN_FIRMA = "Firma registrada sin imagen";

/** La firma guardada de quien recibió. Solo se llama cuando la visita dice tener imagen. */
export function FirmaVisita({ base, nombre }: { base: string; nombre: string }) {
  const [fallo, setFallo] = useState(false);
  if (fallo) return <p className="md-sinfirma">No se pudo cargar la imagen de la firma.</p>;
  // eslint-disable-next-line @next/next/no-img-element -- ruta autenticada: el optimizador de Next no lleva la sesión.
  return <img ref={(i) => { if (yaFallo(i)) setFallo(true); }} className="md-firma" src={`${base}/firma`} alt={`Firma de ${nombre}`} onError={() => setFallo(true)} />;
}
