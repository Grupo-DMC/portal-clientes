"use client";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { abrirVistaCliente, clientesParaVista, type ClienteVista } from "@/app/actions/panel/vistaCliente";
import { Buscador, EstadoVacio } from "@/components/ui/Barra";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { iniciales, normalizar, plural } from "@/lib/datos/reglas/texto";

// Vista cliente del admin (fase 23). «Ir a la vista cliente» abre este selector
// (el prototipo iba siempre a Puma): lista los clientes activos que no son de
// prueba, con buscador. El servidor vuelve a validar el cliente elegido; si lo
// rechaza, el motivo sale en un aviso.

/** Entra a la vista cliente de `clienteId`; si el servidor la rechaza, muestra el motivo. También sirve para «Ver su portal». */
export function useAbrirVistaCliente() {
  const toast = useToast();
  const [pendiente, iniciar] = useTransition();
  const abrir = useCallback(
    (clienteId: string, alFallar?: () => void) =>
      iniciar(async () => {
        const r = await abrirVistaCliente(clienteId).catch(() => ({ ok: false as const, error: "No pudimos abrir el portal de ese cliente. Inténtalo de nuevo." }));
        // Si se aceptó, el servidor ya redirigió a /portal.
        if (r && !r.ok) {
          toast(r.error);
          alFallar?.();
        }
      }),
    [toast]
  );
  return { abrir, pendiente };
}

/** «Ver su portal» de la ficha del cliente, con el aviso si el servidor lo rechaza. */
export function BotonVerPortal({ clienteId, deshabilitado, titulo, className = "btn-pri ms-btn" }: { clienteId: string; deshabilitado?: boolean; titulo?: string; className?: string }) {
  const { abrir, pendiente } = useAbrirVistaCliente();
  return (
    <button type="button" className={className} disabled={deshabilitado || pendiente} title={titulo} onClick={() => abrir(clienteId)}>
      {pendiente ? "Abriendo…" : "Ver su portal"}
    </button>
  );
}

type Carga = { estado: "cargando" } | { estado: "error"; mensaje: string } | { estado: "listo"; clientes: ClienteVista[] };

export function SelectorVistaCliente({ abierto, onCerrar }: { abierto: boolean; onCerrar: () => void }) {
  const [carga, setCarga] = useState<Carga>({ estado: "cargando" });
  const [q, setQ] = useState("");
  const [elegido, setElegido] = useState<string | null>(null);
  const { abrir, pendiente } = useAbrirVistaCliente();
  const pedido = useRef(0);

  const cargar = useCallback(async () => {
    const n = ++pedido.current;
    setCarga({ estado: "cargando" });
    const r = await clientesParaVista().catch(() => null);
    if (n !== pedido.current) return;
    if (r?.ok) setCarga({ estado: "listo", clientes: r.datos });
    else setCarga({ estado: "error", mensaje: r?.error ?? "No pudimos cargar los clientes. Inténtalo de nuevo." });
  }, []);

  // Cada vez que se abre: lista fresca y buscador vacío.
  useEffect(() => {
    if (!abierto) return;
    setQ("");
    setElegido(null);
    void cargar();
  }, [abierto, cargar]);

  const filtrados = useMemo(() => {
    if (carga.estado !== "listo") return [];
    const t = normalizar(q.trim());
    if (!t) return carga.clientes;
    return carga.clientes.filter((c) => normalizar(c.nombre).includes(t) || normalizar(c.rut).includes(t) || c.rut.replace(/[.\s]/g, "").toLowerCase().includes(t.replace(/[.\s]/g, "")));
  }, [carga, q]);

  const total = carga.estado === "listo" ? carga.clientes.length : 0;

  return (
    <Modal
      abierto={abierto}
      onCerrar={onCerrar}
      titulo="Ir a la vista cliente"
      subtitulo="Elige el cliente: verás su portal como lo ve su administrador, sin poder modificar nada."
      pie={
        <button type="button" className="btn-out" onClick={onCerrar}>
          Cancelar
        </button>
      }
    >
      {carga.estado === "cargando" && (
        <div className="ms-empty" role="status">
          <b>Cargando clientes…</b>
        </div>
      )}
      {carga.estado === "error" && (
        <EstadoVacio titulo="No pudimos cargar los clientes">
          {carga.mensaje}{" "}
          <button type="button" className="ms-clear" onClick={() => void cargar()} style={{ display: "inline", padding: 0 }}>
            Reintentar
          </button>
        </EstadoVacio>
      )}
      {carga.estado === "listo" &&
        (total === 0 ? (
          <EstadoVacio titulo="No hay clientes para mostrar">Solo aparecen los clientes activos que no son de prueba.</EstadoVacio>
        ) : (
          <>
            <Buscador valor={q} onCambio={setQ} placeholder="Buscar por nombre o RUT" etiqueta="Buscar cliente" atajo={false} />
            <p style={{ margin: "10px 0 8px", fontSize: 12.5, color: "var(--muted)" }} aria-live="polite">
              {q.trim() ? `${filtrados.length} de ${total} ${plural(total, "cliente", "clientes")}` : `${total} ${plural(total, "cliente activo", "clientes activos")}`}
            </p>
            {filtrados.length === 0 ? (
              <EstadoVacio titulo="Ningún cliente coincide" onLimpiar={() => setQ("")} />
            ) : (
              <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 8 }} aria-label="Clientes">
                {filtrados.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      className="cu-opt"
                      style={{ width: "100%", display: "flex", alignItems: "center", gap: 12 }}
                      disabled={pendiente}
                      aria-busy={pendiente && elegido === c.id}
                      onClick={() => {
                        setElegido(c.id);
                        abrir(c.id, () => setElegido(null));
                      }}
                    >
                      <span
                        aria-hidden="true"
                        style={{ flex: "0 0 36px", width: 36, height: 36, borderRadius: 10, background: "var(--lilac-soft)", color: "var(--purple)", display: "grid", placeItems: "center", fontWeight: 600, fontSize: 12.5, overflow: "hidden" }}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element -- logo subido por el cliente (data URL o ruta autenticada) */}
                        {c.logo ? <img src={c.logo} alt="" style={{ width: "100%", height: "100%", objectFit: "contain" }} /> : iniciales(c.nombre).slice(0, 2)}
                      </span>
                      <span style={{ minWidth: 0 }}>
                        <b>{pendiente && elegido === c.id ? `Abriendo ${c.nombre}…` : c.nombre}</b>
                        <small>
                          {[c.rut && `RUT ${c.rut}`, `${c.sucursales.toLocaleString("es-CL")} ${plural(c.sucursales, "sucursal", "sucursales")}`].filter(Boolean).join(" · ")}
                        </small>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        ))}
    </Modal>
  );
}
