"use client";
import { createContext, useCallback, useContext, useRef, useState } from "react";

// Toast del prototipo: un mensaje por vez, abajo al centro, 2,6 s, anunciado a
// lectores de pantalla (role=status). Mismo id y clases que el prototipo.

const Ctx = createContext<(mensaje: string) => void>(() => {});

export function ProveedorToast({ children }: { children: React.ReactNode }) {
  const [msg, setMsg] = useState("");
  const [on, setOn] = useState(false);
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toast = useCallback((m: string) => {
    setMsg(m);
    setOn(true);
    if (t.current) clearTimeout(t.current);
    t.current = setTimeout(() => setOn(false), 2600);
  }, []);
  return (
    <Ctx.Provider value={toast}>
      {children}
      <div id="toast" role="status" aria-live="polite" className={on ? "on" : undefined}>
        {msg}
      </div>
    </Ctx.Provider>
  );
}

/** `const toast = useToast(); toast("Guardado")`. */
export const useToast = () => useContext(Ctx);
