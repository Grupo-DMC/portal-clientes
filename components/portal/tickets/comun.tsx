// Piezas comunes de los tickets (portal del cliente y panel de administración):
// sistema externo, tipos, prioridades, estados, plazo de 48 h, el resumen del
// panel lateral y los campos de tipo y prioridad.
import type { PrioridadTicket, Ticket } from "@/lib/datos/contratos/modulos";
import { deTexto } from "@/lib/datos/reglas/fechas";
import { plural } from "@/lib/datos/reglas/texto";
import { fechaHora, IC_EXT, type SucursalMini } from "../comun";

/** Sistema de tickets (NEXT_PUBLIC_SYS_TICKETS; se fija al construir). */
export const SYS_TICKETS = (process.env.NEXT_PUBLIC_SYS_TICKETS || "https://tickets.grupodmc.cl").replace(/\/+$/, "");

export const TK_TIPOS: [string, string, string][] = [["con", "Conectividad", "#6a4ce2"], ["fal", "Falsa alarma", "#00b894"], ["eti", "No detecta etiquetas", "#f47230"], ["dan", "Daño físico", "#257de0"], ["ene", "Energía", "#ee7fac"], ["sin", "Sincronización TX/RX", "#f2a600"], ["otr", "Otros", "#8a8090"]];
export const tkTipo = (k: string) => TK_TIPOS.find((t) => t[0] === k) ?? TK_TIPOS[TK_TIPOS.length - 1];
export const TK_PRI: [PrioridadTicket, string, string, string][] = [["baja", "Baja", "#8a8090", "No afecta la protección: se puede programar."], ["media", "Media", "#257de0", "Afecta parcialmente la protección de la tienda."], ["alta", "Alta", "#f2a600", "Un acceso queda sin protección."], ["critica", "Crítica", "#c62828", "La tienda no puede operar el sistema EAS."]];
export const mayus = (t: string) => (t ? t[0].toUpperCase() + t.slice(1).replace(/_/g, " ") : t);
/** Prioridad desconocida o vacía: etiqueta neutra con el valor que llegó. */
export const tkPri = (k: string): [PrioridadTicket, string, string, string] => TK_PRI.find((p) => p[0] === k) ?? [k as PrioridadTicket, mayus(k) || "Sin prioridad", "#8a8090", ""];
export const TK_EST: Record<string, [string, string]> = { ingresado: ["amb", "Ingresado"], asignado: ["prog", "Asignado"], visita: ["cur", "En visita"], resuelto: ["ok", "Resuelto"], cerrado: ["off", "Cerrado"] };
/** Estado desconocido o vacío: etiqueta neutra con el valor que llegó. */
export const tkEst = (e: string): [string, string] => TK_EST[e] ?? ["off", mayus(e) || "Sin estado"];
/** Equipo del ticket; sin equipo, lo identifica el técnico (prototipo: ticket recién creado). */
export const equipoTxt = (t: Ticket) => (t.equipo ? [t.equipo.modelo, t.equipo.ubicacion].filter(Boolean).join(" · ") || "Por confirmar" : "Por confirmar · El técnico identifica el equipo");
export const fh = (s: string | null | undefined) => (s ? fechaHora(deTexto(s)) : "—");
export const SLA = 48 * 60; // minutos
export const vigente = (t: Ticket) => t.estado === "ingresado" || t.estado === "asignado" || t.estado === "visita";
export const minutos = (a: Date, b: Date) => (+b - +a) / 60e3;
/** 2d 5h · 3h 20m · 45m (prototipo: tkDur). */
export const dur = (m: number) => {
  m = Math.max(0, Math.round(m));
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mi = m % 60;
  return d ? `${d}d ${h}h` : h ? `${h}h${mi && h < 3 ? " " + mi + "m" : ""}` : `${mi}m`;
};

export function plazo(t: Ticket, ahora: Date) {
  if (!t.creado) return { c: "neu", txt: "Sin fecha de ingreso", big: "Sin fecha de ingreso", pct: 0 };
  const creado = deTexto(t.creado);
  const res = t.resuelto ? deTexto(t.resuelto) : null;
  const usado = minutos(creado, res ?? ahora);
  const resto = SLA - usado;
  if (res) return usado <= SLA ? { c: "ok", txt: "Cumplido", big: `Resuelto en ${dur(usado)}`, pct: usado / SLA } : { c: "red", txt: "Fuera de plazo", big: `Resuelto en ${dur(usado)}`, pct: 1 };
  return resto >= 0 ? { c: resto < 12 * 60 ? "amb" : "neu", txt: `${dur(resto)} restantes`, big: `${dur(resto)} restantes`, pct: usado / SLA } : { c: "red", txt: `Vencido hace ${dur(-resto)}`, big: `Vencido hace ${dur(-resto)}`, pct: 1 };
}

