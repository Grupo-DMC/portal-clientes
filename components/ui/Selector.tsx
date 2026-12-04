"use client";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { normalizar } from "@/lib/datos/reglas/texto";
import { IcAbajo, IcBuscar, IcCheck } from "./Iconos";

// Listas desplegables con búsqueda al escribir, en reemplazo de <select>:
// Selector (una opción) y SelectorMultiple (varias). El filtro ignora tildes y
// mayúsculas y exige todas las palabras. Teclado: flechas, Inicio/Fin, Enter,
// Escape (cierra solo la lista, no el panel o modal que la contiene) y Tab.
// La lista se posiciona fija sin portal: así queda dentro del menú «Filtros»,
// del panel lateral o del modal (clic afuera y trampa de foco siguen valiendo)
// y no la recorta ningún contenedor con scroll.

export interface Opcion {
  valor: string;
  texto: string;
  /** Segunda línea; también se busca en ella. */
  detalle?: string;
  deshabilitada?: boolean;
  /** Encabezado de grupo (como <optgroup>): las opciones de un grupo van juntas. */
  grupo?: string;
}

interface PropsComunes {
  opciones: Opcion[];
  id?: string;
  /** Clases del botón: «input», «input err», «on»… igual que en el <select> que reemplaza. */
  className?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  /** Nombre accesible cuando no hay <label htmlFor>. */
  etiqueta?: string;
  invalido?: boolean;
  describedBy?: string;
}

export interface PropsSelector extends PropsComunes {
  valor: string;
  onCambio: (valor: string) => void;
  /** Texto del botón cuando `valor` no está entre las opciones. */
  placeholder?: string;
  /** Si va dentro de un <form> que se envía con FormData. */
  name?: string;
}

export interface PropsSelectorMultiple extends PropsComunes {
  valores: string[];
  onCambio: (valores: string[]) => void;
  /** Texto sin nada elegido, p. ej. «Todas las regiones». */
  placeholder: string;
  /** [singular, plural] para el resumen, p. ej. ["región", "regiones"]. */
  unidad: [string, string];
}

function filtrar(opciones: Opcion[], q: string) {
  const palabras = normalizar(q.trim()).split(/\s+/).filter(Boolean);
  if (!palabras.length) return opciones;
  return opciones.filter((o) => {
    const t = normalizar([o.texto, o.detalle, o.grupo].filter(Boolean).join(" "));
    return palabras.every((p) => t.includes(p));
  });
}

