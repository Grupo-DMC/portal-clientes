"use client";
import { IcDer } from "./Iconos";
import { useMedia } from "./Menus";

// Lista del prototipo que pasa de tabla (.ms-tw > .ms-tbl, filas .ms-row con
// Enter/Espacio) a tarjetas (.ms-grid > .ms-cd) bajo 820 px. Cada sección
// define sus columnas y su tarjeta; esto solo pone la estructura y el teclado.

export interface Columna<T> {
  encabezado: React.ReactNode;
  celda: (fila: T) => React.ReactNode;
  clase?: string;
  /** Encabezado solo para lectores de pantalla. */
  oculto?: boolean;
}

interface Props<T> {
  filas: T[];
  clave: (fila: T) => string;
  columnas: Columna<T>[];
  /** Contenido de la tarjeta (.ms-cd) en pantallas chicas. */
  tarjeta: (fila: T) => React.ReactNode;
  onAbrir?: (fila: T) => void;
  etiquetaFila?: (fila: T) => string;
  claseTabla?: string;
  /** Flecha al final de cada fila (prototipo GO). */
  flecha?: boolean;
  /** Ancho bajo el cual se muestran tarjetas. */
  corte?: number;
  /** Fuerza la vista (Mis sucursales tiene el segmentado Tarjetas/Tabla). */
  vista?: "tabla" | "tarjetas";
  claseGrilla?: string;
  /** Clase extra de una fila o tarjeta (p. ej. «cr-off» en una tienda inactiva). */
  claseFila?: (fila: T) => string | undefined;
  /** Encabezado (solo para lectores de pantalla) de la columna de la flecha. */
  encabezadoFlecha?: string;
}

export function Lista<T>({ filas, clave, columnas, tarjeta, onAbrir, etiquetaFila, claseTabla, flecha = true, corte = 820, vista, claseGrilla, claseFila, encabezadoFlecha = "Detalle" }: Props<T>) {
  const chico = useMedia(`(max-width:${corte}px)`);
  const modo = chico ? "tarjetas" : (vista ?? "tabla");
  const teclas = (e: React.KeyboardEvent, f: T) => {
    if (onAbrir && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      onAbrir(f);
    }
  };
  if (modo === "tarjetas") {
    return (
      <div className={"ms-grid" + (claseGrilla ? " " + claseGrilla : "")}>
        {filas.map((f) => (
          <article
            key={clave(f)}
            className={"ms-cd" + (claseFila?.(f) ? " " + claseFila(f) : "")}
            tabIndex={onAbrir ? 0 : undefined}
            role={onAbrir ? "button" : undefined}
            aria-label={etiquetaFila?.(f)}
            onClick={() => onAbrir?.(f)}
            onKeyDown={(e) => teclas(e, f)}
          >
            {tarjeta(f)}
          </article>
        ))}
      </div>
    );
  }
  return (
    <div className="ms-tw">
      <table className={"ms-tbl" + (claseTabla ? " " + claseTabla : "")}>
        <thead>
          <tr>
            {columnas.map((c, i) => (
              <th key={i} className={c.clase}>
                {c.oculto ? <span style={{ position: "absolute", left: -9999 }}>{c.encabezado}</span> : c.encabezado}
              </th>
            ))}
            {flecha && (
              <th>
                <span style={{ position: "absolute", left: -9999 }}>{encabezadoFlecha}</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {filas.map((f) => (
            <tr key={clave(f)} className={[onAbrir ? "ms-row" : "", claseFila?.(f) ?? ""].filter(Boolean).join(" ") || undefined} tabIndex={onAbrir ? 0 : undefined} aria-label={etiquetaFila?.(f)} onClick={() => onAbrir?.(f)} onKeyDown={(e) => teclas(e, f)}>
              {columnas.map((c, i) => (
                <td key={i} className={c.clase}>
                  {c.celda(f)}
                </td>
              ))}
              {flecha && (
                <td style={{ width: 36 }}>
                  <IcDer className="vs-go" />
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
