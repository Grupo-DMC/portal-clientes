"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { solicitarRestablecer } from "@/app/actions/sesion";
import { Banner, SubmitButton, TextField } from "./Field";
import Icon from "./Icon";
import { validateEmail } from "./validation";
import s from "./login.module.css";

const FAIL = "No pudimos enviar la solicitud. Inténtalo nuevamente en unos minutos.";

export default function RecoverForm({ initialEmail = "", demo = false, onBack, onShake }: { initialEmail?: string; demo?: boolean; onBack: () => void; onShake: () => void }) {
  const [email, setEmail] = useState(initialEmail);
  const [error, setError] = useState("");
  const [alert, setAlert] = useState("");
  const [sent, setSent] = useState<{ correo: string; enlaceDemo: string | null } | null>(null);
  const [loading, setLoading] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);

  useEffect(() => { emailRef.current?.focus(); }, []);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (loading) return;
    setSent(null);
    setAlert("");
    const mail = email.trim().toLowerCase();
    const err = validateEmail(mail);
    setError(err);
    if (err) {
      emailRef.current?.focus();
      onShake();
      return;
    }
    setLoading(true);
    try {
      const res = await solicitarRestablecer({ correo: mail });
      if (res.enviado) {
        setSent({ correo: res.correo ?? mail, enlaceDemo: res.enlaceDemo ?? null });
      } else {
        setAlert(res.error ?? FAIL);
        onShake();
      }
    } catch {
      setAlert(FAIL);
      onShake();
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <h1>Recuperar contraseña</h1>
      <p className={s.sub}>Te enviaremos un enlace a tu correo para crear una contraseña nueva.</p>

      <Banner tone="ok">
        {sent && (
          <>
            Si <b>{sent.correo}</b> tiene una cuenta en el portal, te enviamos un enlace para crear una contraseña nueva. El enlace sirve una sola vez y vence en 1 hora.
            {demo && (
              <span className={s.demoNote}>
                Modo demo: no se envió ningún correo.
                {sent.enlaceDemo && (
                  <>
                    {" "}
                    <Link className={s.link} href={sent.enlaceDemo}>Abrir el enlace</Link>
                  </>
                )}
              </span>
            )}
          </>
        )}
      </Banner>
      <Banner>{alert}</Banner>

      <form onSubmit={handleSubmit} noValidate>
        <TextField
          ref={emailRef}
          id="rEmail"
          name="rEmail"
          label="Correo"
          icon="user"
          inputMode="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="nombre@empresa.cl"
          value={email}
          error={error}
          onChange={(e) => { setEmail(e.target.value); setError(""); setAlert(""); }}
        />
        <div className={s.gap8} />
        <SubmitButton loading={loading}>Enviar instrucciones</SubmitButton>
      </form>

      <button className={s.btnGhost} type="button" onClick={onBack}>
        <Icon name="arrowLeft" />
        Volver a iniciar sesión
      </button>
    </div>
  );
}
