"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { verRutFirma } from "@/app/actions/panel/visitas";
import { IcDescargar } from "@/components/ui/Iconos";
import { FirmaVisita, SIN_IMAGEN_FIRMA } from "@/components/ui/MediosVisita";
import { PanelLateral } from "@/components/ui/PanelLateral";
import { useToast } from "@/components/ui/Toast";
import type { Visita } from "@/lib/datos/contratos/modulos";
import { deTexto, dmy, hhmm } from "@/lib/datos/reglas/fechas";
import { plural } from "@/lib/datos/reglas/texto";
import { useAccion, useAdmin } from "../comun";
import { llegada, Pill } from "./comun";
import { bajarArchivo } from "./descargar";
import { EvidenciaPanel } from "./EvidenciaPanel";

// Panel de una visita en la administración (prototipo: avSheet y avOpen). Solo
// lectura: las visitas se agendan y cambian en el sistema de técnicos o en
// Trabajos planificados.

const DIAS3 = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const MES3 = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

const ICHK = (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M20 6 9 17l-5-5" />
  </svg>
);
interface Props {
  v: Visita;
  /** Folios sobre los que se navega con anterior y siguiente. */
  lista: string[];
  onIr: (folio: string) => void;
  onCerrar: () => void;
}

export function PanelVisita({ v, lista, onIr, onCerrar }: Props) {
  const a = useAdmin();
  const toast = useToast();
  const correr = useAccion();
  const s = a.suc(v.sucursalId);
  const c = a.cli(v.clienteId);
  const i = lista.indexOf(v.folio);
  const anterior = i > 0 ? lista[i - 1] : null;
  const siguiente = i >= 0 && i < lista.length - 1 ? lista[i + 1] : null;
  const hecha = v.estado === "completada";
  const f = deTexto(v.fecha);
  const base = `/api/panel/visitas/${encodeURIComponent(v.folio)}`;

  // El RUT completo se pide al servidor (queda en la auditoría) y solo se ve en esta visita.
  const [rut, setRut] = useState<{ folio: string; valor: string } | null>(null);
  const completo = rut && rut.folio === v.folio ? rut.valor : null;
  const [pidiendo, pedir] = useTransition();
  const alternarRut = () => {
    if (completo) return setRut(null);
    pedir(async () => {
      const r = await correr(verRutFirma(v.folio));
      if (r.ok) setRut({ folio: v.folio, valor: r.datos.rut });
    });
  };

  const [bajando, setBajando] = useState(false);
  const bajar = async (url: string, nombre: string, aviso: string) => {
    if (bajando) return;
    setBajando(true);
    toast(aviso);
    await bajarArchivo(url, nombre, toast);
    setBajando(false);
  };
  const bajarTodo = () => bajar(`${base}/media?tipo=todo`, `Visita ${v.folio}.zip`, `Preparando ${hecha ? "el acta y " : ""}los archivos de ${v.folio} en un ZIP`);
  const bajarMedia = (tipo: "fotos" | "videos") => bajar(`${base}/media?tipo=${tipo}`, `${tipo} ${v.folio}.zip`, `Preparando ${tipo === "fotos" ? "las fotos" : "los videos"} en un ZIP`);

  // Al pasar a otra visita el cuerpo vuelve arriba.
  const inicio = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (inicio.current?.parentElement) inicio.current.parentElement.scrollTop = 0;
  }, [v.folio]);

  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      const t = e.target as HTMLElement | null;
      if (t?.matches?.("input,select,textarea,video") || document.querySelector(".ed-mo")) return;
      const folio = e.key === "ArrowLeft" ? anterior : siguiente;
      if (folio) onIr(folio);
    };
    document.addEventListener("keydown", fn);
    return () => document.removeEventListener("keydown", fn);
  }, [anterior, siguiente, onIr]);

  const enSitio = hecha ? (v.inicio && v.termino >= v.inicio ? `${v.termino - v.inicio} min` : "—") : v.estado === "en curso" ? "Ahora" : "—";
  const nota =
    v.estado === "cancelada" ? (
      <>
        <b>Cancelada.</b> {v.notas || "Sin motivo registrado."}
      </>
    ) : v.estado === "en curso" ? (
      <>
        <b>En curso.</b> {v.tecnico.nombre.split(" ")[0]} está en la sucursal{v.inicio ? ` desde las ${hhmm(v.inicio)}` : ""}. El acta queda lista cuando el local firme.
      </>
    ) : (
      <>
        <b>Programada.</b> {v.inicio ? `Llegada estimada a las ${hhmm(v.inicio)}.` : "Sin hora fija: durante el día."} Se agenda y se cambia desde el sistema de técnicos.
      </>
    );

  let n = 0;
  return (
    <PanelLateral
      abierto
      onCerrar={onCerrar}
      titulo={
        <>
          {v.folio} <Pill estado={v.estado} />
        </>
      }
      subtitulo={[c?.nombre, s?.nombre, s?.comuna].filter(Boolean).join(" · ")}
      etiquetaCerrar="Cerrar visita"
      anterior={{ onClick: () => anterior && onIr(anterior), deshabilitado: !anterior, etiqueta: "Visita más reciente" }}
      siguiente={{ onClick: () => siguiente && onIr(siguiente), deshabilitado: !siguiente, etiqueta: "Visita más antigua" }}
      pie={
        <>
          <button
            type="button"
            className="btn-out"
            disabled={!s}
            onClick={() => {
              onCerrar();
              a.verSucursal(v.sucursalId);
            }}
          >
            Ver sucursal
          </button>
          <button
            type="button"
            className="btn-out"
            disabled={(!hecha && v.fotos + v.videos === 0) || bajando}
            title={hecha ? "Acta en PDF, fotos y videos en un .zip" : "Fotos y videos en un .zip"}
            onClick={bajarTodo}
          >
            <IcDescargar />
            Descargar todo (.zip)
          </button>
          <button type="button" className="btn-pri" id="avPdf" disabled={!hecha || bajando} title={hecha ? undefined : "El acta existe cuando la visita está completada"} onClick={() => bajar(`${base}/acta`, `Acta ${v.folio}.pdf`, `Generando el acta ${v.folio}`)}>
            <IcDescargar />
            Descargar acta
          </button>
        </>
      }
    >
      <div className="vs-facts" ref={inicio}>
        <div><span>Fecha</span><b>{`${DIAS3[f.getDay()]} ${f.getDate()} ${MES3[f.getMonth()]} ${f.getFullYear()}`}</b></div>
        <div><span>{hecha ? "Horario" : "Llegada"}</span><b>{hecha ? (v.inicio ? `${hhmm(v.inicio)} – ${hhmm(v.termino)}` : "Sin hora") : v.estado === "cancelada" ? "—" : llegada(v)}</b></div>
        <div><span>En sitio</span><b>{enSitio}</b></div>
        <div>
          <span>{v.ayudante ? "Técnicos" : "Técnico"}</span>
          <b>
            {v.tecnico.nombre}
            {v.ayudante && <><br />{v.ayudante.nombre}</>}
          </b>
        </div>
      </div>

      <section className="vs-sec">
        <h3><i>{++n}</i>Sucursal</h3>
        <dl className="ms-dl">
          <div><dt>Cliente</dt><dd>{c?.nombre ?? "—"}</dd></div>
          <div><dt>Sucursal</dt><dd>{s?.nombre ?? "—"}</dd></div>
          <div><dt>Ubicación</dt><dd>{s ? (s.mall ?? "A la calle") : "—"}</dd></div>
          <div><dt>Comuna</dt><dd>{[s?.comuna, s?.region !== "—" ? s?.region : ""].filter(Boolean).join(", ") || "—"}</dd></div>
        </dl>
      </section>

      <section className="vs-sec">
        <h3><i>{++n}</i>{hecha ? "Motivo y trabajo realizado" : "Motivo"}</h3>
        <p className="vs-mot">{v.motivo}</p>
        {!hecha ? (
          <p className="ed-note">{nota}</p>
        ) : v.trabajos.length ? (
          <ul className="vs-checks">
            {v.trabajos.map((t, k) => (
              <li key={k}>{ICHK}<span>{t}</span></li>
            ))}
          </ul>
        ) : (
          <span className="vs-none">Sin detalle de trabajos.</span>
        )}
      </section>

      {hecha && (
        <>
          <section className="vs-sec">
            <h3><i>{++n}</i>Problemas encontrados{v.problemas.length > 0 && <em>{v.problemas.length}</em>}</h3>
            {v.problemas.length ? (
              v.problemas.map((p, k) => (
                <div key={k} className="vs-pb">
                  <span>
                    {p.tipo}
                    {p.nota && <small style={{ display: "block", color: "var(--muted)", fontSize: 12 }}>{p.nota}</small>}
                  </span>
                  <span className={"pb-st " + (/resuelto/i.test(p.estado) ? "ok" : "open")}>{p.estado}</span>
                </div>
              ))
            ) : (
              <span className="vs-none">No se registraron problemas en esta visita.</span>
            )}
          </section>

          <section className="vs-sec">
            <h3><i>{++n}</i>Fotos y video<em>{v.fotos} {plural(v.fotos, "foto", "fotos")} · {v.videos} {plural(v.videos, "video", "videos")}</em></h3>
            {v.fotos + v.videos > 0 ? (
              <>
                <EvidenciaPanel key={v.folio} base={base} folio={v.folio} />
                <div className="md-acc">
                  {v.fotos > 0 && (
                    <button type="button" className="btn-out sm" disabled={bajando} onClick={() => bajarMedia("fotos")}>
                      Descargar todas las fotos
                    </button>
                  )}
                  {v.videos > 0 && (
                    <button type="button" className="btn-out sm" disabled={bajando} onClick={() => bajarMedia("videos")}>
                      Descargar todos los videos
                    </button>
                  )}
                </div>
              </>
            ) : (
              <span className="vs-none">Sin fotos ni videos.</span>
            )}
          </section>

          <section className="vs-sec">
            <h3>
              <i>{++n}</i>Recepción conforme
              {v.firma && v.firma.rut.includes("*") && (
                <em>
                  <button type="button" className="pf-link" aria-pressed={!!completo} disabled={pidiendo} onClick={alternarRut}>
                    {completo ? "Ocultar RUT completo" : "Mostrar RUT completo"}
                  </button>
                </em>
              )}
            </h3>
            {v.firma ? (
              <div className="vs-rec">
                <div>
                  <b>{v.firma.nombre}</b>
                  <span>{[v.firma.cargo, v.firma.rut ? `RUT ${completo ?? v.firma.rut}` : ""].filter(Boolean).join(" · ")}</span>
                </div>
                {v.firma.imagen && <span className="vs-sig">{ICHK}Firma registrada</span>}
                {v.firma.imagen ? <FirmaVisita key={v.folio} base={base} nombre={v.firma.nombre} /> : <p className="md-sinfirma">{SIN_IMAGEN_FIRMA}</p>}
                <small>Firmó en la sucursal el {dmy(f)}{v.termino ? ` a las ${hhmm(v.termino)}` : ""}.</small>
              </div>
            ) : (
              <span className="vs-none">El acta no tiene firma registrada.</span>
            )}
          </section>
        </>
      )}

      {v.notas && v.estado !== "cancelada" && (
        <section className="vs-sec">
          <h3><i>{++n}</i>Notas del técnico</h3>
          <p className="ed-note" style={{ whiteSpace: "pre-line" }}>{v.notas}</p>
          {v.notas.includes("[oculta]") && <p className="ed-hint" style={{ marginTop: 6 }}>Se ocultó una credencial escrita en la nota. Las credenciales se guardan en Credenciales de locales.</p>}
        </section>
      )}
    </PanelLateral>
  );
}
