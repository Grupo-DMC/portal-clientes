"use client";
import { useId } from "react";
import { IcDer, IcIzq } from "./Iconos";

// Pie de lista del prototipo (.ms-foot): «1–20 de 82», Filas por página,
// anterior/siguiente y «1 / 5».

interface Props {
  total: number;
  pagina: number;
  porPagina: number;
  opciones?: number[];
  /** «de 82 visitas» (singular, plural); sin él, «de 82». */
  unidad?: [string, string];
  onPagina: (p: number) => void;
  onPorPagina: (n: number) => void;
}

/** Corta la lista: devuelve la página válida y sus filas. */
export function paginar<T>(filas: T[], pagina: number, porPagina: number) {
  const paginas = Math.max(1, Math.ceil(filas.length / porPagina));
  const p = Math.min(Math.max(1, pagina), paginas);
  const desde = (p - 1) * porPagina;
  return { pagina: p, paginas, desde, visibles: filas.slice(desde, desde + porPagina) };
}

export function Paginacion({ total, pagina, porPagina, opciones = [10, 20, 50], unidad, onPagina, onPorPagina }: Props) {
  const id = useId();
  const paginas = Math.max(1, Math.ceil(total / porPagina));
  const p = Math.min(Math.max(1, pagina), paginas);
  const desde = (p - 1) * porPagina;
  const hasta = Math.min(total, desde + porPagina);
  return (
    <div className="ms-foot">
      <span>{total ? `${desde + 1}–${hasta} de ${total}${unidad ? " " + (total === 1 ? unidad[0] : unidad[1]) : ""}` : "0 resultados"}</span>
      <div className="ms-pg">
        <label htmlFor={id}>Filas</label>
        <select
          id={id}
          value={porPagina}
          onChange={(e) => {
            onPorPagina(Number(e.target.value));
            onPagina(1);
          }}
        >
          {opciones.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
        <button type="button" className="ms-pb" aria-label="Página anterior" disabled={p <= 1} onClick={() => onPagina(p - 1)}>
          <IcIzq tam={14} />
        </button>
        <span>
          {p} / {paginas}
        </span>
        <button type="button" className="ms-pb" aria-label="Página siguiente" disabled={p >= paginas} onClick={() => onPagina(p + 1)}>
          <IcDer tam={14} />
        </button>
      </div>
    </div>
  );
}
