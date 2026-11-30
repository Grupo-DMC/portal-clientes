"use client";
import { useMemo, useState } from "react";
import { BotonConfirmar } from "@/components/ui/BotonConfirmar";
import { CampoClave, CampoRut, CampoTelefono, ClaveUnaVez, Estado, Fila, MarcaPrueba, ReglasClave } from "@/components/ui/Campos";
import { Buscador, Chips, EstadoVacio, MenuFiltros, Orden, Pestanas, Segmentado } from "@/components/ui/Barra";
import { CalendarioMes, ProveedorHoy, SelectorFechas, textoRango, useHoy, type Atajo } from "@/components/ui/Fechas";
import { Kpis } from "@/components/ui/Kpis";
import { Lista } from "@/components/ui/Lista";
import { MenuAcciones } from "@/components/ui/Menus";
import { DialogoConfirmacion, Modal } from "@/components/ui/Modal";
import { PanelLateral } from "@/components/ui/PanelLateral";
import { Paginacion, paginar } from "@/components/ui/Paginacion";
import { ProveedorToast, useToast } from "@/components/ui/Toast";
import { IcCalendario } from "@/components/ui/Iconos";
import { rutValido } from "@/lib/datos/reglas/rut";
import { telValido } from "@/lib/datos/reglas/texto";

// Página de prueba de los componentes compartidos (solo `next dev`: la
// extensión .dev.tsx no existe en el build de producción, ver next.config.ts).
// Datos de muestra fijos; no usa la capa de datos.

export default function PaginaComponentes() {
  return (
    <ProveedorToast>
      <ProveedorHoy hoy="2026-11-25">
        <div style={{ background: "var(--canvas)", minHeight: "100vh" }}>
          <Demo />
        </div>
      </ProveedorHoy>
    </ProveedorToast>
  );
}

const SUCS = Array.from({ length: 27 }, (_, i) => ({
  id: "s" + (i + 1),
  nombre: ["Mall Plaza Egaña", "Parque Arauco", "Mall Paseo Valdivia", "Mallplaza Calama", "Portal Temuco", "Mall Plaza Oeste"][i % 6] + (i > 5 ? ` ${Math.floor(i / 6) + 1}` : ""),
  comuna: ["La Reina", "Las Condes", "Valdivia", "Calama", "Temuco", "Cerrillos"][i % 6],
  estado: i % 7 === 2 ? "observaciones" : "operativa",
  tickets: i % 5 === 0 ? 1 : 0,
}));

