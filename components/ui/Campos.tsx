"use client";
import { useId, useState } from "react";
import { evaluarClave } from "@/lib/datos/reglas/texto";
import { IcCheck, IcOjo } from "./Iconos";
import { useToast } from "./Toast";

// Campos de formulario del prototipo: fila (.fr) con etiqueta, ayuda y mensaje
// de error (.msg), teléfono +56, RUT, contraseña con «mostrar», medidor y
// reglas, y la contraseña temporal que se muestra una sola vez.

interface PropsFila {
  etiqueta: React.ReactNode;
  htmlFor: string;
  error?: string;
  ayuda?: React.ReactNode;
  opcional?: boolean;
  children: React.ReactNode;
}

export function Fila({ etiqueta, htmlFor, error, ayuda, opcional, children }: PropsFila) {
  return (
    <div className="fr">
      <label htmlFor={htmlFor}>
        {etiqueta}
        {opcional && <span className="pf-opt"> (opcional)</span>}
      </label>
      {children}
      {ayuda && <p className="pf-hint">{ayuda}</p>}
      <p className="msg" id={htmlFor + "Msg"} role={error ? "alert" : undefined}>
        {error ?? ""}
      </p>
    </div>
  );
}

/** Teléfono: +56 fijo y 9 dígitos (prototipo .pf-tel). */
export function CampoTelefono({ id, valor, onCambio, error, name }: { id: string; valor: string; onCambio: (v: string) => void; error?: string; name?: string }) {
  return (
    <div className="pf-tel">
      <span>+56</span>
      <input
        className={"input" + (error ? " err" : "")}
        id={id}
        name={name}
        type="tel"
        inputMode="numeric"
        autoComplete="tel-national"
        maxLength={11}
        placeholder="9 1234 5678"
        value={valor}
        onChange={(e) => onCambio(e.target.value)}
        // Al salir, 9 dígitos quedan como «9 1234 5678» (prototipo telFmt).
        onBlur={(e) => {
          const dg = e.target.value.replace(/\D/g, "");
          if (dg.length === 9) onCambio(`${dg[0]} ${dg.slice(1, 5)} ${dg.slice(5)}`);
        }}
        aria-invalid={!!error}
        aria-describedby={id + "Msg"}
      />
    </div>
  );
}

/** RUT: se valida el dígito verificador al guardar (reglas/rut.ts). */
export function CampoRut({ id, valor, onCambio, error, name, placeholder = "16.842.123-1" }: { id: string; valor: string; onCambio: (v: string) => void; error?: string; name?: string; placeholder?: string }) {
  return (
    <input
      className={"input" + (error ? " err" : "")}
      id={id}
      name={name}
      inputMode="text"
      autoComplete="off"
      spellCheck={false}
      maxLength={12}
      placeholder={placeholder}
      value={valor}
      onChange={(e) => onCambio(e.target.value)}
      aria-invalid={!!error}
      aria-describedby={id + "Msg"}
    />
  );
}

/** Input de contraseña con el botón del ojo (.pf-pw). */
export function CampoClave({ id, name, valor, onCambio, autoComplete, error }: { id: string; name?: string; valor: string; onCambio: (v: string) => void; autoComplete: string; error?: string }) {
  const [ver, setVer] = useState(false);
  return (
    <div className="pf-pw">
      <input
        className={"input" + (error ? " err" : "")}
        id={id}
        name={name}
        type={ver ? "text" : "password"}
        autoComplete={autoComplete}
        spellCheck={false}
        value={valor}
        onChange={(e) => onCambio(e.target.value)}
        aria-invalid={!!error}
        aria-describedby={id + "Msg"}
      />
      <button type="button" className="pf-eye" aria-label={ver ? "Ocultar contraseña" : "Mostrar contraseña"} aria-pressed={ver} onClick={() => setVer(!ver)}>
        <IcOjo />
      </button>
    </div>
  );
}

export const REGLAS: [keyof ReturnType<typeof evaluarClave>["reglas"], string][] = [
  ["len", "Al menos 8 caracteres"],
  ["may", "Una mayúscula"],
  ["num", "Un número"],
  ["sim", "Un símbolo"],
  ["eq", "Ambas coinciden"],
];

/** Medidor y lista de reglas de la contraseña nueva (Mi perfil del prototipo). */
export function ReglasClave({ nueva, repetida }: { nueva: string; repetida: string }) {
  const ev = evaluarClave(nueva, repetida);
  return (
    <>
      <div className="pf-meter" data-s={ev.nivel} aria-live="polite">
        <div className="bars">
          <i />
          <i />
          <i />
          <i />
        </div>
        <span>{ev.texto}</span>
      </div>
      <ul className="pf-rules" aria-live="polite">
        {REGLAS.map(([k, t]) => (
          <li key={k} className={ev.reglas[k] ? "ok" : undefined}>
            <IcCheck />
            {t}
          </li>
        ))}
      </ul>
    </>
  );
}

/** Contraseña temporal: se muestra UNA vez, con «Copiar» (prototipo pwBox). Con `ocultable`, llega tapada y se puede mostrar. */
export function ClaveUnaVez({ clave, quien, ocultable = false }: { clave: string; quien: string; ocultable?: boolean }) {
  const toast = useToast();
  const [ver, setVer] = useState(!ocultable);
  const copiar = () => {
    try {
      navigator.clipboard.writeText(clave).then(
        () => toast("Contraseña copiada"),
        () => toast("No se pudo copiar; selecciónala a mano")
      );
    } catch {
      toast("No se pudo copiar; selecciónala a mano");
    }
  };
  return (
    <div className="cu-pw" role="status">
      <div className="cu-pw-r">
        <code aria-label={ver ? undefined : "Contraseña oculta"}>{ver ? clave : "•".repeat(clave.length)}</code>
        <span className="cu-pwb">
          {ocultable && (
            <button type="button" onClick={() => setVer(!ver)} aria-pressed={ver}>
              {ver ? "Ocultar" : "Mostrar"}
            </button>
          )}
          <button type="button" onClick={copiar}>
            Copiar
          </button>
        </span>
      </div>
      <small>Contraseña temporal para {quien}. Se muestra solo esta vez: cópiala ahora y entrégala por un canal seguro. Deberá cambiarla al entrar.</small>
    </div>
  );
}

/** Etiqueta «Prueba» de un registro de prueba en producción. */
export function MarcaPrueba() {
  return (
    <span className="cl-flag" title="Registro de prueba en producción">
      Prueba
    </span>
  );
}

/** Pill de estado (.pb-st ok|obs|off|amb|cur|prog|inv|sus…). */
export function Estado({ tono, children }: { tono: string; children: React.ReactNode }) {
  return <span className={"pb-st " + tono}>{children}</span>;
}

/** id estable para campos de formulario. */
export const useIdCampo = () => useId().replace(/[^a-zA-Z0-9]/g, "");
