"use client";
import { useRef, useState } from "react";
import { cambiarClaveAdm, cerrarOtrasSesionesAdm, cerrarSesionAdm, dosPasosAdm, guardarAvisoAdm, guardarPerfilAdm, quitarFotoAdm, subirFotoAdm } from "@/app/actions/panel/admin";
import { CampoClave, CampoTelefono, ReglasClave } from "@/components/ui/Campos";
import { DialogoConfirmacion } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import type { PerfilAdm, SesionAbierta } from "@/lib/datos/contratos/modulos";
import { hhmm } from "@/lib/datos/reglas/fechas";
import { correoValido, evaluarClave, iniciales, plural, telDigitos } from "@/lib/datos/reglas/texto";
import { diasDesde, fechaCorta, fechaDe, useAccion } from "../comun";

// Mi cuenta del admin (prototipo: data-view="adm-perfil", renderAP): datos
// personales con foto, contraseña, tu acceso, avisos por correo y seguridad
// (verificación en dos pasos y sesiones abiertas). Se entra desde la tarjeta
// del usuario al pie del menú.

const IcPc = () => (<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="13" rx="2" /><path d="M8 21h8M12 17v4" /></svg>);
const IcTel = () => (<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="6" y="2" width="12" height="20" rx="2" /><path d="M11 18h2" /></svg>);

/** «Hoy a las 08:45», «Ayer a las 19:10», «21/11/2026 a las 10:00» o «—» si no hay dato válido. */
export function ultimoIngreso(iso: string | null | undefined, hoy: string): string {
  const f = fechaDe(iso);
  if (!f) return "—";
  const n = diasDesde(iso, hoy);
  const hora = /[T ]\d{2}:\d{2}/.test(String(iso)) ? ` a las ${hhmm(f.getHours() * 60 + f.getMinutes())}` : "";
  if (n === 0) return "Hoy" + hora;
  if (n === 1) return "Ayer" + hora;
  return fechaCorta(iso) + hora;
}

