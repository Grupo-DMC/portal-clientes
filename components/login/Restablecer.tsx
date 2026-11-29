"use client";

import Image from "next/image";
import Link from "next/link";
import { useRef, useState } from "react";
import { restablecerClave } from "@/app/actions/sesion";
import { REGLAS } from "@/components/ui/Campos";
import { evaluarClave } from "@/lib/datos/reglas/texto";
import BrandPanel from "./BrandPanel";
import { Banner, PasswordField, SubmitButton } from "./Field";
import Icon from "./Icon";
import type { WavesHandle } from "./WavesCanvas";
import { figtree, outfit } from "./fonts";
import s from "./login.module.css";

/** Paso final de «¿Olvidaste tu contraseña?» (enlace de un solo uso), con el diseño del login. */
export default function Restablecer({ token, vigente, avisoDemo = false }: { token: string; vigente: boolean; avisoDemo?: boolean }) {
  const wavesRef = useRef<WavesHandle>(null);
  const wrapRef = useRef<HTMLElement>(null);
  const nuevaRef = useRef<HTMLInputElement>(null);
  const repRef = useRef<HTMLInputElement>(null);
  const [nueva, setNueva] = useState("");
  const [repetida, setRepetida] = useState("");
  const [errors, setErrors] = useState<{ nueva?: string; repetida?: string }>({});
  const [alert, setAlert] = useState("");
  const [loading, setLoading] = useState(false);
  const [listo, setListo] = useState(false);
  const ev = evaluarClave(nueva, repetida);

  const shake = () => {
    const el = wrapRef.current;
    if (!el) return;
    el.classList.remove(s.shake);
    void el.offsetWidth;
    el.classList.add(s.shake);
  };

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (loading) return;
    setAlert("");
    setErrors({});
    setLoading(true);
    try {
      const fd = new FormData();
      fd.set("t", token);
      fd.set("nueva", nueva);
      fd.set("repetida", repetida);
      const res = await restablecerClave({}, fd);
      if (res.listo) {
        wavesRef.current?.pulse();
        setListo(true);
        return;
      }
      setErrors(res.campos ?? {});
      setAlert(res.error ?? "");
      (res.campos?.nueva || !res.campos?.repetida ? nuevaRef : repRef).current?.focus();
      shake();
    } catch {
      setAlert("No pudimos guardar la contraseña. Inténtalo nuevamente en unos minutos.");
      shake();
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className={`${s.shell} ${outfit.variable} ${figtree.variable}`}>
      <BrandPanel wavesRef={wavesRef} />
      <main className={s.panel}>
        {avisoDemo && <p className={s.demoBar} role="note">Entorno de demostración: no usar datos reales</p>}
        <div className={s.stage}>
          <section className={s.formWrap} ref={wrapRef}>
            <Image className={s.logo} src="/login/logo-dmc.png" alt="Grupo DMC, Ideas Tecnológicas de Seguridad" width={561} height={199} priority />

            {!vigente ? (
              <>
                <h1 tabIndex={-1}>Este enlace ya no sirve</h1>
                <p className={s.sub}>Los enlaces para crear una contraseña nueva se usan una sola vez y vencen en 1 hora. Pide uno nuevo desde el ingreso.</p>
                <Link className={s.btnGhost} href="/login">
                  <Icon name="arrowLeft" />
                  Volver a iniciar sesión
                </Link>
              </>
            ) : listo ? (
              <>
                <div className={s.doneIco}>
                  <svg className={s.i} viewBox="0 0 24 24" aria-hidden="true"><path className={s.tick} d="m5 12.5 4.5 4.5L19 7.5" /></svg>
                </div>
                <h1 tabIndex={-1}>Contraseña creada</h1>
                <p className={s.sub}>Ya puedes ingresar con tu contraseña nueva. Por seguridad cerramos las demás sesiones abiertas de tu cuenta.</p>
                <Link className={s.btn} href="/login">
                  <span>Ir a iniciar sesión</span>
                  <Icon name="arrow" className={s.arrow} />
                </Link>
              </>
            ) : (
              <>
                <h1 tabIndex={-1}>Crea tu contraseña nueva</h1>
                <p className={s.sub}>Este enlace sirve una sola vez.</p>
                <Banner>{alert}</Banner>
                <form onSubmit={onSubmit} noValidate>
                  <PasswordField ref={nuevaRef} id="nueva" name="nueva" label="Nueva contraseña" autoComplete="new-password" autoFocus
                    value={nueva} error={errors.nueva} onChange={(e) => { setNueva(e.target.value); setErrors((x) => ({ ...x, nueva: "" })); }} />
                  <PasswordField ref={repRef} id="repetida" name="repetida" label="Repite la nueva contraseña" autoComplete="new-password"
                    value={repetida} error={errors.repetida} onChange={(e) => { setRepetida(e.target.value); setErrors((x) => ({ ...x, repetida: "" })); }} />
                  <div className={s.rules} aria-live="polite">
                    <p>{ev.texto}</p>
                    <ul>
                      {REGLAS.map(([k, t]) => (
                        <li key={k} data-ok={ev.reglas[k] || undefined}>
                          <Icon name="check" />
                          {t}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <SubmitButton loading={loading} arrow>Crear contraseña</SubmitButton>
                </form>
                <Link className={s.btnGhost} href="/login">
                  <Icon name="arrowLeft" />
                  Volver a iniciar sesión
                </Link>
              </>
            )}
          </section>
        </div>
        <footer className={s.panelFoot}>
          <span>© {new Date().getFullYear()} Grupo DMC · Ideas Tecnológicas de Seguridad</span>
        </footer>
      </main>
    </div>
  );
}
