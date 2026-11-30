"use client";

import { useEffect, useRef, useState } from "react";
import { entrarComo, ingresar, type ResultadoLogin } from "@/app/actions/sesion";
import { Banner, PasswordField, SubmitButton, TextField } from "./Field";
import type { CuentaEntrarComo } from "./Login";
import s from "./login.module.css";

const FALLO = "No pudimos iniciar sesión. Inténtalo nuevamente en unos minutos.";

export default function LoginForm({
  initialEmail = "", notice, cuentasDemo = [], onSuccess, onForgot, onShake,
}: {
  initialEmail?: string;
  notice?: string;
  /** Solo con DATA_SOURCE=demo: cuentas para «Entrar como». */
  cuentasDemo?: CuentaEntrarComo[];
  onSuccess: (to: string) => void;
  onForgot: (email: string) => void;
  onShake: () => void;
}) {
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [alert, setAlert] = useState("");
  const [loading, setLoading] = useState(false);
  const [demoId, setDemoId] = useState("");
  const emailRef = useRef<HTMLInputElement>(null);
  const passRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    (initialEmail ? titleRef : emailRef).current?.focus();
  }, [initialEmail]);

  const clearErrors = (field: "email" | "password") => {
    setErrors((e) => (e[field] ? { ...e, [field]: "" } : e));
    setAlert("");
  };

  /** Muestra el resultado del servidor: entra, o deja el error donde corresponde. */
  function mostrar(res: ResultadoLogin): boolean {
    if (res.step === "done") {
      onSuccess(res.to);
      return true;
    }
    const next = { email: res.campos?.identificador ?? "", password: res.campos?.clave ?? "" };
    setErrors(next);
    setAlert(res.error ?? "");
    if (next.email) emailRef.current?.focus();
    else {
      setPassword("");
      passRef.current?.focus();
    }
    onShake();
    return false;
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (loading) return;
    setAlert("");
    const id = email.trim();
    const next = { email: id ? "" : "Ingresa tu correo o usuario.", password: password ? "" : "Ingresa tu contraseña." };
    setErrors(next);
    if (next.email || next.password) {
      (next.email ? emailRef : passRef).current?.focus();
      onShake();
      return;
    }

    setLoading(true);
    try {
      if (mostrar(await ingresar({ identificador: id, clave: password, recordar: remember }))) return;
    } catch {
      setAlert(FALLO);
      setPassword("");
      passRef.current?.focus();
      onShake();
    } finally {
      setLoading(false);
    }
  }

  async function comoDemo(cuenta: string) {
    if (loading || demoId) return;
    setAlert("");
    setErrors({});
    setDemoId(cuenta);
    try {
      if (mostrar(await entrarComo({ cuenta, recordar: remember }))) return;
    } catch {
      setAlert(FALLO);
      onShake();
    } finally {
      setDemoId("");
    }
  }

  return (
    <div>
      <h1 ref={titleRef} tabIndex={-1}>Iniciar sesión</h1>
      <p className={s.sub}>Ingresa tus credenciales para continuar.</p>

      <Banner tone="ok">{notice}</Banner>
      <Banner>{alert}</Banner>

      <form onSubmit={handleSubmit} noValidate>
        <TextField
          ref={emailRef}
          id="email"
          name="identificador"
          label="Correo o usuario"
          icon="user"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="nombre@empresa.cl"
          value={email}
          error={errors.email}
          onChange={(e) => { setEmail(e.target.value); clearErrors("email"); }}
        />

        <PasswordField
          ref={passRef}
          id="pass"
          name="password"
          label="Contraseña"
          autoComplete="current-password"
          placeholder="Tu contraseña"
          value={password}
          error={errors.password}
          onChange={(e) => { setPassword(e.target.value); clearErrors("password"); }}
        />

        <div className={s.row}>
          <label className={s.check}>
            <input type="checkbox" id="remember" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            <span>Mantener sesión</span>
          </label>
          <button className={s.link} type="button" onClick={() => onForgot(email.trim().includes("@") ? email.trim() : "")}>
            ¿Olvidaste tu contraseña?
          </button>
        </div>

        <SubmitButton loading={loading} arrow>Ingresar</SubmitButton>
      </form>

      <p className={s.help}>¿Problemas para ingresar? Contacta al área de TI de Grupo DMC o a tu ejecutivo de cuenta.</p>

      {cuentasDemo.length > 0 && (
        <details className={s.demo}>
          <summary>Entrar como <span>· modo demo</span></summary>
          <p>Cuentas de demostración. En el modo demo sirve cualquier contraseña. «Mantener sesión» también aplica aquí.</p>
          <ul>
            {cuentasDemo.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => comoDemo(c.id)} disabled={loading || !!demoId} aria-busy={demoId === c.id}>
                  <b>{c.nombre}</b>
                  <small>{c.detalle}</small>
                  <code>{c.acceso}</code>
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
