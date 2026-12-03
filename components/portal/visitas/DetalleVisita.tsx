"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useMenu } from "@/components/ui/Barra";
import { IcAbajo, IcDer, IcDescargar, IcIzq } from "@/components/ui/Iconos";
import { useToast } from "@/components/ui/Toast";
import type { Sucursal, VisitaDetalle } from "@/lib/datos/contratos/modulos";
import { deTexto, dmy, hhmm } from "@/lib/datos/reglas/fechas";
import { FIRMA_VIEWBOX, trazoFirma } from "@/lib/datos/reglas/firma";
import { normalizar } from "@/lib/datos/reglas/texto";
import { leerNavVisitas } from "./navegacion";
import { estadoVisita } from "./comun";

// Detalle de una visita (prototipo: renderVD, «mismo orden que el sistema de
// técnicos»). Solo lectura. Las descargas van a los Route Handlers de
// app/api/portal/visitas/[folio]: el acta exige el permiso «Descargar actas en PDF».

interface Props {
  v: VisitaDetalle;
  sucursal: Sucursal;
  local: string;
  cliente: string;
  /** Todas las visitas del alcance, de la más reciente a la más antigua (respaldo de anterior/siguiente). */
  todas: string[];
  puedePdf: boolean;
}

const ICAM = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z" />
    <circle cx="12" cy="13" r="3" />
  </svg>
);
const ICHK = (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M20 6 9 17l-5-5" />
  </svg>
);

