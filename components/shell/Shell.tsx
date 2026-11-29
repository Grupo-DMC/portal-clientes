"use client";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { reiniciarDatosDemo } from "@/app/actions/panel/demo";
import { entrarVistaCliente, salirVistaCliente } from "@/app/actions/panel/vistaCliente";
import { salir } from "@/app/actions/sesion";
import { BotonConfirmar } from "@/components/ui/BotonConfirmar";
import { ProveedorHoy } from "@/components/ui/Fechas";
import { atraparTab } from "@/components/ui/foco";
import { IcCampana, IcCerrar, IcDer, IcMenu, IcModo, IcSalir, IconoMenu } from "@/components/ui/Iconos";
import { ProveedorToast, useToast } from "@/components/ui/Toast";
import { iniciales } from "@/lib/datos/reglas/texto";
import { itemActivo, tituloDeRuta, type GrupoNav } from "@/lib/navegacion";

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
  const titulo = tituloDeRuta(ruta);
  const perfil = adm ? "/panel/perfil" : "/portal/perfil";

  // body.adm-on (estilos del modo admin) y título del documento.
  useEffect(() => {
    document.body.classList.toggle("adm-on", adm);
    return () => document.body.classList.remove("adm-on");
  }, [adm]);

  // El cajón se cierra al navegar y al pasar a escritorio.
  useEffect(() => setAbierto(false), [ruta]);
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

  const campana = (clase: string) => (
    <button
      type="button"
      className={"pc-ib " + clase}
      aria-label={noLeidas ? `Notificaciones, ${noLeidas} sin leer` : "Notificaciones"}
      aria-haspopup="dialog"
      onClick={() => toast(`«Notificaciones» llega en la fase ${adm ? 22 : 10}.`)}
    >
      <IcCampana />
      {noLeidas > 0 && <span className="sb-bdg ntf-n">{noLeidas}</span>}
    </button>
  );

  const reiniciar = () =>
    iniciar(async () => {
      const r = await reiniciarDatosDemo();
      toast(r.ok ? "Datos demo reiniciados" : r.error);
      router.refresh();
    });

  return (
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
              <form action={entrarVistaCliente}>
                <input type="hidden" name="cliente" value="c11" />
                <button type="submit" className="sb-mode adm">
                  <IcModo />
                  Ir a la vista cliente
                </button>
              </form>
            )}
            {vistaCliente && (
              <form action={salirVistaCliente}>
                <button type="submit" className="sb-mode adm">
                  <IcModo />
                  Volver a la administración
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
                  const ver = n != null && !(i.ocultarCero && n === 0);
                  return (
                    <Link key={i.href} className="sb-a" href={i.href} aria-current={itemActivo(i.href, ruta) ? "page" : undefined}>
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
                Estás viendo el portal de <b>{vistaCliente}</b> como administrador. Nada se puede modificar.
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
    </div>
  );
}