export function MiCuentaAdm({ p, sesiones, hoy }: { p: PerfilAdm; sesiones: SesionAbierta[]; hoy: string }) {
  const toast = useToast();
  const correr = useAccion();
  // Cambios que se ven al instante y se revierten si el servidor dice que no (prototipo: el interruptor responde al toque).
  const [avisosYa, setAvisosYa] = useState<Record<string, boolean>>({});
  const [dosPasosYa, setDosPasosYa] = useState<boolean | null>(null);
  const [subiendo, setSubiendo] = useState(false);
  const avisos = Array.isArray(p.avisos) ? p.avisos : [];
  const avisoOn = (k: string, on: boolean) => avisosYa[k] ?? on;
  const dosPasos = dosPasosYa ?? !!p.dosPasos;
  const [d, setD] = useState({ nombre: p.nombre, correo: p.correo, tel: p.telefono, cargo: p.cargo });
  const [err, setErr] = useState<Record<string, string>>({});
  const [errFoto, setErrFoto] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [conf2fa, setConf2fa] = useState(false);
  const datos = useRef<HTMLElement>(null);
  const sucio = d.nombre.trim() !== p.nombre || d.correo.trim().toLowerCase() !== p.correo || telDigitos(d.tel) !== telDigitos(p.telefono) || d.cargo.trim() !== p.cargo;
  const set = (k: keyof typeof d, campo = k as string) => (v: string) => {
    setD((x) => ({ ...x, [k]: v }));
    setErr((e) => ({ ...e, [campo]: "" }));
  };
  const descartar = () => {
    setD({ nombre: p.nombre, correo: p.correo, tel: p.telefono, cargo: p.cargo });
    setErr({});
  };
  const guardar = async () => {
    const e: Record<string, string> = {};
    const nombre = d.nombre.trim().replace(/\s+/g, " ");
    const correo = d.correo.trim().toLowerCase();
    const t = telDigitos(d.tel);
    if (nombre.length < 3) e.nombre = "Escribe tu nombre y apellido.";
    if (!correoValido(correo)) e.correo = "Revisa el formato del correo.";
    if (t && t.length !== 9) e.telefono = "Debe tener 9 dígitos, por ejemplo 9 1234 5678.";
    setErr(e);
    if (Object.keys(e).length) return setTimeout(() => datos.current?.querySelector<HTMLElement>(".err")?.focus(), 30);
    setGuardando(true);
    const r = await correr(guardarPerfilAdm({ nombre, correo, telefono: t, cargo: d.cargo }));
    setGuardando(false);
    if (!r.ok) {
      setErr(r.campos ?? {});
      return;
    }
    toast(correo !== p.correo ? "Datos guardados. Te enviamos un correo para confirmar la dirección nueva." : "Datos guardados");
  };
  const foto = (file: File | undefined) => {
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
      setSubiendo(true);
      const r = await correr(subirFotoAdm(c.toDataURL("image/jpeg", 0.9)));
      setSubiendo(false);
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
  const [pw, setPw] = useState({ a: "", n: "", r: "" });
  const [errPw, setErrPw] = useState<Record<string, string>>({});
  const form = useRef<HTMLFormElement>(null);
  const cambiar = async (e: React.FormEvent) => {
    e.preventDefault();
    const ev = evaluarClave(pw.n, pw.r);
    const x: Record<string, string> = {};
    if (!pw.a) x.actual = "Escribe tu contraseña actual.";
    if (!ev.cumple) x.nueva = "La nueva contraseña no cumple todas las reglas.";
    else if (pw.n === pw.a) x.nueva = "Debe ser distinta de la actual.";
    if (pw.n && pw.r !== pw.n) x.repetida = "No coincide con la nueva contraseña.";
    setErrPw(x);
    if (Object.keys(x).length) return setTimeout(() => form.current?.querySelector<HTMLElement>(".err")?.focus(), 30);
    const r = await correr(cambiarClaveAdm(pw.a, pw.n));
    if (!r.ok) return setErrPw(r.campos && Object.values(r.campos).some(Boolean) ? r.campos : {});
    setPw({ a: "", n: "", r: "" });
    toast("Contraseña actualizada");
  };

  const activos = avisos.filter((o) => avisoOn(o.k, o.on)).length;
  const otras = sesiones.filter((s) => !s.actual).length;
  const cambiarAviso = async (k: string, on: boolean) => {
    setAvisosYa((x) => ({ ...x, [k]: on }));
    const r = await correr(guardarAvisoAdm(k, on));
    // Si falla, vuelve a lo guardado (el toast ya avisó); si resulta, los datos frescos ya lo traen.
    setAvisosYa((x) => {
      const y = { ...x };
      delete y[k];
      return y;
    });
    if (r.ok) toast("Preferencia guardada");
  };
  const cambiarDosPasos = async (activa: boolean) => {
    setDosPasosYa(activa);
    const r = await correr(dosPasosAdm(activa));
    setDosPasosYa(null);
    if (r.ok) toast(activa ? "Verificación en dos pasos activada" : "Verificación en dos pasos desactivada");
  };
  const msg = (k: string, e?: string) => <p className="msg" id={k + "Msg"} role={e ? "alert" : undefined}>{e ?? ""}</p>;

  return (
    <main className="pc-main">
      <div className="ms-head">
        <div>
          <h2 className="ms-title">Mi cuenta</h2>
          <p className="pc-sub ms-lead">Tus datos, tu contraseña y la seguridad de tu cuenta de administrador.</p>
        </div>
      </div>
      <div className="pf-grid">
        <div className="pf-col">
          <section ref={datos} className="card pf-card" aria-labelledby="apT1">
            <h3 id="apT1">Datos personales</h3>
            <div className="pf-photo">
              <span className="pf-av">
                {/* eslint-disable-next-line @next/next/no-img-element -- foto subida por la cuenta (data URL) */}
                {p.foto ? <img src={p.foto} alt="Tu foto" /> : iniciales(p.nombre)}
              </span>
              <div>
                <div className="pf-pbtns">
                  <label className="btn-out sm" aria-disabled={subiendo || undefined}>
                    {subiendo ? "Subiendo…" : "Cambiar foto"}
                    <input type="file" accept="image/jpeg,image/png,image/webp" hidden disabled={subiendo} onChange={(e) => { foto(e.target.files?.[0]); e.target.value = ""; }} />
                  </label>
                  {p.foto && <button type="button" className="pf-link" disabled={subiendo} onClick={async () => { setErrFoto(""); const r = await correr(quitarFotoAdm()); if (r.ok) toast("Foto quitada"); }}>Quitar foto</button>}
                </div>
                <p className="pf-hint">JPG, PNG o WEBP de hasta 5 MB. La recortamos a un cuadrado.</p>
                <p className="msg" role={errFoto ? "alert" : undefined}>{errFoto}</p>
              </div>
            </div>
            <div className="g2">
              <div className="fr">
                <label htmlFor="apNom">Nombre y apellido</label>
                <input className={"input" + (err.nombre ? " err" : "")} id="apNom" autoComplete="name" maxLength={80} value={d.nombre} onChange={(e) => set("nombre")(e.target.value)} aria-describedby="apNomMsg" />
                {msg("apNom", err.nombre)}
              </div>
              <div className="fr">
                <label htmlFor="apMail">Correo</label>
                <input className={"input" + (err.correo ? " err" : "")} id="apMail" type="email" autoComplete="email" maxLength={120} value={d.correo} onChange={(e) => set("correo")(e.target.value)} aria-describedby="apMailMsg" />
                <p className="pf-hint">Recibes aquí los avisos y los enlaces para recuperar tu acceso.</p>
                {msg("apMail", err.correo)}
              </div>
              <div className="fr">
                <label htmlFor="apTel">Teléfono <span className="pf-opt">(opcional)</span></label>
                <CampoTelefono id="apTel" valor={d.tel} onCambio={set("tel", "telefono")} error={err.telefono} />
                <p className="pf-hint">9 dígitos, por ejemplo 9 1234 5678.</p>
                {msg("apTel", err.telefono)}
              </div>
              <div className="fr">
                <label htmlFor="apCargo">Cargo <span className="pf-opt">(opcional)</span></label>
                <input className="input" id="apCargo" maxLength={60} autoComplete="organization-title" value={d.cargo} onChange={(e) => set("cargo")(e.target.value)} />
              </div>
            </div>
            <div className="pf-f">
              {sucio && <button type="button" className="btn-out" onClick={descartar}>Descartar</button>}
              <button type="button" className="btn-pri" disabled={!sucio || guardando} onClick={guardar}>Guardar cambios</button>
            </div>
          </section>

          <section className="card pf-card" aria-labelledby="apT2">
            <h3 id="apT2">Contraseña</h3>
            <form ref={form} className="pf-pwg" noValidate onSubmit={cambiar}>
              <input type="text" autoComplete="username" value={p.usuario} readOnly hidden />
              <div className="fr">
                <label htmlFor="apPw0">Contraseña actual</label>
                <CampoClave id="apPw0" valor={pw.a} onCambio={(v) => { setPw({ ...pw, a: v }); setErrPw({ ...errPw, actual: "" }); }} autoComplete="current-password" error={errPw.actual} />
                {msg("apPw0", errPw.actual)}
              </div>
              <div className="g2">
                <div className="fr">
                  <label htmlFor="apPw1">Nueva contraseña</label>
                  <CampoClave id="apPw1" valor={pw.n} onCambio={(v) => { setPw({ ...pw, n: v }); setErrPw({ ...errPw, nueva: "" }); }} autoComplete="new-password" error={errPw.nueva} />
                  {msg("apPw1", errPw.nueva)}
                </div>
                <div className="fr">
                  <label htmlFor="apPw2">Repite la nueva contraseña</label>
                  <CampoClave id="apPw2" valor={pw.r} onCambio={(v) => { setPw({ ...pw, r: v }); setErrPw({ ...errPw, repetida: "" }); }} autoComplete="new-password" error={errPw.repetida} />
                  {msg("apPw2", errPw.repetida)}
                </div>
              </div>
              <ReglasClave nueva={pw.n} repetida={pw.r} />
              <div className="pf-f" style={{ marginTop: 4 }}><button className="btn-pri" type="submit">Cambiar contraseña</button></div>
            </form>
          </section>
        </div>

        <aside className="pf-col">
          <section className="card pf-card" aria-labelledby="apT3">
            <h3 id="apT3">Tu acceso</h3>
            <dl className="pf-dl">
              <dt>Usuario</dt><dd>{p.usuario || "—"}</dd>
              <dt>Rol</dt><dd>{p.rol || "—"}</dd>
              <dt>Alcance</dt><dd>{p.alcance || "—"}</dd>
              <dt>Último ingreso</dt><dd>{ultimoIngreso(p.ingreso, hoy)}</dd>
              <dt>Cuenta creada</dt><dd>{fechaCorta(p.creada)}</dd>
            </dl>
            <p className="pf-note">Tu usuario y tu rol de administrador no se cambian desde aquí: los gestiona TI de Grupo DMC.</p>
          </section>
          <section className="card pf-card" aria-labelledby="apT4">
            <h3 id="apT4" style={{ marginBottom: 4 }}>Avisos por correo</h3>
            <p className="pf-hint" style={{ marginBottom: 14 }} aria-live="polite">{!avisos.length ? "Todavía no hay avisos por correo para configurar." : activos ? `Recibes ${activos} de ${avisos.length} avisos${p.correo ? ` en ${p.correo}` : ""}.` : "No recibes avisos por correo."}</p>
            <div className="pf-sw">
              {avisos.map((o) => (
                <label key={o.k}>
                  <span><b>{o.t}</b><small>{o.s}</small></span>
                  <span className="switch">
                    <input type="checkbox" checked={avisoOn(o.k, o.on)} onChange={(e) => cambiarAviso(o.k, e.target.checked)} />
                    <i />
                  </span>
                </label>
              ))}
            </div>
          </section>
          <section className="card pf-card" aria-labelledby="apT5">
            <h3 id="apT5" style={{ marginBottom: 12 }}>Seguridad</h3>
            <div className="pf-sw">
              <label>
                <span>
                  <b>Verificación en dos pasos</b>
                  <small>{dosPasos ? `Te pedimos un código enviado a +56 ${p.telefono || "tu teléfono"} al entrar desde un equipo nuevo.` : "Desactivada: basta tu contraseña para entrar."}</small>
                </span>
                <span className="switch">
                  <input
                    type="checkbox"
                    checked={dosPasos}
                    onChange={(e) => {
                      // Se apaga solo si lo confirma.
                      if (!e.target.checked) return setConf2fa(true);
                      cambiarDosPasos(true);
                    }}
                  />
                  <i />
                </span>
              </label>
            </div>
            <p className="pf-hint" style={{ margin: "14px 0 10px", paddingTop: 12, borderTop: "1px solid var(--line)" }}>
              <b style={{ color: "var(--ink)", fontWeight: 600 }}>Sesiones abiertas.</b> Dispositivos donde tu cuenta tiene sesión iniciada.
            </p>
            {!sesiones.length && <p className="vs-none">No hay sesiones para mostrar.</p>}
            <ul className="pf-ses">
              {sesiones.map((s) => (
                <li key={s.id}>
                  <span className="ic">{s.icono === "tel" ? <IcTel /> : <IcPc />}</span>
                  <div><b>{s.dispositivo || "Dispositivo"}</b><small>{[s.lugar, s.cuando].filter(Boolean).join(" · ")}</small></div>
                  {s.actual ? (
                    <span className="now">Este dispositivo</span>
                  ) : (
                    <button type="button" className="x" aria-label={`Cerrar sesión en ${s.dispositivo}`} onClick={async () => { const r = await correr(cerrarSesionAdm(s.id)); if (r.ok) toast(`Sesión cerrada en ${s.dispositivo || "ese dispositivo"}`); }}>Cerrar</button>
                  )}
                </li>
              ))}
            </ul>
            {otras > 0 && (
              <button
                type="button"
                className="btn-out sm pf-sesall"
                onClick={async () => {
                  const r = await correr(cerrarOtrasSesionesAdm());
                  if (r.ok) { const n = Number(r.datos?.cerradas) || 0; toast(`${n} ${plural(n, "sesión cerrada", "sesiones cerradas")}`); }
                }}
              >
                Cerrar las demás sesiones
              </button>
            )}
          </section>
        </aside>
      </div>
      <DialogoConfirmacion
        abierto={conf2fa}
        onCerrar={() => setConf2fa(false)}
        titulo="¿Desactivar la verificación en dos pasos?"
        textoConfirmar="Desactivar"
        onConfirmar={() => cambiarDosPasos(false)}
      >
        <p>Tu cuenta administra a todos los clientes. Sin el código, cualquiera que sepa tu contraseña podría entrar.</p>
      </DialogoConfirmacion>
    </main>
  );
}
