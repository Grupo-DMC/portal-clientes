"use client";
import { useEffect } from "react";
import { ErrorCarga } from "@/components/portal/EstadosCarga";

// Si algo falla al pintar la sección, solo esta sección muestra el error: el menú y el resto del panel siguen.
export default function ErrorSeccion({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => console.warn("Panel de administración:", error instanceof Error ? error.message : error), [error]);
  return <ErrorCarga titulo="Panel de administración" onReintentar={retry} />;
}
