"use client";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, useTransition } from "react";
import { reiniciarDatosDemo } from "@/app/actions/panel/demo";
import { salirVistaCliente } from "@/app/actions/panel/vistaCliente";
import { salir } from "@/app/actions/sesion";
import { BotonConfirmar } from "@/components/ui/BotonConfirmar";
import { ProveedorHoy } from "@/components/ui/Fechas";
import { atraparTab } from "@/components/ui/foco";
import { IcCerrar, IcDer, IcMenu, IcModo, IcSalir, IconoMenu } from "@/components/ui/Iconos";
import { ProveedorToast, useToast } from "@/components/ui/Toast";
import { BotonCampana, PanelNotificaciones, useCampana } from "./Campana";
import { SelectorVistaCliente } from "./SelectorVistaCliente";
import { iniciales } from "@/lib/datos/reglas/texto";
import { avisoNoLista, itemActivo, tituloDeRuta, type GrupoNav } from "@/lib/navegacion";

// Título de la barra superior que pone una página (p. ej. la ficha de un cliente
// muestra su nombre, como el prototipo) y navegación que respeta `lista`.
const TituloCtx = createContext<(t: string | null) => void>(() => {});

/** La página fija el título de la barra superior mientras está montada. */
export function useTituloPagina(t: string | null) {
  const fijar = useContext(TituloCtx);
  useEffect(() => {
    fijar(t);
    return () => fijar(null);
  }, [t, fijar]);
}

// Vista cliente del admin: el portal se ve en solo lectura (única excepción: pedir
// otra fecha de un trabajo, app/actions/portal.ts). La fuente de verdad es
// el servidor (ctx.soloLectura en contextoPortal; exigirContexto({ escritura: true })
// rechaza toda escritura). Las páginas pasan `soloLectura={ctx.soloLectura}` a su
// componente; este hook es para piezas cliente profundas que no reciben la prop.
const SoloLecturaCtx = createContext(false);

/** true si el admin está mirando el portal de un cliente (vista cliente): ocultar o deshabilitar acciones de escritura. */
export const useSoloLectura = () => useContext(SoloLecturaCtx);

/** Navega a una ruta; si su sección aún no está rediseñada, muestra el aviso (prototipo: navegar). */
export function useIrA() {
  const router = useRouter();
  const toast = useToast();
  return useCallback(
    (href: string) => {
      const aviso = avisoNoLista(href);
      if (aviso) toast(aviso);
      else router.push(href);
    },
    [router, toast]
  );
}

// Estructura de todas las pantallas (prototipo: .pc-shell): barra lateral de
// 248 px (cajón bajo 1024 px), barra superior con el título y la campana, el
// contenido y el pie. Los permisos ya vienen aplicados desde el servidor: aquí
// solo se pinta lo que el layout dejó en `grupos`.

export interface PropsShell {
  modo: "cliente" | "admin";
  grupos: GrupoNav[];
  contadores: Record<string, number>;
  usuario: { nombre: string; rol: string; foto: string | null };
  cliente: { nombre: string; rut: string; logo: string | null } | null;
  noLeidas: number;
  demo: boolean;
  /** Admin (o admin en la vista cliente): ve «Reiniciar datos demo» y el cambio de vista. */
  esAdmin: boolean;
  /** El admin está mirando este cliente en solo lectura. */
  vistaCliente: string | null;
  hoy: string;
  children: React.ReactNode;
}

export function Shell(p: PropsShell) {
  return (
    <ProveedorToast>
      <ProveedorHoy hoy={p.hoy}>
        <Cuerpo {...p} />
      </ProveedorHoy>
    </ProveedorToast>
  );
}