/** Descarga un archivo de un Route Handler sin salir de la página. */
function descargar(href: string) {
  const a = document.createElement("a");
  a.href = href;
  a.rel = "noopener";
  a.download = "";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function DetalleVisita({ v, sucursal: s, local, cliente, todas, puedePdf }: Props) {
  const router = useRouter();
  const toast = useToast();
  const menu = useMenu();
  const e = estadoVisita(v.problemas.length);
  const fecha = deTexto(v.fecha);
  const fotos = v.evidencia.filter((x) => x.tipo === "foto");
  const videos = v.evidencia.filter((x) => x.tipo === "video");
  const base = `/api/portal/visitas/${encodeURIComponent(v.folio)}`;

  // ── Anterior / siguiente (vdNav) ──
  const [nav, setNav] = useState<string[]>(todas);
  useEffect(() => {
    const guardada = leerNavVisitas();
    if (guardada?.includes(v.folio)) setNav(guardada);
  }, [v.folio]);
  const i = nav.indexOf(v.folio);
  const ir = (d: number) => {
    const n = nav[i + d];
    if (i >= 0 && n) router.push(`/portal/visitas/${encodeURIComponent(n)}`);
  };
  useEffect(() => {
    const fn = (ev: KeyboardEvent) => {
      const t = ev.target as HTMLElement | null;
      if (t?.matches?.("input,select,textarea") || (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight")) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const n = nav[i + (ev.key === "ArrowLeft" ? -1 : 1)];
      if (i >= 0 && n) router.push(`/portal/visitas/${encodeURIComponent(n)}`);
    };
    document.addEventListener("keydown", fn);
    return () => document.removeEventListener("keydown", fn);
  }, [nav, i, router]);

  const bajarActa = () => {
    menu.setAbierto(false);
    toast(`Descargando el acta ${v.folio}`);
    descargar(`${base}/acta`);
  };
  const bajarMedia = (tipo: "fotos" | "videos") => {
    menu.setAbierto(false);
    toast(`Preparando ${tipo === "fotos" ? "las fotos" : "los videos"} en un ZIP`);
    descargar(`${base}/media?tipo=${tipo}`);
  };
  const ver = () => toast("Las fotos y videos se cargan desde el servidor");

  const shown = Math.min(fotos.length, 5);
  const mas = fotos.length - shown;
  const hora = (k: number) => hhmm(Math.min(v.termino, v.inicio + Math.round(((v.termino - v.inicio) * (k + 1)) / (shown + 1))));
  const dur = (sg: number | null) => (sg == null ? "" : `${Math.floor(sg / 60)}:${String(sg % 60).padStart(2, "0")}`);
  const mallDistinto = s.mall && normalizar(s.mall) !== normalizar(local);

  return (
    <main className="pc-main vd">
      <Link className="vd-back" href="/portal/visitas">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M19 12H5M11 18l-6-6 6-6" />
        </svg>
        Visitas
      </Link>
      <div className="vd-head">
        <div>
          <h2 className="vd-t">
            {v.folio}
            <span className={`pb-st ${e[0]}`}>{e[1]}</span>
          </h2>
          <p className="vd-sub">{cliente} · {local} · {v.motivo}</p>
          <p className="vd-sub">{dmy(fecha)} · {hhmm(v.inicio)}–{hhmm(v.termino)}</p>
        </div>
        <div className="vd-act">
          <button type="button" className="pc-ib" aria-label="Visita más reciente" disabled={i <= 0} onClick={() => ir(-1)}>
            <IcIzq />
          </button>
          <button type="button" className="pc-ib" aria-label="Visita más antigua" disabled={i < 0 || i >= nav.length - 1} onClick={() => ir(1)}>
            <IcDer />
          </button>
          <div className="pc-dd" ref={menu.caja}>
            <button ref={menu.boton} type="button" className="btn-pri ms-btn" aria-haspopup="true" aria-expanded={menu.abierto} onClick={() => menu.setAbierto(!menu.abierto)}>
              <IcDescargar />
              Descargar
              <IcAbajo />
            </button>
            <div className={"pc-menu" + (menu.abierto ? " open" : "")} role="menu">
              {puedePdf && (
                <button type="button" role="menuitem" onClick={bajarActa}>
                  Acta en PDF
                </button>
              )}
              <button type="button" role="menuitem" disabled={!fotos.length} onClick={() => bajarMedia("fotos")}>
                Todas las fotos ({fotos.length})
              </button>
              <button type="button" role="menuitem" disabled={!videos.length} onClick={() => bajarMedia("videos")}>
                Todos los videos ({videos.length})
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="vd-grid">
        <div className="vd-main">
          <section className="card vd-c">
            <div className="vd-ch">
              <h3>Trabajo solicitado</h3>
              <span className="vd-by">{v.origen}</span>
            </div>
            <p className="vd-box">{v.solicitado}</p>
          </section>
          <section className="card vd-c">
            <div className="vd-ch">
              <h3>Trabajo realizado<em>{v.trabajos.length}</em></h3>
            </div>
            <div className="vd-work">
              <small>{v.motivo}</small>
              {v.trabajos.length ? (
                v.trabajos.map((t, i) => (
                  // Dos trabajos pueden tener el mismo texto: la clave es la posición.
                  <div key={i} className="vd-wi">
                    {ICHK}
                    <span>{t}</span>
                  </div>
                ))
              ) : (
                <span className="vs-none">Sin detalle de trabajos.</span>
              )}
            </div>
          </section>
          <section className="card vd-c">
            <div className="vd-ch">
              <h3>Observaciones del técnico</h3>
            </div>
            <p className="vd-box">{v.observaciones}</p>
          </section>
          <section className="card vd-c">
            <div className="vd-ch">
              <h3>Problemas levantados<em>{v.problemas.length}</em></h3>
            </div>
            {v.problemas.length ? (
              v.problemas.map((p, k) => (
                <div key={k} className="vd-pb">
                  <span>
                    <b>{p.tipo}</b>
                    <small>Registrado por {v.tecnico.nombre} a las {hhmm(v.inicio + 10)}</small>
                  </span>
                  <span className={`pb-st ${/Resuelto/.test(p.estado) ? "ok" : "amb"}`}>{p.estado}</span>
                </div>
              ))
            ) : (
              <p className="vd-none">Sin problemas registrados en esta visita.</p>
            )}
          </section>
          <section className="card vd-c">
            <div className="vd-ch">
              <h3>Evidencia</h3>
            </div>
            <div className="vd-eh">
              <span>Fotos del trabajo ({fotos.length})</span>
              {!!fotos.length && (
                <button type="button" className="btn-out sm" onClick={() => bajarMedia("fotos")}>
                  Descargar todas las fotos
                </button>
              )}
            </div>
            {fotos.length ? (
              <div className="vd-ph">
                {fotos.slice(0, shown).map((f, k) => (
                  <button key={f.id} type="button" className="vd-ft" aria-label={`Ver foto ${k + 1}`} onClick={ver}>
                    {ICAM}
                    <span>
                      <b>Foto</b>
                      <i>{k === shown - 1 && mas > 0 ? "+" + mas : hora(k)}</i>
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="vd-none">Sin fotos.</p>
            )}
            <div className="vd-eh">
              <span>Videos del trabajo ({videos.length})</span>
              {!!videos.length && (
                <button type="button" className="btn-out sm" onClick={() => bajarMedia("videos")}>
                  Descargar todos los videos
                </button>
              )}
            </div>
            {videos.length ? (
              <div className="vd-ph">
                {videos.slice(0, 3).map((x, k) => (
                  <button key={x.id} type="button" className="vd-vd" aria-label={`Ver video ${k + 1}`} onClick={ver}>
                    <svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                      <path d="M8 5v14l11-7z" />
                    </svg>
                    <span>
                      <b>Video del trabajo</b>
                      <i>{dur(x.duracion)}</i>
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="vd-none">Sin videos.</p>
            )}
          </section>
        </div>

        <aside className="vd-side">
          <section className="card vd-c">
            <div className="vd-ch">
              <h3>Detalle de la visita</h3>
            </div>
            <dl className="vd-dl">
              <div><dt>Fecha</dt><dd>{dmy(fecha)}</dd></div>
              <div><dt>Llegada</dt><dd>{hhmm(v.inicio)}</dd></div>
              <div><dt>En terreno</dt><dd>{hhmm(v.inicio)}, {v.termino - v.inicio} min en la tienda</dd></div>
              <div>
                <dt>Sucursal</dt>
                <dd>
                  {local}
                  <small>{mallDistinto ? s.mall + " · " : ""}{s.comuna}, {s.region}</small>
                </dd>
              </div>
              <div>
                <dt>Técnico</dt>
                <dd>
                  {v.tecnico.nombre}
                  <small>{v.ayudante ? "Con " + v.ayudante.nombre : "Sin ayudante"}</small>
                </dd>
              </div>
              <div><dt>Folio</dt><dd>{v.folio}</dd></div>
            </dl>
          </section>
          <section className="card vd-c">
            <div className="vd-last">
              <small>Último movimiento</small>
              <b>Acta cerrada y firmada en terreno</b>
            </div>
            <ol className="vd-tl">
              <li><span>Llegada del técnico</span><small>{hhmm(v.inicio)}</small></li>
              {v.firma && <li><span>Acta firmada por {v.firma.nombre.split(" ")[0]}</span><small>{hhmm(v.termino)}</small></li>}
              <li><span>Acta enviada a tu correo</span><small>{hhmm(v.termino + 2)}</small></li>
            </ol>
          </section>
          <section className="card vd-c">
            <div className="vd-ch">
              <h3>Recepción conforme</h3>
            </div>
            {v.firma ? (
              <>
                <svg className="vd-sig" viewBox={FIRMA_VIEWBOX} aria-hidden="true">
                  <path d={trazoFirma(v.folio)} fill="none" stroke="#231a29" strokeWidth="1.6" strokeLinecap="round" />
                </svg>
                <div className="vd-sigl" />
                <b className="vd-fn">{v.firma.nombre}</b>
                <small className="vd-fc">{v.firma.cargo} · RUT {v.firma.rut}</small>
              </>
            ) : (
              <p className="vd-none">El acta no tiene firma registrada.</p>
            )}
          </section>
        </aside>
      </div>
    </main>
  );
}