function Demo() {
  const toast = useToast();
  const hoy = useHoy();
  const [kpi, setKpi] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [region, setRegion] = useState("");
  const [orden, setOrden] = useState("nombre:1");
  const [vista, setVista] = useState("tabla");
  const [tab, setTab] = useState("cuentas");
  const [pagina, setPagina] = useState(1);
  const [porPagina, setPorPagina] = useState(10);
  const [panel, setPanel] = useState<number | null>(null);
  const [modal, setModal] = useState(false);
  const [conf, setConf] = useState(false);
  const [dia, setDia] = useState<Date | null>(null);
  const [rango, setRango] = useState<[Date | null, Date | null]>([null, null]);
  const [mes, setMes] = useState({ y: 2026, m: 10 });
  const [sel, setSel] = useState<number | null>(null);
  const [tel, setTel] = useState("");
  const [rut, setRut] = useState("");
  const [pw1, setPw1] = useState("");
  const [pw2, setPw2] = useState("");
  const [errores, setErrores] = useState<{ tel?: string; rut?: string }>({});

  const filas = useMemo(() => {
    let L = SUCS.filter((s) => (!kpi || (kpi === "obs" ? s.estado === "observaciones" : kpi === "tk" ? s.tickets > 0 : true)) && (!q || s.nombre.toLowerCase().includes(q.toLowerCase())));
    if (region) L = L.filter((s) => s.comuna === region);
    const [k, d] = orden.split(":");
    return L.sort((a, b) => (k === "nombre" ? a.nombre.localeCompare(b.nombre, "es") : 0) * Number(d));
  }, [kpi, q, region, orden]);
  const pag = paginar(filas, pagina, porPagina);
  const chips = [kpi && { clave: "k", texto: kpi === "obs" ? "Con observaciones" : "Con tickets abiertos" }, region && { clave: "reg", texto: "Comuna: " + region }].filter(Boolean) as { clave: string; texto: string }[];
  const limpiar = () => {
    setKpi(null);
    setRegion("");
    setQ("");
  };
  const atajos: Atajo[] = [
    { etiqueta: "Últimos 7 días", rango: () => [new Date(+hoy - 6 * 864e5), hoy] },
    { etiqueta: "Últimos 30 días", rango: () => [new Date(+hoy - 29 * 864e5), hoy] },
    { etiqueta: "Este mes", rango: () => [new Date(hoy.getFullYear(), hoy.getMonth(), 1), hoy] },
  ];
  const eventos = [
    { id: "e1", inicio: new Date(2026, 10, 25, 16, 0), color: "#257de0", hora: "16:00", texto: "Parque Arauco" },
    { id: "e2", inicio: new Date(2026, 10, 27, 9, 0), color: "#6a4ce2", hora: "09:00", texto: "Mall Plaza Egaña" },
    { id: "e3", inicio: new Date(2026, 10, 27, 11, 30), color: "#f47230", hora: "11:30", texto: "Portal Temuco" },
    { id: "e4", inicio: new Date(2026, 11, 2, 10, 0), color: "#6a4ce2", hora: "10:00", texto: "Mallplaza Calama" },
  ];

  return (
    <main className="pc-main">
      <div className="ms-head">
        <div>
          <h2 className="ms-title" style={{ display: "block" }}>
            Componentes compartidos
          </h2>
          <p className="pc-sub ms-lead">Solo en desarrollo. Cada pieza con el CSS del prototipo, para probarla en 1440, 1024 y 390 px.</p>
        </div>
        <button className="btn-pri ms-btn" type="button" onClick={() => toast("Esto es un toast")}>
          Mostrar toast
        </button>
      </div>

      <Kpis
        etiqueta="Resumen de sucursales"
        activo={kpi}
        onElegir={setKpi}
        kpis={[
          { clave: "op", etiqueta: "Operativas", color: "var(--green)", valor: SUCS.filter((s) => s.estado === "operativa").length, sub: "de 27 sucursales" },
          { clave: "obs", etiqueta: "Con observaciones", color: "var(--amber-bar)", valor: SUCS.filter((s) => s.estado === "observaciones").length, sub: "Revisa el detalle de cada una" },
          { clave: "tk", etiqueta: "Con tickets abiertos", color: "var(--red)", valor: SUCS.filter((s) => s.tickets).length, sub: "6 tickets abiertos en total", alerta: true },
          { clave: "info", etiqueta: "Informativo", color: "var(--grey)", valor: 42, sub: "No filtra", filtra: false },
        ]}
      />

      <section className="card">
        <Pestanas
          clase="cu-tabs"
          etiqueta="Ejemplo de pestañas"
          activa={tab}
          onElegir={setTab}
          pestanas={[
            { clave: "cuentas", texto: "Cuentas", cantidad: 38 },
            { clave: "solic", texto: "Contraseñas pedidas", cantidad: 2, alerta: true },
            { clave: "roles", texto: "Roles y permisos", cantidad: 5 },
          ]}
        />
        <div className="ms-bar">
          <Buscador valor={q} onCambio={(v) => { setQ(v); setPagina(1); }} placeholder="Buscar sucursal, código, mall o comuna" />
          <span className="ms-count">{filas.length} sucursales</span>
          <MenuFiltros cantidad={region ? 1 : 0} onLimpiar={() => setRegion("")}>
            <label className="ms-fl" htmlFor="dvCom">
              Comuna
            </label>
            <select id="dvCom" value={region} onChange={(e) => setRegion(e.target.value)}>
              <option value="">Todas las comunas</option>
              {[...new Set(SUCS.map((s) => s.comuna))].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </MenuFiltros>
          <Orden valor={orden} onCambio={setOrden} opciones={[["nombre:1", "Nombre (A–Z)"], ["nombre:-1", "Nombre (Z–A)"]]} />
          <Segmentado clase="ms-view" etiqueta="Vista" valor={vista} onCambio={setVista} opciones={[["tarjetas", "Tarjetas"], ["tabla", "Tabla"]]} />
        </div>
        <Chips chips={chips} onQuitar={(c) => (c === "k" ? setKpi(null) : setRegion(""))} onLimpiar={limpiar} />
        {pag.visibles.length ? (
          <Lista
            filas={pag.visibles}
            clave={(s) => s.id}
            vista={vista as "tabla" | "tarjetas"}
            etiquetaFila={(s) => "Ver detalle de " + s.nombre}
            onAbrir={(s) => setPanel(SUCS.indexOf(s))}
            columnas={[
              { encabezado: "Sucursal", celda: (s) => <b>{s.nombre}</b> },
              { encabezado: "Comuna", celda: (s) => s.comuna },
              { encabezado: "Estado", celda: (s) => <Estado tono={s.estado === "operativa" ? "ok" : "obs"}>{s.estado === "operativa" ? "Operativa" : "Con observaciones"}</Estado> },
              { encabezado: "Tickets", clase: "num", celda: (s) => s.tickets },
            ]}
            tarjeta={(s) => (
              <div className="ms-cd-h">
                <div>
                  <b>{s.nombre}</b>
                  <small>{s.comuna}</small>
                </div>
                <Estado tono={s.estado === "operativa" ? "ok" : "obs"}>{s.estado === "operativa" ? "Operativa" : "Con observaciones"}</Estado>
              </div>
            )}
          />
        ) : (
          <EstadoVacio titulo="No hay sucursales con esos criterios" onLimpiar={limpiar} />
        )}
        <Paginacion total={filas.length} pagina={pag.pagina} porPagina={porPagina} onPagina={setPagina} onPorPagina={setPorPagina} />
      </section>

      <div className="dev-g2">
        <section className="card dev-card dev-sec">
          <h2>Fechas</h2>
          <Fila etiqueta="Un día" htmlFor="dvDia">
            <SelectorFechas id="dvDia" modo="dia" a={dia} b={dia} min={new Date(2026, 0, 1)} onAplicar={(a) => setDia(a)} />
          </Fila>
          <div className="dev-fila">
            <SelectorFechas
              modo="rango"
              a={rango[0]}
              b={rango[1]}
              max={hoy}
              atajos={atajos}
              puntos={new Set([+new Date(2026, 10, 19), +new Date(2026, 10, 24)])}
              onAplicar={(a, b) => setRango([a, b])}
              disparador={({ abierto, abrir, ref }) => (
                <button ref={ref} type="button" className={"btn-out ms-btn vs-fbtn" + (rango[0] ? " on" : "")} aria-haspopup="true" aria-expanded={abierto} onClick={abrir}>
                  <IcCalendario />
                  <span>{rango[0] ? textoRango(rango[0], rango[1]) : "Fecha"}</span>
                </button>
              )}
            />
          </div>
        </section>
        <section className="card dev-card dev-sec">
          <h2>Acciones</h2>
          <div className="dev-fila">
            <button className="btn-out" type="button" onClick={() => setPanel(0)}>
              Panel lateral
            </button>
            <button className="btn-out" type="button" onClick={() => setModal(true)}>
              Modal
            </button>
            <button className="btn-out" type="button" onClick={() => setConf(true)}>
              Confirmación
            </button>
            <BotonConfirmar className="btn-out cu-danger" textoConfirmar="¿Eliminar? Toca de nuevo" onConfirmar={() => toast("Eliminado (demo)")}>
              Eliminar
            </BotonConfirmar>
            <MenuAcciones
              etiqueta="Más acciones"
              acciones={[
                { clave: "ver", texto: "Ver detalle", onClick: () => toast("Ver detalle") },
                { clave: "edit", texto: "Editar", onClick: () => toast("Editar") },
                { clave: "off", texto: "Desactivar", peligro: true, separadorAntes: true, onClick: () => toast("Desactivar") },
              ]}
            />
          </div>
          <div className="dev-fila">
            <Estado tono="ok">Activa</Estado>
            <Estado tono="obs">Con observaciones</Estado>
            <Estado tono="off">Inactiva</Estado>
            <Estado tono="amb">Por responder</Estado>
            <Estado tono="cur">En visita</Estado>
            <b>Cliente de Pruebas</b>
            <MarcaPrueba />
          </div>
          <ClaveUnaVez clave="Tq7#mPz2xK9a" quien="Camila Ortiz" />
        </section>
      </div>

      <section className="card dev-card">
        <CalendarioMes
          anio={mes.y}
          mes={mes.m}
          eventos={eventos}
          seleccionado={sel}
          onMes={(y, m) => setMes({ y, m })}
          onDia={setSel}
          leyenda={[
            { color: "#6a4ce2", texto: "Calibración del plan" },
            { color: "#f47230", texto: "Trabajo cotizado" },
            { color: "#257de0", texto: "Visita por ticket" },
          ]}
          detalle={<p className="tp-tip">Toca un día para ver su detalle. Los días pasados muestran las visitas ya realizadas.</p>}
        />
      </section>

      <section className="card dev-card dev-sec">
        <h2>Campos</h2>
        <div className="g2">
          <Fila etiqueta="Teléfono" htmlFor="dvTel" opcional ayuda="9 dígitos, por ejemplo 9 1234 5678." error={errores.tel}>
            <CampoTelefono id="dvTel" valor={tel} onCambio={setTel} error={errores.tel} />
          </Fila>
          <Fila etiqueta="RUT" htmlFor="dvRut" error={errores.rut}>
            <CampoRut id="dvRut" valor={rut} onCambio={setRut} error={errores.rut} />
          </Fila>
          <Fila etiqueta="Nueva contraseña" htmlFor="dvPw1">
            <CampoClave id="dvPw1" valor={pw1} onCambio={setPw1} autoComplete="new-password" />
          </Fila>
          <Fila etiqueta="Repite la nueva contraseña" htmlFor="dvPw2">
            <CampoClave id="dvPw2" valor={pw2} onCambio={setPw2} autoComplete="new-password" />
          </Fila>
        </div>
        <ReglasClave nueva={pw1} repetida={pw2} />
        <div className="pf-f">
          <button
            className="btn-pri"
            type="button"
            onClick={() => {
              const e = { tel: tel && !telValido(tel) ? "Debe tener 9 dígitos, por ejemplo 9 1234 5678." : undefined, rut: !rutValido(rut) ? "Revisa el RUT: el dígito verificador no calza." : undefined };
              setErrores(e);
              if (!e.tel && !e.rut) toast("Datos válidos");
            }}
          >
            Validar
          </button>
        </div>
      </section>

      <PanelLateral
        abierto={panel !== null}
        onCerrar={() => setPanel(null)}
        titulo={panel !== null ? SUCS[panel].nombre : ""}
        subtitulo={panel !== null ? SUCS[panel].comuna : ""}
        etiquetaCerrar="Cerrar detalle"
        anterior={{ etiqueta: "Sucursal anterior", deshabilitado: !panel, onClick: () => setPanel((p) => (p ? p - 1 : p)) }}
        siguiente={{ etiqueta: "Sucursal siguiente", deshabilitado: panel === SUCS.length - 1, onClick: () => setPanel((p) => (p !== null && p < SUCS.length - 1 ? p + 1 : p)) }}
        pie={
          <>
            <button className="btn-out" type="button">
              Reportar problema
            </button>
            <button className="btn-pri" type="button">
              Ver sus visitas
            </button>
          </>
        }
      >
        <section className="vs-sec">
          <h3>
            <i>1</i>Datos de la sucursal
          </h3>
          <p className="pf-hint">Contenido de ejemplo del panel lateral. Escape lo cierra y el foco vuelve al botón que lo abrió.</p>
        </section>
      </PanelLateral>

      <Modal
        abierto={modal}
        onCerrar={() => setModal(false)}
        titulo="Nuevo mall"
        subtitulo="Un mall tiene una sola dirección, que heredan sus sucursales."
        pie={
          <>
            <button className="btn-out" type="button" onClick={() => setModal(false)}>
              Cancelar
            </button>
            <button className="btn-pri" type="button" onClick={() => { setModal(false); toast("Mall creado (demo)"); }}>
              Crear mall
            </button>
          </>
        }
      >
        <Fila etiqueta="Nombre del mall" htmlFor="dvMall">
          <input className="input" id="dvMall" placeholder="Mall Plaza Vespucio" />
        </Fila>
      </Modal>

      <DialogoConfirmacion abierto={conf} onCerrar={() => setConf(false)} onConfirmar={() => toast("Desactivado (demo)")} titulo="¿Desactivar el cliente?" textoConfirmar="Desactivar">
        <p>Sus sucursales también quedan inactivas. Puedes activarlo de nuevo cuando quieras.</p>
      </DialogoConfirmacion>
    </main>
  );
}