function Cuerpo({ modo, grupos, contadores, usuario, cliente, noLeidas, demo, esAdmin, vistaCliente, hoy, children }: PropsShell) {
  const ruta = usePathname();
  const router = useRouter();
  const toast = useToast();
  const [abierto, setAbierto] = useState(false);
  const [reiniciando, iniciar] = useTransition();
  const barra = useRef<HTMLElement>(null);
  const hamburguesa = useRef<HTMLButtonElement>(null);
  const adm = modo === "admin";
  const [tituloFijo, setTituloFijo] = useState<string | null>(null);
  const titulo = tituloFijo ?? tituloDeRuta(ruta);
  const [campanaAbierta, setCampanaAbierta] = useState(false);
  const [selectorAbierto, setSelectorAbierto] = useState(false);
  const campanaEstado = useCampana(modo, noLeidas);
  const { recargar } = campanaEstado;
  const perfil = adm ? "/panel/perfil" : "/portal/perfil";

  // body.adm-on (estilos del modo admin) y título del documento.
  // Sin limpieza al desmontar: al pasar de un layout a otro, el shell nuevo se monta antes de que
  // el viejo se desmonte y la limpieza borraría la clase recién puesta. Cada shell fija la suya.
  useEffect(() => {
    document.body.classList.toggle("adm-on", adm);
  }, [adm]);

  // El cajón y la campana se cierran al navegar (el foco vuelve a la campana).
  useEffect(() => {
    setAbierto(false);
    setCampanaAbierta(false);
  }, [ruta]);
  // La campana se actualiza al navegar y cuando el número que calculó el servidor cambia
  // (router.refresh() tras una acción: responder una cotización, confirmar un trabajo…).
  // Un solo pedido por cambio: `recargar` es estable y `noLeidas` solo cambia con un render del servidor.
  useEffect(() => {
    recargar();
  }, [ruta, noLeidas, recargar]);
  useEffect(() => {
    const mq = matchMedia("(max-width:1023px)");
    const fn = () => setAbierto(false);
    mq.addEventListener("change", fn);
    return () => mq.removeEventListener("change", fn);
  }, []);
  useEffect(() => {
    document.body.classList.toggle("sb-lock", abierto);
    if (abierto) setTimeout(() => barra.current?.querySelector<HTMLElement>('.sb-a[aria-current="page"], .sb-a')?.focus(), 60);
  }, [abierto]);

  const cerrarCajon = (volver = true) => {
    setAbierto(false);
    if (volver && matchMedia("(max-width:1023px)").matches) hamburguesa.current?.focus();
  };

  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      if (e.key === "Escape" && abierto) cerrarCajon();
      if (abierto && matchMedia("(max-width:1023px)").matches) atraparTab(e, barra.current);
    };
    document.addEventListener("keydown", fn);
    return () => document.removeEventListener("keydown", fn);
  });

  const abrirCampana = () => {
    setAbierto(false);
    setCampanaAbierta(true);
    // Al abrir, la lista se vuelve a pedir (lo que haya llegado desde la última carga).
    recargar();
  };
  const cerrarCampana = useCallback(() => {
    setCampanaAbierta(false);
    // El panel devuelve el foco al botón que lo abrió; si ese ya no se ve (cajón cerrado), a la campana visible.
    setTimeout(() => {
      const a = document.activeElement as HTMLElement | null;
      if (a && a !== document.body && a.closest("[data-ntopen]") && a.offsetParent !== null && getComputedStyle(a).visibility !== "hidden") return;
      const visible = [...document.querySelectorAll<HTMLElement>("[data-ntopen]")].find((b) => b.offsetParent !== null && getComputedStyle(b).visibility !== "hidden" && getComputedStyle(b.closest(".sb") ?? b).visibility !== "hidden");
      visible?.focus({ preventScroll: true });
    }, 60);
  }, []);
  const campana = (clase: string) => <BotonCampana c={campanaEstado} clase={clase} onAbrir={abrirCampana} />;

  const reiniciar = () =>
    iniciar(async () => {
      const r = await reiniciarDatosDemo();
      toast(r.ok ? "Datos demo reiniciados" : r.error);
      router.refresh();
    });

  return (
    <TituloCtx.Provider value={setTituloFijo}>
    <SoloLecturaCtx.Provider value={!!vistaCliente}>
    <div className={vistaCliente ? "con-vc" : undefined}>
      <div className="pc-shell">
        <aside ref={barra} className={"sb" + (abierto ? " open" : "")} id="sb" aria-label="Menú principal">
          <div className="sb-top">
            <div className="sb-brand">
              <Link className="sb-mark" href={adm ? "/panel" : "/portal"} aria-label="Grupo DMC, inicio">
                <Image src="/pc/logo-dmc.png" alt="Grupo DMC" width={85} height={30} priority />
              </Link>
              {campana("sb-bell")}
              <button type="button" className="pc-ib sb-x" aria-label="Cerrar menú" onClick={() => cerrarCajon()}>
                <IcCerrar />
              </button>
            </div>
            <div className="sb-sys">{adm ? "Portal de clientes · Administración" : "Portal de clientes"}</div>
            <div className="sb-cli">
              {adm ? (
                <>
                  <span className="sb-dot" />
                  <div>
                    <b>Estás en la vista de administración</b>
                    <span>Todos los clientes</span>
                  </div>
                </>
              ) : (
                cliente && (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element -- logo subido por el cliente (data URL o ruta autenticada) */}
                    <span className="lg">{cliente.logo ? <img src={cliente.logo} alt="" /> : iniciales(cliente.nombre).slice(0, 2)}</span>
                    <div>
                      <b>{cliente.nombre}</b>
                      <span>RUT {cliente.rut}</span>
                    </div>
                  </>
                )
              )}
            </div>
            {esAdmin && !vistaCliente && (
              <button
                type="button"
                className="sb-mode adm"
                aria-haspopup="dialog"
                onClick={() => {
                  setAbierto(false);
                  setSelectorAbierto(true);
                }}
              >
                <IcModo />
                Ir a la vista cliente
              </button>
            )}
            {vistaCliente && (
              <form action={salirVistaCliente}>
                <button type="submit" className="sb-mode">
                  <IcModo />
                  Cambiar a vista admin <small>temporal</small>
                </button>
              </form>
            )}
            {demo && (
              <span className="sb-demo" title="La app usa datos de demostración en memoria, no la base de datos">
                <i />
                Datos demo
              </span>
            )}
          </div>
          <nav className="sb-nav" aria-label={adm ? "Administración" : "Portal"}>
            {grupos.map((g, gi) => (
              <div key={gi} style={{ display: "contents" }}>
                {g.seccion && <div className="sb-sec">{g.seccion}</div>}
                {g.items.map((i) => {
                  const n = i.contador ? contadores[i.contador] : undefined;
                  // Sin dato (la API no lo trajo) no se muestra número: nunca NaN ni undefined.
                  const ver = typeof n === "number" && Number.isFinite(n) && n >= 0 && !(i.ocultarCero && n === 0);
                  return (
                    <Link
                      key={i.href}
                      className="sb-a"
                      href={i.href}
                      aria-current={itemActivo(i.href, ruta) ? "page" : undefined}
                      onClick={(e) => {
                        // Sección sin rediseñar: aviso en vez de navegar (prototipo: lista en false).
                        if (i.lista === false) {
                          e.preventDefault();
                          toast(avisoNoLista(i.href) ?? "");
                        }
                      }}
                    >
                      <IconoMenu nombre={i.icono} />
                      <span>{i.titulo}</span>
                      {ver && <span className={"ct" + (i.alerta && n ? " alert" : "")}>{n.toLocaleString("es-CL")}</span>}
                    </Link>
                  );
                })}
              </div>
            ))}
          </nav>
          <div className="sb-me">
            <Link className="sb-who" href={perfil} aria-label="Mi cuenta" aria-current={ruta === perfil ? "page" : undefined}>
              {/* eslint-disable-next-line @next/next/no-img-element -- foto de perfil subida por la cuenta */}
              <span className="sb-av">{usuario.foto ? <img src={usuario.foto} alt="" /> : iniciales(usuario.nombre).slice(0, 1)}</span>
              <div>
                <b>{usuario.nombre}</b>
                <span>{usuario.rol}, Mi cuenta</span>
              </div>
              <IcDer />
            </Link>
            {demo && esAdmin && !vistaCliente && (
              <BotonConfirmar className="sb-reset" textoConfirmar="¿Reiniciar? Toca de nuevo" onConfirmar={reiniciar} disabled={reiniciando}>
                {reiniciando ? "Reiniciando…" : "Reiniciar datos demo"}
              </BotonConfirmar>
            )}
            <form action={salir}>
              <button type="submit" className="sb-out">
                <IcSalir />
                Cerrar sesión
              </button>
            </form>
          </div>
        </aside>
        <div className={"sb-ov" + (abierto ? " open" : "")} onClick={() => cerrarCajon()} />
        <div className="pc-col">
          {vistaCliente && (
            <div className="vc-bar" role="status">
              <span>
                Estás viendo el portal de <b>{vistaCliente}</b> como administrador: solo lectura, salvo pedir otra fecha de un trabajo.
              </span>
              <form action={salirVistaCliente}>
                <button type="submit">Volver a la administración</button>
              </form>
            </div>
          )}
          <header className="pc-top">
            <div className="pc-top-l">
              <button ref={hamburguesa} type="button" className="pc-ib pc-burger" aria-label="Abrir menú" aria-controls="sb" aria-expanded={abierto} onClick={() => setAbierto(true)}>
                <IcMenu />
              </button>
              <h1>{titulo}</h1>
            </div>
            <div className="pc-top-r">{campana("pc-bell")}</div>
          </header>
          {children}
          <footer className="pc-foot">
            © {hoy.slice(0, 4)} <b>Grupo DMC</b>, Ideas Tecnológicas de Seguridad
          </footer>
        </div>
      </div>
      <PanelNotificaciones key={modo + (vistaCliente ?? "")} c={campanaEstado} abierto={campanaAbierta} onCerrar={cerrarCampana} grupos={grupos} />
      {esAdmin && !vistaCliente && <SelectorVistaCliente abierto={selectorAbierto} onCerrar={() => setSelectorAbierto(false)} />}
    </div>
    </SoloLecturaCtx.Provider>
    </TituloCtx.Provider>
  );
}
