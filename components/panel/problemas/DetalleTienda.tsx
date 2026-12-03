"use client";
import { useState, useTransition } from "react";
import { agendarVisitaDeProblema, guardarProblema } from "@/app/actions/panel/problemas";
import { IcCalendario } from "@/components/ui/Iconos";
import { useToast } from "@/components/ui/Toast";
import type { Problema } from "@/lib/datos/contratos/modulos";
import { iniciales, plural } from "@/lib/datos/reglas/texto";
import { fechaCorta, useAccion, useAdmin } from "../comun";
import { abierto, color, dias, ESTADOS, fechaHoraTxt, fechaTxt } from "./comun";

// Detalle de una tienda (prototipo: pbDetalle): resumen de la sucursal y una
// tarjeta por problema, con agendar visita, bitácora y edición de estado y tipo.

const ILOG = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
    <path d="M14 2v6h6M8 13h8M8 17h5" />
  </svg>
);
const IEDIT = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 20h9" />
    <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
  </svg>
);

interface Props {
  sucursalId: string;
  /** Los de la tienda que pasan los filtros, del más antiguo al más nuevo. */
  visibles: Problema[];
  /** Todos los de la tienda. */
  todos: Problema[];
  tipos: string[];
  onVolver: () => void;
}

export function DetalleTienda({ sucursalId, visibles, todos, tipos, onVolver }: Props) {
  const a = useAdmin();
  const hoy = a.datos.hoy;
  const s = a.suc(sucursalId);
  const c = a.cli(s?.clienteId ?? todos[0]?.clienteId ?? "");
  const ab = todos.filter(abierto);
  const viejo = ab.length ? Math.max(...ab.map((p) => dias(p, hoy))) : 0;

  return (
    <>
      <div className="card pb-sh">
        <button type="button" className="pb-back" onClick={onVolver}>‹ Todas las tiendas</button>
        <div className="pb-sh-top">
          <div>
            <small>{[c ? c.nombre + (c.marcas.length > 1 && s?.marca ? " · " + s.marca : "") : "", s?.comuna].filter(Boolean).join(", ")}</small>
            <h3>{s?.nombre ?? "Sucursal"}</h3>
          </div>
          {s && <button type="button" className="btn-out sm" onClick={() => a.verSucursal(s.id)}>Ver la sucursal</button>}
        </div>
        <div className="pb-sh-st">
          <div><span>Sin cerrar</span><b style={{ color: "var(--red)" }}>{ab.length}</b></div>
          <div><span>En total</span><b>{todos.length}</b></div>
          <div><span>El más antiguo</span><b>{viejo}<small>{plural(viejo, "día", "días")}</small></b></div>
          <div><span>Con visita agendada</span><b>{ab.filter((p) => p.estado === "agendado").length}<small>de {ab.length}</small></b></div>
          <div><span>Última visita</span><b style={{ fontSize: 15 }}>{s?.ultimaVisita ? fechaCorta(s.ultimaVisita) : "—"}</b></div>
        </div>
      </div>
      {visibles.map((p) => <Tarjeta key={p.id} p={p} hoy={hoy} tipos={tipos} />)}
    </>
  );
}

function Tarjeta({ p, hoy, tipos }: { p: Problema; hoy: string; tipos: string[] }) {
  const toast = useToast();
  const correr = useAccion();
  const [bitacora, setBitacora] = useState(false);
  const [editando, setEditando] = useState(false);
  const [pendiente, iniciar] = useTransition();
  const d = dias(p, hoy);
  const resuelto = !abierto(p);

  const agendar = () =>
    iniciar(async () => {
      const r = await correr(agendarVisitaDeProblema(p.id));
      if (r.ok) toast(`Visita ${r.datos.folio} agendada para el ${fechaTxt(r.datos.fecha)}`);
    });

  return (
    <article className="card pb-card" id={`pbc-${p.id}`}>
      <div className="pb-age" style={{ background: color(p, hoy) }}>
        {d}
        <small>{resuelto ? `${plural(d, "día", "días")} en resolver` : plural(d, "día", "días")}</small>
      </div>
      <div className="pb-cb">
        <div className="pb-ch">
          <h4>{p.tipo}<span className={`pb-est ${p.estado}`}>{ESTADOS[p.estado]}</span></h4>
          <span className="pb-fol">{p.folio}</span>
        </div>
        <p className={"pb-nota" + (p.nota ? "" : " none")}>{p.nota || "Sin detalle del técnico."}</p>
        <div className="pb-meta">
          {p.componente ? <span className="pb-comp">{p.componente}{p.cantidad > 0 && <em>{p.cantidad}</em>}</span> : <span />}
          <span className="pb-who"><i>{iniciales(p.tecnico.nombre)}</i>{p.tecnico.nombre}, {fechaHoraTxt(p.fecha)}</span>
        </div>
        <div className="pb-act">
          {resuelto ? (
            <span className="pb-est resuelto">{p.resueltoEn ? `Resuelto el ${fechaTxt(p.resueltoEn)}` : "Resuelto"}</span>
          ) : p.estado === "agendado" ? (
            <span className="pb-est agendado">Visita agendada</span>
          ) : (
            <button type="button" className="btn-pri sm" disabled={pendiente} onClick={agendar}>
              <IcCalendario />
              {pendiente ? "Agendando…" : "Agendar visita"}
            </button>
          )}
          <span className="sp" />
          <button type="button" className="lk" aria-expanded={bitacora} onClick={() => setBitacora(!bitacora)}>
            {ILOG}Bitácora <span>{p.bitacora.length}</span>
          </button>
          {!resuelto && (
            <button type="button" className="lk" aria-expanded={editando} onClick={() => setEditando(!editando)}>
              {IEDIT}Estado o tipo
            </button>
          )}
        </div>
        {bitacora && (
          <ol className="pb-bit">
            {p.bitacora.slice().reverse().map((b, i) => (
              <li key={i}>{b.texto}<small>{b.quien} · {fechaHoraTxt(b.fecha)}</small></li>
            ))}
          </ol>
        )}
        {editando && !resuelto && <Editor p={p} tipos={tipos} onCerrar={() => setEditando(false)} />}
      </div>
    </article>
  );
}

function Editor({ p, tipos, onCerrar }: { p: Problema; tipos: string[]; onCerrar: () => void }) {
  const toast = useToast();
  const correr = useAccion();
  const [estado, setEstado] = useState<string>(p.estado);
  const [tipo, setTipo] = useState(p.tipo);
  const [pendiente, iniciar] = useTransition();
  // El tipo actual se muestra aunque ya no esté vigente en el catálogo.
  const opciones = tipos.includes(p.tipo) ? tipos : [p.tipo, ...tipos];
  const guardar = () =>
    iniciar(async () => {
      const r = await correr(guardarProblema(p.id, { estado, tipo }));
      if (!r.ok) return;
      toast(r.datos.cambios ? "Cambios guardados" : "Sin cambios");
      onCerrar();
    });
  return (
    <div className="pb-edit">
      <label>
        Estado
        <select value={estado} onChange={(e) => setEstado(e.target.value)}>
          {Object.entries(ESTADOS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </label>
      <label>
        Tipo
        <select value={tipo} onChange={(e) => setTipo(e.target.value)}>
          {opciones.map((t) => <option key={t}>{t}</option>)}
        </select>
      </label>
      <div className="bt">
        <button type="button" className="btn-out sm" onClick={onCerrar}>Cancelar</button>
        <button type="button" className="btn-pri sm" disabled={pendiente} onClick={guardar}>{pendiente ? "Guardando…" : "Guardar"}</button>
      </div>
    </div>
  );
}
