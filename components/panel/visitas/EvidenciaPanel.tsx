"use client";
import { useEffect, useState } from "react";
import { FotosVisita, VideosVisita } from "@/components/ui/MediosVisita";
import type { Evidencia } from "@/lib/datos/contratos/modulos";

// Fotos y videos del panel de una visita. La lista de visitas solo trae cuántos hay:
// cuáles son se piden al abrir la visita (GET …/evidencia). Se monta con key = folio.

export function EvidenciaPanel({ base, folio }: { base: string; folio: string }) {
  const [lista, setLista] = useState<Evidencia[] | "fallo" | null>(null);
  const [intento, setIntento] = useState(0);

  useEffect(() => {
    const corte = new AbortController();
    (async () => {
      try {
        const r = await fetch(`${base}/evidencia`, { signal: corte.signal, headers: { Accept: "application/json" } });
        if (!r.ok) throw new Error(String(r.status));
        const datos = (await r.json()) as { evidencia: Evidencia[] };
        setLista(datos.evidencia);
      } catch {
        if (!corte.signal.aborted) setLista("fallo");
      }
    })();
    return () => corte.abort();
  }, [base, intento]);

  if (lista === null)
    return (
      <div className="md-carga" role="status" aria-label="Cargando fotos y videos">
        {[0, 1, 2, 3].map((k) => <span key={k} className="sk" />)}
      </div>
    );
  if (lista === "fallo")
    return (
      <p className="vs-none" role="alert">
        No pudimos cargar las fotos y videos.{" "}
        <button
          type="button"
          className="pf-link"
          onClick={() => {
            setLista(null);
            setIntento((n) => n + 1);
          }}
        >
          Reintentar
        </button>
      </p>
    );
  const fotos = lista.filter((e) => e.tipo === "foto");
  const videos = lista.filter((e) => e.tipo === "video");
  if (!lista.length) return <span className="vs-none">Sin fotos ni videos.</span>;
  return (
    <>
      {fotos.length > 0 && <FotosVisita base={base} folio={folio} fotos={fotos} />}
      {videos.length > 0 && <VideosVisita base={base} videos={videos} />}
    </>
  );
}
