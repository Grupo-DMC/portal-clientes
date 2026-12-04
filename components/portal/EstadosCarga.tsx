"use client";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

// Estados de carga de una sección: «Cargando…» con esqueleto y «No pudimos
// cargar los datos» con «Reintentar». Lo usan las páginas cuando la API falla
// (la página lo pinta en vez de la lista) y los error.tsx de cada sección (si
// algo revienta al pintar): el resto del portal sigue funcionando.

export function ErrorCarga({ titulo, onReintentar }: { titulo: string; onReintentar?: () => void }) {
  const router = useRouter();
  const [pendiente, iniciar] = useTransition();
  return (
    <main className="pc-main">
      <div className="ms-head">
        <div>
          <h2 className="ms-title">{titulo}</h2>
        </div>
      </div>
      <section className="card">
        <div className="ms-empty carga-err" role="alert">
          <b>No pudimos cargar los datos</b>
          Puede ser algo pasajero. El resto del portal sigue funcionando.
          <div>
            <button
              type="button"
              className="btn-pri sm"
              disabled={pendiente}
              onClick={() =>
                iniciar(() => {
                  if (onReintentar) onReintentar();
                  else router.refresh();
                })
              }
            >
              {pendiente ? "Reintentando…" : "Reintentar"}
            </button>
          </div>
        </div>
      </section>
    </main>
  );
}

/** Esqueleto de una sección mientras llegan los datos (loading.tsx). `kpis={0}`: sin fila de indicadores. */
export function CargandoSeccion({ titulo, kpis = 3 }: { titulo: string; kpis?: number }) {
  return (
    <main className="pc-main" aria-busy="true">
      <div className="ms-head">
        <div>
          <h2 className="ms-title">{titulo}</h2>
          <p className="pc-sub ms-lead" role="status">
            Cargando…
          </p>
        </div>
      </div>
      {kpis > 0 && (
        <div className="sk-kpis" style={{ gridTemplateColumns: `repeat(${kpis}, minmax(0, 1fr))` }} aria-hidden="true">
          {Array.from({ length: kpis }, (_, i) => (
            <div key={i} className="card sk-kpi">
              <i className="sk sk-l" />
              <i className="sk sk-n" />
              <i className="sk sk-s" />
            </div>
          ))}
        </div>
      )}
      <section className="card" style={{ marginTop: kpis > 0 ? 16 : 0 }} aria-hidden="true">
        <i className="sk sk-bar" />
        {Array.from({ length: 5 }, (_, i) => (
          <i key={i} className="sk sk-row" />
        ))}
      </section>
    </main>
  );
}
