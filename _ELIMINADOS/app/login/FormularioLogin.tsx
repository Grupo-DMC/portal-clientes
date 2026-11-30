"use client";
import Link from "next/link";
import { useActionState, useState } from "react";
import { entrar, pedirRestablecer, type EstadoLogin, type EstadoRecuperar } from "@/app/actions/sesion";
import { CampoClave, Fila } from "@/components/ui/Campos";
import { IcIzq } from "@/components/ui/Iconos";

// Login y «¿Olvidaste tu contraseña?» (pedir el correo → enviado). El paso de
// crear la contraseña nueva está en /login/restablecer (enlace de un solo uso).

export function FormularioLogin({ demo }: { demo: boolean }) {
  const [paso, setPaso] = useState<"entrar" | "recuperar">("entrar");
  return paso === "entrar" ? <Entrar onOlvide={() => setPaso("recuperar")} /> : <Recuperar demo={demo} onVolver={() => setPaso("entrar")} />;
}

function Entrar({ onOlvide }: { onOlvide: () => void }) {
  const [estado, accion, enviando] = useActionState<EstadoLogin, FormData>(entrar, {});
  const [id, setId] = useState("");
  const [clave, setClave] = useState("");
  return (
    <>
      <h1 id="lgT">Portal de clientes</h1>
      <p className="lg-sub">Ingresa con tu correo. Las cuentas de local entran con su usuario.</p>
      <form className="lg-form" action={accion} noValidate>
        {estado.error && (
          <p className="lg-err" role="alert">
            {estado.error}
          </p>
        )}
        <Fila etiqueta="Correo o usuario" htmlFor="lgId" error={estado.campos?.identificador}>
          <input
            className={"input" + (estado.campos?.identificador ? " err" : "")}
            id="lgId"
            name="identificador"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            value={id}
            onChange={(e) => setId(e.target.value)}
            aria-invalid={!!estado.campos?.identificador}
            aria-describedby="lgIdMsg"
            autoFocus
          />
        </Fila>
        <Fila etiqueta="Contraseña" htmlFor="lgPw" error={estado.campos?.clave}>
          <CampoClave id="lgPw" name="clave" valor={clave} onCambio={setClave} autoComplete="current-password" error={estado.campos?.clave} />
        </Fila>
        <div className="lg-row">
          <label className="lg-check">
            <input type="checkbox" name="recordar" />
            Mantener la sesión iniciada
          </label>
          <button type="button" className="lg-link" onClick={onOlvide}>
            ¿Olvidaste tu contraseña?
          </button>
        </div>
        <button className="btn-pri" type="submit" disabled={enviando}>
          {enviando ? "Ingresando…" : "Ingresar"}
        </button>
      </form>
    </>
  );
}

function Recuperar({ demo, onVolver }: { demo: boolean; onVolver: () => void }) {
  const [estado, accion, enviando] = useActionState<EstadoRecuperar, FormData>(pedirRestablecer, {});
  const [correo, setCorreo] = useState("");
  if (estado.enviado) {
    return (
      <>
        <h1 id="lgT">Revisa tu correo</h1>
        <div className="lg-ok" role="status">
          <p>
            Si <b>{estado.correo}</b> tiene una cuenta en el portal, te enviamos un enlace para crear una contraseña nueva. El enlace sirve una sola vez y vence en 1 hora.
          </p>
          {demo && (
            <p>
              {estado.enlaceDemo ? (
                <>
                  Modo demo: no se envió ningún correo.{" "}
                  <Link className="lg-link" href={estado.enlaceDemo}>
                    Abrir el enlace
                  </Link>
                </>
              ) : (
                "Modo demo: no se envió ningún correo."
              )}
            </p>
          )}
        </div>
        <button type="button" className="lg-link lg-back" onClick={onVolver}>
          <IcIzq tam={14} />
          Volver a ingresar
        </button>
      </>
    );
  }
  return (
    <>
      <h1 id="lgT">Recupera tu acceso</h1>
      <p className="lg-sub">Escribe el correo de tu cuenta y te enviamos un enlace para crear una contraseña nueva.</p>
      <form className="lg-form" action={accion} noValidate>
        <Fila etiqueta="Correo" htmlFor="lgMail" error={estado.error}>
          <input
            className={"input" + (estado.error ? " err" : "")}
            id="lgMail"
            name="correo"
            type="email"
            autoComplete="email"
            value={correo}
            onChange={(e) => setCorreo(e.target.value)}
            aria-invalid={!!estado.error}
            aria-describedby="lgMailMsg"
            autoFocus
          />
        </Fila>
        <button className="btn-pri" type="submit" disabled={enviando}>
          {enviando ? "Enviando…" : "Enviar enlace"}
        </button>
      </form>
      <button type="button" className="lg-link lg-back" onClick={onVolver}>
        <IcIzq tam={14} />
        Volver a ingresar
      </button>
    </>
  );
}