export const Ext = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={IC_EXT} />
  </svg>
);
export const Tipo = ({ t }: { t: Ticket }) => {
  if (!t.tipos.length) return <span className="tk-tp ms-none">Sin tipo</span>;
  const [, l, c] = tkTipo(t.tipos[0]);
  return (
    <span className="tk-tp">
      <i style={{ background: c }} />
      {l}
      {t.tipos.length > 1 ? ` +${t.tipos.length - 1}` : ""}
    </span>
  );
};
export const Pri = ({ k }: { k: string }) => {
  const [, l, c] = tkPri(k);
  return (
    <span className="tk-pri">
      <i style={{ background: c }} />
      {l}
    </span>
  );
};

/**
 * Cuerpo del panel lateral de un ticket (prototipo: tkCuerpo). Con `admin` cambian
 * los textos de «Ahora» y la tienda muestra el nombre del `cliente`.
 */
export function Resumen({ t, s, ahora, admin = false, cliente }: { t: Ticket; s: SucursalMini | undefined; ahora: Date; admin?: boolean; cliente?: string }) {
  const p = plazo(t, ahora);
  const [, pl, pc, ph] = tkPri(t.prioridad);
  const creado = t.creado ? deTexto(t.creado) : null;
  const tec = t.tecnico?.nombre || "";
  const contacto = t.contacto.nombre || "el contacto de la tienda";
  const enTienda = t.movimientos.find((m) => m.texto === "Técnico en tienda" && m.fecha) ?? [...t.movimientos].reverse().find((m) => m.fecha);
  const cierre = t.resuelto ? fechaHora(new Date(+deTexto(t.resuelto) + 72 * 3600e3)) : "";
  const desde = enTienda ? ` desde el ${fechaHora(deTexto(enTienda.fecha))}` : "";
  const delCliente: Record<string, [string, string, string]> = {
    ingresado: ["amb", "Esperando técnico", "DMC asigna un técnico en cuanto lo revisa. Te avisamos por correo."],
    asignado: ["prog", tec ? `Asignado a ${tec}` : "Técnico asignado", `${tec ? "Está" : "DMC está"} coordinando la visita con ${contacto}.`],
    visita: ["cur", "Técnico en tienda", `${tec || "El técnico"} está trabajando en la tienda${desde}.`],
    resuelto: ["ok", "Resuelto, falta tu confirmación", `Confírmalo o reábrelo en el sistema de tickets.${cierre ? ` Si no respondes, se cierra solo el ${cierre}.` : ""}`],
    cerrado: ["off", "Cerrado", "Solución confirmada."],
  };
  const delAdmin: Record<string, [string, string, string]> = {
    ingresado: ["amb", "Sin técnico asignado", "Asígnalo para empezar a contar la coordinación."],
    asignado: ["prog", delCliente.asignado[1], `Coordinando la visita con ${contacto}${t.contacto.telefono ? ` (+56 ${t.contacto.telefono})` : ""}.`],
    visita: ["cur", "Técnico en tienda", `${tec || "El técnico"} está en la tienda${desde}.`],
    resuelto: ["ok", "Resuelto, esperando al cliente", cierre ? `Si el cliente no responde, se cierra solo el ${cierre}.` : "Falta que el cliente confirme la solución."],
    cerrado: delCliente.cerrado,
  };
  const estado = admin ? delAdmin : delCliente;
  const [tono, titulo, texto] = estado[t.estado] ?? [tkEst(t.estado)[0], tkEst(t.estado)[1], "Revisa el detalle en el sistema de tickets."];
  const movs = t.movimientos.slice().reverse().slice(0, 4);
  return (
    <>
      <div className={"cu-state tk-now " + tono}>
        <i />
        <div>
          <small>Ahora</small>
          <b>{titulo}</b>
          <span>{texto}</span>
        </div>
      </div>
      <section className="cu-card">
        <div className="cu-ch">
          <div><h4>Plazo de atención</h4></div>
          <span className={"tk-sla " + p.c}>{t.resuelto ? p.txt : p.c === "red" ? "Vencido" : "En plazo"}</span>
        </div>
        <p className={"tk-big " + p.c}>{p.big}</p>
        <div className={"tk-bar " + p.c} role="progressbar" aria-label="Plazo usado" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(p.pct * 100))}>
          <i style={{ width: Math.min(100, Math.round(p.pct * 100)) + "%" }} />
        </div>
        <div className="tk-bl">
          <span>Ingresó {creado ? fechaHora(creado) : "—"}</span>
          <span>{t.resuelto ? "Resuelto " + fechaHora(deTexto(t.resuelto)) : creado ? "Vence " + fechaHora(new Date(+creado + SLA * 60e3)) : ""}</span>
        </div>
        <p className="pf-hint" style={{ marginTop: 6 }}>El compromiso de DMC es resolver cada reporte en 48 horas desde que se ingresa.</p>
      </section>
      {t.solucion && (
        <section className="cu-card tk-sol">
          <div className="cu-ch"><div><h4>Solución de DMC</h4></div></div>
          <p className="cu-desc">{t.solucion}</p>
          <p className="pf-hint">{[tec, t.resuelto ? fechaHora(deTexto(t.resuelto)) : ""].filter(Boolean).join(" · ")}</p>
        </section>
      )}
      <section className="cu-card">
        <div className="cu-ch"><div><h4>Datos del ticket</h4></div></div>
        <dl className="cu-dl">
          <div><dt>Tienda</dt><dd>{s?.nombre ?? "—"}<small className="tk-dd">{[admin && cliente ? cliente : "", s ? [s.comuna, s.region].filter(Boolean).join(", ") : ""].filter(Boolean).join(" · ")}</small></dd></div>
          <div><dt>Equipo</dt><dd>{equipoTxt(t)}<small className="tk-dd">Serie {t.equipo?.serie || "—"}</small></dd></div>
          <div>
            <dt>Tipo de falla</dt>
            <dd>
              {t.tipos.length ? t.tipos.map((k, i) => { const [, l, c] = tkTipo(k); return (<span key={k + i} className="tk-tp"><i style={{ background: c }} />{l} </span>); }) : <span className="ms-none">Sin dato</span>}
            </dd>
          </div>
          <div><dt>Prioridad</dt><dd><span className="tk-pri"><i style={{ background: pc }} />{pl}</span>{ph && <small className="tk-dd">{ph}</small>}</dd></div>
          <div><dt>Técnico DMC</dt><dd>{tec || <span className="ms-none">Sin asignar todavía</span>}</dd></div>
          <div><dt>Contacto en tienda</dt><dd>{t.contacto.nombre || <span className="ms-none">Sin dato</span>}{t.contacto.telefono && <small className="tk-dd">+56 {t.contacto.telefono}</small>}</dd></div>
          <div><dt>Ingresado</dt><dd>{creado ? fechaHora(creado) : "—"}{t.porNombre && <small className="tk-dd">por {t.porNombre}</small>}</dd></div>
        </dl>
      </section>
      <section className="cu-card">
        <div className="cu-ch"><div><h4>Lo que se reportó</h4></div></div>
        <blockquote className="tk-q">{t.descripcion || "Sin descripción."}</blockquote>
        {t.adjuntos > 0 && <p className="pf-hint">{t.adjuntos} {plural(t.adjuntos, "archivo adjunto", "archivos adjuntos")}</p>}
      </section>
      <section className="cu-card">
        <div className="cu-ch"><div><h4>Últimos movimientos</h4></div><span className="pf-hint">El más reciente arriba</span></div>
        <ol className="tk-tl">
          {!movs.length && <li><b>Sin movimientos todavía</b></li>}
          {movs.map((m, i) => (
            <li key={i} className={m.mensajeDmc ? "dmc" : undefined}>
              <b>{m.texto}</b>
              <small>{fh(m.fecha)}</small>
              {m.mensajeDmc && <p>{m.mensajeDmc}</p>}
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}

/** Prioridad como control segmentado (reporte rápido, «+ Nuevo ticket» y panel del admin). */
export function SelectorPrioridad({ valor, onCambio, etiquetadoPor, deshabilitado }: { valor: PrioridadTicket; onCambio: (k: PrioridadTicket) => void; etiquetadoPor: string; deshabilitado?: boolean }) {
  return (
    <div className="pc-seg tk-seg" role="group" aria-labelledby={etiquetadoPor}>
      {TK_PRI.map(([k, l, c]) => (
        <button key={k} type="button" aria-pressed={valor === k} disabled={deshabilitado} onClick={() => onCambio(k)}>
          <i style={{ background: c }} />
          {l}
        </button>
      ))}
    </div>
  );
}

/**
 * Los campos «Tipo de falla» (varios; el primero queda como principal) y «Prioridad»
 * del reporte de fallas. Usa los ids tkTiposL, tktiposMsg y tkPriL: uno por pantalla.
 */
export function CamposTiposPrioridad({ tipos, onTipos, errorTipos, prioridad, onPrioridad }: { tipos: string[]; onTipos: (tipos: string[]) => void; errorTipos?: string; prioridad: PrioridadTicket; onPrioridad: (k: PrioridadTicket) => void }) {
  return (
    <>
      <div className="fr">
        <label id="tkTiposL">Tipo de falla <span className="pf-opt">puedes marcar varios, el primero queda como principal</span></label>
        <div className="tk-tipos" role="group" aria-labelledby="tkTiposL">
          {TK_TIPOS.map(([k, l, c]) => (
            <button key={k} type="button" aria-pressed={tipos.includes(k)} onClick={() => onTipos(tipos.includes(k) ? tipos.filter((y) => y !== k) : [...tipos, k])}>
              <i style={{ background: c }} />
              {l}
              <span>{tipos[0] === k ? "Principal" : ""}</span>
            </button>
          ))}
        </div>
        <p className="msg" id="tktiposMsg" role={errorTipos ? "alert" : undefined}>{errorTipos ?? ""}</p>
      </div>
      <div className="fr">
        <label id="tkPriL">Prioridad</label>
        <SelectorPrioridad valor={prioridad} onCambio={onPrioridad} etiquetadoPor="tkPriL" />
        <p className="ed-hint" aria-live="polite">{tkPri(prioridad)[3]}</p>
      </div>
    </>
  );
}
