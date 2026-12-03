"use client";
import { useRef, useState } from "react";
import { cambiarContrasena, cerrarOtrasSesiones, cerrarSesionDispositivo, guardarAviso, guardarPerfil, quitarFoto, subirFoto } from "@/app/actions/portal";
import { CampoClave, CampoTelefono, ReglasClave } from "@/components/ui/Campos";
import { useToast } from "@/components/ui/Toast";
import type { Perfil, SesionAbierta } from "@/lib/datos/contratos/modulos";
import { correoValido, evaluarClave, iniciales, plural, telDigitos } from "@/lib/datos/reglas/texto";

// Mi perfil (prototipo: data-view="mi-perfil"): datos personales y foto,
// contraseña, tu acceso, avisos por correo y sesiones abiertas.

const AVISOS = [
  { k: "visitas", t: "Visitas realizadas", s: "Cuando se cierra el acta de una visita" },
  { k: "tickets", t: "Tickets", s: "Cuando un ticket cambia de estado" },
  { k: "garantia", t: "Garantía por vencer", s: "60 días antes del vencimiento" },
];
const IcPc = () => (<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="13" rx="2" /><path d="M8 21h8M12 17v4" /></svg>);
const IcTel = () => (<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="6" y="2" width="12" height="20" rx="2" /><path d="M11 18h2" /></svg>);

interface Props {
  perfil: Perfil;
  cliente: { nombre: string; razonSocial: string };
  sesiones: SesionAbierta[];
  soloLectura: boolean;
}

