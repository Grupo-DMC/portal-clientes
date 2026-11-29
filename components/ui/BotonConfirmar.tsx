"use client";
import { useEffect, useRef, useState } from "react";

// Confirmación de doble toque del prototipo (confirm2): el primer toque cambia
// el texto («¿Eliminar? Toca de nuevo») y agrega la clase «armed»; el segundo,
// dentro de 3,5 s, ejecuta. Pasado el plazo vuelve a su texto.

interface Props extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "onClick" | "children"> {
  children: React.ReactNode;
  /** Texto mientras espera el segundo toque. */
  textoConfirmar: string;
  onConfirmar: () => void;
}

export function BotonConfirmar({ children, textoConfirmar, onConfirmar, className, ...resto }: Props) {
  const [armado, setArmado] = useState(false);
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (t.current) clearTimeout(t.current);
  }, []);
  return (
    <button
      type="button"
      {...resto}
      className={[className, armado && "armed"].filter(Boolean).join(" ")}
      aria-live="polite"
      onClick={() => {
        if (armado) {
          if (t.current) clearTimeout(t.current);
          setArmado(false);
          onConfirmar();
          return;
        }
        setArmado(true);
        t.current = setTimeout(() => setArmado(false), 3500);
      }}
    >
      {armado ? textoConfirmar : children}
    </button>
  );
}