function Lista({ opciones, elegidos, multiple, onElegir, onLimpiar, ...p }: PropsComunes & { elegidos: string[]; multiple: boolean; onElegir: (valor: string) => void; onLimpiar?: () => void; texto: string }) {
  const [abierto, setAbierto] = useState(false);
  const [q, setQ] = useState("");
  const [activa, setActiva] = useState(0);
  const boton = useRef<HTMLButtonElement>(null);
  const caja = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const idLista = useId();
  const visibles = filtrar(opciones, q);
  const i = Math.min(activa, Math.max(0, visibles.length - 1));

  const abrir = () => {
    if (p.disabled) return;
    setQ("");
    setActiva(Math.max(0, opciones.findIndex((o) => elegidos.includes(o.valor))));
    setAbierto(true);
  };
  const cerrar = (foco: boolean) => {
    setAbierto(false);
    if (foco) boton.current?.focus({ preventScroll: true });
  };

  const ubicar = useCallback(() => {
    const el = caja.current;
    const b = boton.current;
    if (!el || !b) return;
    // Un ancestro con transform cambia el origen de position:fixed: se mide en 0,0 y se descuenta.
    el.style.left = "0px";
    el.style.top = "0px";
    el.style.maxHeight = "";
    const r = b.getBoundingClientRect();
    el.style.width = Math.min(innerWidth - 16, Math.max(r.width, 240)) + "px";
    const base = el.getBoundingClientRect();
    const abajo = innerHeight - r.bottom - 14;
    const arriba = r.top - 14;
    const haciaArriba = abajo < Math.min(base.height, 260) && arriba > abajo;
    const alto = Math.max(160, Math.min(340, haciaArriba ? arriba : abajo));
    el.style.maxHeight = alto + "px";
    const h = Math.min(el.offsetHeight, alto);
    const left = Math.max(8, Math.min(innerWidth - base.width - 8, r.left));
    const top = haciaArriba ? r.top - h - 6 : r.bottom + 6;
    el.style.left = left - base.left + "px";
    el.style.top = top - base.top + "px";
    el.style.visibility = "visible";
  }, []);

  // Se reubica al abrir, al filtrar (cambia el alto) y al hacer scroll o cambiar el tamaño.
  useLayoutEffect(() => {
    if (abierto) ubicar();
  }, [abierto, visibles.length, ubicar]);

  useEffect(() => {
    if (!abierto) return;
    input.current?.focus({ preventScroll: true });
    const clic = (e: MouseEvent) => {
      if (!caja.current?.contains(e.target as Node) && !boton.current?.contains(e.target as Node)) setAbierto(false);
    };
    const mover = (e: Event) => {
      if (e.target instanceof Node && caja.current?.contains(e.target)) return;
      ubicar();
    };
    document.addEventListener("mousedown", clic, true);
    addEventListener("resize", mover);
    addEventListener("scroll", mover, true);
    return () => {
      document.removeEventListener("mousedown", clic, true);
      removeEventListener("resize", mover);
      removeEventListener("scroll", mover, true);
    };
  }, [abierto, ubicar]);

  useEffect(() => {
    if (abierto) caja.current?.querySelector(`[data-i="${i}"]`)?.scrollIntoView({ block: "nearest" });
  }, [abierto, i]);

  const elegir = (o: Opcion | undefined) => {
    if (!o || o.deshabilitada) return;
    onElegir(o.valor);
    if (!multiple) cerrar(true);
  };
  const mover = (desde: number, paso: number) => {
    for (let k = desde; k >= 0 && k < visibles.length; k += paso) if (!visibles[k].deshabilitada) return setActiva(k);
  };
  // React escucha en `document`: stopPropagation no basta para los oyentes que la pantalla
  // registra ahí mismo (menú «Filtros», anterior/siguiente de los paneles).
  const retener = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    e.nativeEvent.stopImmediatePropagation();
  };
  const tecla = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      retener(e);
      return cerrar(true);
    }
    if (e.key === "Tab") return cerrar(true);
    // Las flechas no deben llegar a los atajos de la pantalla (anterior/siguiente).
    if (e.key.startsWith("Arrow")) retener(e);
    const paso = { ArrowDown: [i + 1, 1], ArrowUp: [i - 1, -1], Home: [0, 1], End: [visibles.length - 1, -1] }[e.key];
    if (paso) {
      e.preventDefault();
      return mover(paso[0], paso[1]);
    }
    if (e.key === "Enter") {
      e.preventDefault();
      retener(e);
      elegir(visibles[i]);
    }
  };

  return (
    <span className="sl">
      <button
        ref={boton}
        id={p.id}
        type="button"
        autoFocus={p.autoFocus}
        className={"sl-btn" + (p.className ? " " + p.className : "")}
        disabled={p.disabled}
        aria-haspopup="listbox"
        aria-expanded={abierto}
        aria-label={p.etiqueta ? `${p.etiqueta}: ${p.texto}` : undefined}
        data-invalido={p.invalido || undefined}
        aria-describedby={p.describedBy}
        onClick={() => (abierto ? cerrar(false) : abrir())}
        onKeyDown={(e) => {
          // Con el foco en el selector las flechas son suyas, como en un <select>.
          if (e.key.startsWith("Arrow")) retener(e);
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            abrir();
          }
        }}
      >
        <span>{p.texto}</span>
        <IcAbajo />
      </button>
      {abierto && !p.disabled && (
        // preventDefault: si el selector está dentro de un <label>, un clic en la lista no debe volver a pulsar el botón.
        <div ref={caja} className="sl-pop" style={{ visibility: "hidden" }} onKeyDown={tecla} onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}>
          <div className="sl-q">
            <IcBuscar />
            <input
              ref={input}
              type="text"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setActiva(0);
              }}
              placeholder="Escribe para filtrar"
              aria-label={`Filtrar ${p.etiqueta ?? "opciones"}`}
              role="combobox"
              aria-expanded="true"
              aria-controls={idLista}
              aria-activedescendant={visibles[i] ? `${idLista}-${i}` : undefined}
              autoComplete="off"
              spellCheck={false}
            />
          </div>
          <div className="sl-l" id={idLista} role="listbox" aria-multiselectable={multiple || undefined}>
            {visibles.map((o, k) => {
              const sel = elegidos.includes(o.valor);
              return (
                <div key={o.valor} role="presentation">
                  {o.grupo && o.grupo !== visibles[k - 1]?.grupo && <p className="sl-g">{o.grupo}</p>}
                  <button
                    type="button"
                    id={`${idLista}-${k}`}
                    data-i={k}
                    role="option"
                    tabIndex={-1}
                    aria-selected={sel}
                    disabled={o.deshabilitada}
                    className={"sl-o" + (k === i ? " act" : "") + (sel ? " sel" : "") + (multiple ? " multi" : "")}
                    onMouseMove={() => k !== i && setActiva(k)}
                    onClick={() => {
                      elegir(o);
                      if (multiple) input.current?.focus({ preventScroll: true });
                    }}
                  >
                    {multiple && <i aria-hidden="true">{sel && <IcCheck tam={12} />}</i>}
                    <span>
                      {o.texto}
                      {o.detalle && <small>{o.detalle}</small>}
                    </span>
                    {!multiple && sel && <IcCheck tam={14} />}
                  </button>
                </div>
              );
            })}
            {!visibles.length && <p className="sl-g">Sin coincidencias</p>}
          </div>
          {multiple && (
            <div className="sl-f">
              <small>{elegidos.length ? `${elegidos.length} de ${opciones.length}` : "Sin filtro"}</small>
              <button type="button" className="ms-clear" disabled={!elegidos.length} onClick={() => { onLimpiar?.(); input.current?.focus({ preventScroll: true }); }}>
                Quitar selección
              </button>
              <button type="button" className="btn-pri sm" onClick={() => cerrar(true)}>
                Listo
              </button>
            </div>
          )}
        </div>
      )}
    </span>
  );
}

export function Selector({ valor, onCambio, placeholder = "Elige una opción", name, ...p }: PropsSelector) {
  const actual = p.opciones.find((o) => o.valor === valor);
  return (
    <>
      <Lista {...p} elegidos={actual ? [actual.valor] : []} multiple={false} onElegir={(v) => { if (v !== valor) onCambio(v); }} texto={actual?.texto ?? placeholder} />
      {name && <input type="hidden" name={name} value={valor} />}
    </>
  );
}

export function SelectorMultiple({ valores, onCambio, placeholder, unidad, ...p }: PropsSelectorMultiple) {
  const elegidas = p.opciones.filter((o) => valores.includes(o.valor));
  const texto = !elegidas.length ? placeholder : elegidas.length === 1 ? elegidas[0].texto : `${elegidas.length} ${unidad[1]}`;
  return (
    <Lista
      {...p}
      className={(p.className ?? "") + (elegidas.length ? " on" : "")}
      elegidos={elegidas.map((o) => o.valor)}
      multiple
      onElegir={(v) => onCambio(valores.includes(v) ? valores.filter((x) => x !== v) : [...valores, v])}
      onLimpiar={() => onCambio([])}
      texto={texto}
    />
  );
}
