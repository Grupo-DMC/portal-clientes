"use client";
import { IcAbajo, IcIr } from "./Iconos";

// KPIs del prototipo (.ms-kpis > .ms-k). Un KPI que filtra es un botón con
// aria-pressed: tocarlo filtra la lista y tocarlo de nuevo quita el filtro.
// Uno informativo es un div (.vs-ki). `alerta` = rojo (.bad); `aviso` = ámbar (.tp-warn).

export interface DefKpi {
  clave: string;
  etiqueta: string;
  color: string;
  valor: React.ReactNode;
  sub?: React.ReactNode;
  /** Sin onClick: KPI informativo, no filtra. */
  filtra?: boolean;
  alerta?: boolean;
  aviso?: boolean;
  /** Abre un selector en vez de filtrar (flecha hacia abajo y aria-haspopup). */
  abreSelector?: boolean;
}

interface Props {
  kpis: DefKpi[];
  activo?: string | null;
  onElegir?: (clave: string | null) => void;
  etiqueta: string;
  /** Clase extra del contenedor (p. ej. «qd-kpis», «tk-kpis»). */
  clase?: string;
}

export function Kpis({ kpis, activo, onElegir, etiqueta, clase }: Props) {
  return (
    <section className={"card ms-kpis" + (clase ? " " + clase : "")} aria-label={etiqueta}>
      {kpis.map((k) => {
        const cuerpo = (
          <>
            <div className="ms-kl">
              <i style={{ background: k.color }} />
              {k.etiqueta}
            </div>
            <div className="ms-kn">{k.valor}</div>
            {k.sub != null && <div className="ms-ks">{k.sub}</div>}
          </>
        );
        if (k.filtra === false || !onElegir) {
          return (
            <div key={k.clave} className="ms-k vs-ki">
              {cuerpo}
            </div>
          );
        }
        const cls = ["ms-k", k.alerta && "bad", k.aviso && "tp-warn"].filter(Boolean).join(" ");
        return (
          <button
            key={k.clave}
            type="button"
            className={cls}
            aria-pressed={activo === k.clave}
            aria-haspopup={k.abreSelector ? "dialog" : undefined}
            onClick={() => onElegir(k.abreSelector ? k.clave : activo === k.clave ? null : k.clave)}
          >
            {k.abreSelector ? (
              <IcAbajo tam={16} className="pc-go" />
            ) : (
              <IcIr />
            )}
            {cuerpo}
          </button>
        );
      })}
    </section>
  );
}
