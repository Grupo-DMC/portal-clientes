"use client";
import Link from "next/link";
import { useActionState, useState } from "react";
import { restablecerClave, type EstadoRestablecer } from "@/app/actions/sesion";
import { CampoClave, Fila, ReglasClave } from "@/components/ui/Campos";

export function FormularioRestablecer({ token }: { token: string }) {
  const [estado, accion, enviando] = useActionState<EstadoRestablecer, FormData>(restablecerClave, {});
  const [nueva, setNueva] = useState("");
  const [repetida, setRepetida] = useState("");
  if (estado.listo) {
    return (
      <>
        <h1 id="lgT">Contraseña creada</h1>
        <div className="lg-ok" role="status">
          <p>Ya puedes ingresar con tu contraseña nueva. Por seguridad cerramos las demás sesiones abiertas de tu cuenta.</p>
        </div>
        <Link className="btn-pri" href="/login" style={{ display: "block", textAlign: "center", textDecoration: "none", marginTop: 16 }}>
          Ir a ingresar
        </Link>
      </>
    );
  }
  return (
    <>
      <h1 id="lgT">Crea tu contraseña nueva</h1>
      <p className="lg-sub">Este enlace sirve una sola vez.</p>
      <form className="lg-form pf-pwg" action={accion} noValidate>
        <input type="hidden" name="t" value={token} />
        {estado.error && (
          <p className="lg-err" role="alert">
            {estado.error}
          </p>
        )}
        <Fila etiqueta="Nueva contraseña" htmlFor="rsPw1" error={estado.campos?.nueva}>
          <CampoClave id="rsPw1" name="nueva" valor={nueva} onCambio={setNueva} autoComplete="new-password" error={estado.campos?.nueva} />
        </Fila>
        <Fila etiqueta="Repite la nueva contraseña" htmlFor="rsPw2" error={estado.campos?.repetida}>
          <CampoClave id="rsPw2" name="repetida" valor={repetida} onCambio={setRepetida} autoComplete="new-password" error={estado.campos?.repetida} />
        </Fila>
        <ReglasClave nueva={nueva} repetida={repetida} />
        <button className="btn-pri" type="submit" disabled={enviando}>
          {enviando ? "Guardando…" : "Crear contraseña"}
        </button>
      </form>
    </>
  );
}
