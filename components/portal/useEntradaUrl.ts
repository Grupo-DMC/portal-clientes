"use client";
import { useSearchParams } from "next/navigation";
import { useState } from "react";

// Parámetros de entrada de una sección (?id=, ?folio=, ?nueva=): la campana y
// «Mis cambios» navegan a la misma ruta con otro parámetro. Si ya estás en la
// ruta, la pantalla no se vuelve a montar y su estado inicial no se recalcula;
// esto avisa cuando el parámetro cambia después de montar. Lee la URL del
// navegador (useSearchParams), que también refleja los history.replaceState
// con que cada sección quita o fija el parámetro: volver a pedir el mismo ?id=
// después de cerrarlo cuenta como cambio.

/** Llama a `alCambiar` (durante el render, como recomienda React para ajustar estado a una prop) cuando cambia el valor del parámetro. */
export function useEntradaUrl(nombres: string[], alCambiar: (valores: Record<string, string | null>) => void): void {
  const sp = useSearchParams();
  const valores = Object.fromEntries(nombres.map((n) => [n, sp.get(n)]));
  const firma = JSON.stringify(valores);
  const [previa, setPrevia] = useState(firma);
  if (firma !== previa) {
    setPrevia(firma);
    alCambiar(valores);
  }
}
