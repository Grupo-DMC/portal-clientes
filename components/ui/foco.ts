"use client";
import { useEffect, useRef } from "react";

// Utilidades de foco compartidas por el panel lateral, el modal y el cajón del
// menú: trampa de Tab, Escape, volver el foco al que abrió y bloquear el scroll
// del fondo (body.vs-lock, como el prototipo).

const ENFOCABLES = 'a[href],button,input,select,textarea,[tabindex]:not([tabindex="-1"])';

export function enfocables(raiz: HTMLElement): HTMLElement[] {
  return [...raiz.querySelectorAll<HTMLElement>(ENFOCABLES)].filter(
    (x) => !x.hasAttribute("disabled") && x.offsetParent !== null && x.getAttribute("aria-hidden") !== "true"
  );
}

/** Mantiene el Tab dentro de `raiz` mientras `activo`. */
export function atraparTab(e: React.KeyboardEvent | KeyboardEvent, raiz: HTMLElement | null) {
  if (e.key !== "Tab" || !raiz) return;
  const f = enfocables(raiz);
  if (!f.length) return;
  if (e.shiftKey && document.activeElement === f[0]) {
    e.preventDefault();
    f[f.length - 1].focus();
  } else if (!e.shiftKey && document.activeElement === f[f.length - 1]) {
    e.preventDefault();
    f[0].focus();
  }
}

/**
 * Al abrir: recuerda el foco, bloquea el scroll del fondo y enfoca `inicial`
 * (o el primer enfocable). Al cerrar: devuelve el foco y desbloquea.
 */
export function useDialogo(abierto: boolean, raiz: React.RefObject<HTMLElement | null>, inicial?: React.RefObject<HTMLElement | null>) {
  const previo = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!abierto) return;
    previo.current = document.activeElement as HTMLElement | null;
    document.body.classList.add("vs-lock");
    const t = setTimeout(() => {
      const el = inicial?.current ?? (raiz.current ? enfocables(raiz.current)[0] : null);
      el?.focus({ preventScroll: true });
    }, 30);
    return () => {
      clearTimeout(t);
      // Solo se desbloquea si no queda otro diálogo abierto.
      if (!document.querySelector(".vs-sheet:not([hidden]), .ed-mo:not([hidden])")) document.body.classList.remove("vs-lock");
      if (previo.current?.isConnected) previo.current.focus({ preventScroll: true });
    };
  }, [abierto, raiz, inicial]);
}