export function MiPerfil({ perfil, cliente, sesiones, soloLectura }: Props) {
  const toast = useToast();
  // Datos personales
  const [nom, setNom] = useState(perfil.nombre);
  const [mail, setMail] = useState(perfil.correo);
  const [tel, setTel] = useState(perfil.telefono);
  const [err, setErr] = useState<Record<string, string>>({});
  const [guardando, setGuardando] = useState(false);
  const sucio = nom.trim() !== perfil.nombre || mail.trim().toLowerCase() !== perfil.correo || telDigitos(tel) !== telDigitos(perfil.telefono);
  const descartar = () => {
    setNom(perfil.nombre);
    setMail(perfil.correo);
    setTel(perfil.telefono);
    setErr({});
  };
  const guardar = async () => {
    const e: Record<string, string> = {};
    const n = nom.trim().replace(/\s+/g, " ");
    const m = mail.trim().toLowerCase();
    const t = telDigitos(tel);
    if (n.length < 3) e.nombre = "Escribe tu nombre y apellido.";
    if (!correoValido(m)) e.correo = "Revisa el formato del correo.";
    if (t && !/^\d{9}$/.test(t)) e.telefono = "Debe tener 9 dígitos, por ejemplo 9 1234 5678 o 2 2345 6789.";
    setErr(e);
    if (Object.keys(e).length) return;
    setGuardando(true);
    const r = await guardarPerfil({ nombre: n, correo: m, telefono: t });
    setGuardando(false);
    if (!r.ok) {
      setErr(r.campos ?? {});
      if (!r.campos) toast(r.error);
      return;
    }
    toast(m !== perfil.correo ? "Datos guardados. Desde ahora ingresas con el correo nuevo." : "Datos guardados");
  };

  // Foto: se recorta a un cuadrado de 256 px en el navegador.
  const [errFoto, setErrFoto] = useState("");
  const foto = async (file: File | undefined) => {
    setErrFoto("");
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) return setErrFoto("Usa una imagen JPG, PNG o WEBP.");
    if (file.size > 5 * 1024 * 1024) return setErrFoto("La imagen pesa más de 5 MB.");
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = async () => {
      const s = Math.min(img.naturalWidth, img.naturalHeight);
      const c = document.createElement("canvas");
      c.width = c.height = 256;
      c.getContext("2d")!.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, 256, 256);
      URL.revokeObjectURL(url);
      const r = await subirFoto(c.toDataURL("image/jpeg", 0.9));
      if (r.ok) toast("Foto actualizada");
      else setErrFoto(r.error);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setErrFoto("No pudimos leer la imagen.");
    };
    img.src = url;
  };

  // Contraseña
  const [pw0, setPw0] = useState("");
  const [pw1, setPw1] = useState("");
  const [pw2, setPw2] = useState("");
  const [errPw, setErrPw] = useState<Record<string, string>>({});
  const form = useRef<HTMLFormElement>(null);
  const cambiar = async (e: React.FormEvent) => {
    e.preventDefault();
    const ev = evaluarClave(pw1, pw2);
    const x: Record<string, string> = {};
    if (!pw0) x.actual = "Escribe tu contraseña actual.";
    if (!ev.cumple) x.nueva = "La nueva contraseña no cumple todas las reglas.";
    else if (pw1 === pw0) x.nueva = "Debe ser distinta de la actual.";
    if (!pw2 || pw1 !== pw2) x.repetida = "Las contraseñas no coinciden.";
    setErrPw(x);
    if (Object.keys(x).length) {
      setTimeout(() => form.current?.querySelector<HTMLElement>(".err")?.focus(), 0);
      return;
    }
    const r = await cambiarContrasena(pw0, pw1);
    if (!r.ok) {
      setErrPw(r.campos ?? { actual: r.error });
      return;
    }
    setPw0("");
    setPw1("");
    setPw2("");
    toast("Contraseña actualizada");
  };

  // Avisos por correo: el interruptor cambia al tiro (optimista) y queda bloqueado mientras se guarda; si falla, vuelve atrás.
  const [avisoLocal, setAvisoLocal] = useState<Record<string, boolean>>({});
  const [guardandoAviso, setGuardandoAviso] = useState<Record<string, boolean>>({});
  const avisoOn = (k: string) => avisoLocal[k] ?? !!perfil.avisos[k];
  const cambiarAviso = async (k: string, on: boolean) => {
    setAvisoLocal((x) => ({ ...x, [k]: on }));
    setGuardandoAviso((x) => ({ ...x, [k]: true }));
    const r = await guardarAviso(k, on);
    setGuardandoAviso((x) => ({ ...x, [k]: false }));
    // Con éxito la página ya trae el valor guardado; si falla, el interruptor vuelve a como estaba.
    setAvisoLocal((x) => {
      const y = { ...x };
      delete y[k];
      return y;
    });
    toast(r.ok ? "Preferencia guardada" : r.error);
  };
  const activos = AVISOS.filter((o) => avisoOn(o.k)).length;
  const otras = sesiones.filter((s) => !s.actual).length;

  return (
    <main className="pc-main">
      <div className="ms-head">
        <div>
          <h2 className="ms-title">Mi perfil</h2>
          <p className="pc-sub ms-lead">Tus datos, tu contraseña y los avisos que recibes del portal.</p>
        </div>
      </div>
      {soloLectura && <p className="ed-note" style={{ marginBottom: 16 }}><b>Vista cliente.</b> Estás viendo el portal como administrador: aquí no se puede cambiar nada.</p>}
      <div className="pf-grid">
        <div className="pf-col">
          <section className="card pf-card" aria-labelledby="pfT1">
            <h3 id="pfT1">Datos personales</h3>
            <div className="pf-photo">
              <span className="pf-av">
                {/* eslint-disable-next-line @next/next/no-img-element -- foto subida por la cuenta (data URL) */}
                {perfil.foto ? <img src={perfil.foto} alt="Tu foto" /> : iniciales(perfil.nombre)}
              </span>
              <div>
                {!soloLectura && (
                  <div className="pf-pbtns">
                    <label className="btn-out sm">
                      Cambiar foto
                      <input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { foto(e.target.files?.[0]); e.target.value = ""; }} />
                    </label>
                    {perfil.foto && (
                      <button type="button" className="pf-link" onClick={async () => { const r = await quitarFoto(); toast(r.ok ? "Foto quitada" : r.error); }}>
                        Quitar foto
                      </button>
                    )}
                  </div>
                )}
                <p className="pf-hint">JPG, PNG o WEBP de hasta 5 MB. La recortamos a un cuadrado.</p>
                <p className="msg" role={errFoto ? "alert" : undefined}>{errFoto}</p>
              </div>
            </div>
            <div className="g2">
              <div className="fr">
                <label htmlFor="pfNom">Nombre y apellido</label>
                <input className={"input" + (err.nombre ? " err" : "")} id="pfNom" autoComplete="name" maxLength={80} value={nom} readOnly={soloLectura} onChange={(e) => { setNom(e.target.value); setErr((x) => ({ ...x, nombre: "" })); }} aria-describedby="pfNomMsg" />
                <p className="msg" id="pfNomMsg" role={err.nombre ? "alert" : undefined}>{err.nombre ?? ""}</p>
              </div>
              <div className="fr">
                <label htmlFor="pfMail">Correo</label>
                <input className={"input" + (err.correo ? " err" : "")} id="pfMail" type="email" autoComplete="email" maxLength={120} value={mail} readOnly={soloLectura} onChange={(e) => { setMail(e.target.value); setErr((x) => ({ ...x, correo: "" })); }} aria-describedby="pfMailMsg" />
                <p className="pf-hint">Es tu usuario para ingresar al portal.</p>
                <p className="msg" id="pfMailMsg" role={err.correo ? "alert" : undefined}>{err.correo ?? ""}</p>
              </div>
              <div className="fr">
                <label htmlFor="pfTel">Teléfono <span className="pf-opt">(opcional)</span></label>
                <CampoTelefono id="pfTel" valor={tel} onCambio={(v) => { if (!soloLectura) { setTel(v); setErr((x) => ({ ...x, telefono: "" })); } }} error={err.telefono} />
                <p className="pf-hint">9 dígitos. Lo usamos solo para coordinar visitas.</p>
                <p className="msg" id="pfTelMsg" role={err.telefono ? "alert" : undefined}>{err.telefono ?? ""}</p>
              </div>
            </div>
            <div className="pf-f">
              {sucio && <button type="button" className="btn-out" onClick={descartar}>Descartar</button>}
              <button type="button" className="btn-pri" disabled={!sucio || guardando || soloLectura} onClick={guardar}>Guardar cambios</button>
            </div>
          </section>

          <section className="card pf-card" aria-labelledby="pfT2">
            <h3 id="pfT2">Contraseña</h3>
            <form ref={form} className="pf-pwg" noValidate onSubmit={cambiar}>
              <input type="text" autoComplete="username" value={perfil.correo} readOnly hidden />
              <div className="fr">
                <label htmlFor="pfPw0">Contraseña actual</label>
                <CampoClave id="pfPw0" valor={pw0} onCambio={(v) => { setPw0(v); setErrPw((x) => ({ ...x, actual: "" })); }} autoComplete="current-password" error={errPw.actual} />
                <p className="msg" id="pfPw0Msg" role={errPw.actual ? "alert" : undefined}>{errPw.actual ?? ""}</p>
              </div>
              <div className="g2">
                <div className="fr">
                  <label htmlFor="pfPw1">Nueva contraseña</label>
                  <CampoClave id="pfPw1" valor={pw1} onCambio={(v) => { setPw1(v); setErrPw((x) => ({ ...x, nueva: "" })); }} autoComplete="new-password" error={errPw.nueva} />
                  <p className="msg" id="pfPw1Msg" role={errPw.nueva ? "alert" : undefined}>{errPw.nueva ?? ""}</p>
                </div>
                <div className="fr">
                  <label htmlFor="pfPw2">Repite la nueva contraseña</label>
                  <CampoClave id="pfPw2" valor={pw2} onCambio={(v) => { setPw2(v); setErrPw((x) => ({ ...x, repetida: "" })); }} autoComplete="new-password" error={errPw.repetida} />
                  <p className="msg" id="pfPw2Msg" role={errPw.repetida ? "alert" : undefined}>{errPw.repetida ?? ""}</p>
                </div>
              </div>
              <ReglasClave nueva={pw1} repetida={pw2} />
              <div className="pf-f" style={{ marginTop: 4 }}>
                <button className="btn-pri" type="submit" disabled={soloLectura}>Cambiar contraseña</button>
              </div>
            </form>
          </section>
        </div>

        <aside className="pf-col">
          <section className="card pf-card" aria-labelledby="pfT3">
            <h3 id="pfT3">Tu acceso</h3>
            <dl className="pf-dl">
              <dt>Rol</dt><dd>{perfil.rolTexto}</dd>
              <dt>Alcance</dt><dd>{perfil.alcanceTexto}</dd>
              <dt>Cliente</dt><dd>{cliente.nombre} ({cliente.razonSocial})</dd>
            </dl>
            <p className="pf-note">El tipo de cuenta y las tiendas que ves los asigna el administrador de tu empresa en Credenciales de locales.</p>
          </section>
          <section className="card pf-card" aria-labelledby="pfT4">
            <h3 id="pfT4" style={{ marginBottom: 4 }}>Avisos por correo</h3>
            <p className="pf-hint" style={{ marginBottom: 14 }} aria-live="polite">{activos ? `Recibes ${activos} de ${AVISOS.length} avisos en ${perfil.correo}.` : "No recibes avisos por correo."}</p>
            <div className="pf-sw">
              {AVISOS.map((o) => (
                <label key={o.k}>
                  <span><b>{o.t}</b><small>{o.s}</small></span>
                  <span className="switch">
                    <input
                      type="checkbox"
                      checked={avisoOn(o.k)}
                      disabled={soloLectura || !!guardandoAviso[o.k]}
                      aria-busy={!!guardandoAviso[o.k]}
                      onChange={(e) => cambiarAviso(o.k, e.target.checked)}
                    />
                    <i />
                  </span>
                </label>
              ))}
            </div>
          </section>
          <section className="card pf-card" aria-labelledby="pfT5">
            <h3 id="pfT5" style={{ marginBottom: 4 }}>Sesiones abiertas</h3>
            <p className="pf-hint" style={{ marginBottom: 12 }}>Dispositivos donde tu cuenta tiene sesión iniciada.</p>
            <ul className="pf-ses">
              {sesiones.map((s) => (
                <li key={s.id}>
                  <span className="ic">{s.icono === "tel" ? <IcTel /> : <IcPc />}</span>
                  <div><b>{s.dispositivo}</b><small>{s.lugar} · {s.cuando}</small></div>
                  {s.actual ? (
                    <span className="now">Este dispositivo</span>
                  ) : (
                    !soloLectura && (
                      <button type="button" className="x" aria-label={`Cerrar sesión en ${s.dispositivo}`} onClick={async () => { const r = await cerrarSesionDispositivo(s.id); toast(r.ok ? `Sesión cerrada en ${s.dispositivo}` : r.error); }}>
                        Cerrar
                      </button>
                    )
                  )}
                </li>
              ))}
            </ul>
            {otras > 0 && !soloLectura && (
              <button
                type="button"
                className="btn-out sm pf-sesall"
                onClick={async () => {
                  const r = await cerrarOtrasSesiones();
                  if (r.ok) toast(`${r.datos.cerradas} ${plural(r.datos.cerradas, "sesión cerrada", "sesiones cerradas")}`);
                  else toast(r.error);
                }}
              >
                Cerrar las demás sesiones
              </button>
            )}
          </section>
        </aside>
      </div>
    </main>
  );
}
