import "server-only";
import { getRepos, ahoraTickets, usandoDemo } from "@/lib/datos";
import type { Contexto } from "@/lib/datos/contratos/comun";
import type { Cotizacion, Despacho, Ticket, Trabajo } from "@/lib/datos/contratos/modulos";
import { nombreLocal } from "@/lib/datos/reglas/texto";
import { log } from "@/lib/log";
import { ErrorDePrueba, esperar, type ModoPrueba } from "@/lib/server/prueba";
import type { SucursalMini } from "./comun";
import { normalizarCotizaciones, normalizarDespachos, normalizarTickets, normalizarTrabajos } from "./datosSeguros";
import { sucursalesMini } from "./servidor";

// Carga a prueba de fallas de Tickets (cliente), Trabajos planificados y de
// Cotizaciones y despachos (cliente y admin). Lo principal (la lista) decide: si falla, la
// página muestra «No pudimos cargar los datos» con «Reintentar». Lo accesorio
// (sucursales, visitas, nombre del cliente) cae a vacío sin romper nada. Una
// respuesta vacía, null o un 404 es una lista vacía, no un error.

export type Carga<T> = ({ ok: true } & T) | { ok: false };

/** Lo principal: si lanza, la página muestra el error. Un «no encontrado» cuenta como vacío. */
async function principal<T>(nombre: string, ctx: Contexto, fn: () => Promise<T>, vacio: T): Promise<T> {
  try {
    return (await fn()) ?? vacio;
  } catch (err) {
    if (err instanceof Error && /no encontr|not found|404/i.test(err.message)) return vacio;
    log.error(`carga.${nombre}`, { usuarioId: ctx.cuentaId, err });
    throw err;
  }
}

/** Lo accesorio: si falla, queda el valor por defecto. */
async function accesorio<T>(nombre: string, ctx: Contexto, fn: () => Promise<T>, def: T): Promise<T> {
  try {
    return (await fn()) ?? def;
  } catch (err) {
    log.warn(`carga.${nombre}`, { usuarioId: ctx.cuentaId, err });
    return def;
  }
}

// ── ?mock=incompleto: registros a los que les falta algo ─────────────────────
type Crudo = Record<string, unknown>;
const danar = (lista: object[], cambios: Crudo[]): unknown[] => [
  ...lista.map((x, i) => (cambios[i] ? { ...(x as Crudo), ...cambios[i] } : x)),
  null,
  "basura",
  {},
];
const danarTrabajos = (L: Trabajo[]) =>
  danar(L, [
    { sucursalId: undefined },
    { inicio: "fecha-mala" },
    { estado: "en_revision" },
    { origen: "garantia", titulo: "" },
    { tecnico: null, tareas: null, duracion: "x" },
    { inicio: null, estado: null },
  ]);
const danarCotizaciones = (L: Cotizacion[]) =>
  danar(L, [
    { folio: "" },
    { items: null },
    { sucursalId: null, emitida: "31-02-2026" },
    { estado: "en_comite" },
    { vence: "nunca", ejecutivo: null },
    { titulo: undefined, items: [{ codigo: "X", cantidad: "dos", precio: null }] },
  ]);
const danarDespachos = (L: Despacho[]) =>
  danar(L, [{ estado: "perdido" }, { fecha: "mañana", franja: undefined }, { sucursalId: null, items: null }, { id: "", cotizacion: "" }]);

const danarTickets = (L: Ticket[]) =>
  danar(L, [
    { estado: "en_espera", prioridad: "urgente" },
    { tecnico: null, estado: "asignado" },
    { equipo: null },
    { creado: "fecha-mala", movimientos: null },
    { tipos: null, contacto: null, id: "" },
    { tecnico: null, estado: "visita", equipo: { modelo: "", ubicacion: "", serie: null } },
  ]);

// ── Tickets ─────────────────────────────────────────────────────────────────
export interface DatosTickets {
  tickets: Ticket[];
  sucursales: SucursalMini[];
  contactos: Record<string, { nombre: string; telefono: string }>;
  ahora: string;
}

export async function cargarTickets(ctx: Contexto, mock: ModoPrueba | null): Promise<Carga<DatosTickets>> {
  const repos = getRepos();
  if (mock === "lento") await esperar(2500);
  try {
    const crudos = await principal("tickets", ctx, async () => {
      if (mock === "error") throw new ErrorDePrueba();
      if (mock === "vacio") return null;
      // API: GET /portal/tickets
      const L = await repos.tickets.listarTickets(ctx);
      return mock === "incompleto" ? danarTickets(L) : L;
    }, [] as unknown);
    const [sucursales, contactos, ahora] = await Promise.all([
      accesorio("sucursales", ctx, () => sucursalesMini(ctx), []),
      accesorio("contactos", ctx, async () => {
        const c = await repos.tickets.contactosSugeridos(ctx);
        return c && typeof c === "object" ? c : {};
      }, {} as Record<string, { nombre: string; telefono: string }>),
      ahoraTickets(),
    ]);
    return { ok: true, tickets: normalizarTickets(crudos), sucursales, contactos, ahora };
  } catch {
    return { ok: false };
  }
}

// ── Trabajos planificados ───────────────────────────────────────────────────
export interface DatosTrabajos {
  trabajos: Trabajo[];
  visitas: { folio: string; fecha: string; inicio: number; sucursalId: string }[];
  sucursales: SucursalMini[];
  cliente: string;
  ahora: string;
}

export async function cargarTrabajos(ctx: Contexto, mock: ModoPrueba | null): Promise<Carga<DatosTrabajos>> {
  const repos = getRepos();
  if (mock === "lento") await esperar(2500);
  try {
    const crudos = await principal("trabajos", ctx, async () => {
      if (mock === "error") throw new ErrorDePrueba();
      if (mock === "vacio") return null;
      // API: GET /portal/trabajos?desde=&hasta=
      const L = await repos.trabajos.listarTrabajos(ctx);
      return mock === "incompleto" ? danarTrabajos(L) : L;
    }, [] as unknown);
    const [sucursales, visitas, cliente, ahora] = await Promise.all([
      accesorio("sucursales", ctx, () => sucursalesMini(ctx), []),
      mock === "vacio"
        ? Promise.resolve([])
        : accesorio("visitas", ctx, async () => (await repos.visitas.listarVisitas(ctx, { estado: "completada" })).map((v) => ({ folio: v.folio, fecha: v.fecha, inicio: v.inicio, sucursalId: v.sucursalId })), []),
      accesorio("cliente", ctx, async () => (await repos.clientes.obtenerCliente(ctx))?.nombre ?? "", ""),
      ahoraTickets(),
    ]);
    return { ok: true, trabajos: normalizarTrabajos(crudos), visitas, sucursales, cliente, ahora };
  } catch {
    return { ok: false };
  }
}

// ── Cotizaciones y despachos ────────────────────────────────────────────────
export interface DatosComercial {
  cotizaciones: Cotizacion[];
  despachos: Despacho[];
  trabajos: Trabajo[];
  sucursales: SucursalMini[];
  cliente: { nombre: string; razonSocial: string; rut: string };
  /** Admin: los datos de cada cliente para el documento de la cotización. */
  clientes: Record<string, { nombre: string; razonSocial: string; rut: string }>;
  ejecutivo: { nombre: string; correo: string };
}

export async function cargarComercial(ctx: Contexto, modo: "cliente" | "admin", mock: ModoPrueba | null): Promise<Carga<DatosComercial>> {
  const repos = getRepos();
  if (mock === "lento") await esperar(2500);
  try {
    const [cot, desp] = await Promise.all([
      principal("cotizaciones", ctx, async () => {
        if (mock === "error") throw new ErrorDePrueba();
        if (mock === "vacio") return null;
        // API: GET /portal/cotizaciones · GET /admin/cotizaciones
        const L = await repos.cotizaciones.listarCotizaciones(ctx);
        return mock === "incompleto" ? danarCotizaciones(L) : L;
      }, [] as unknown),
      principal("despachos", ctx, async () => {
        if (mock === "error") throw new ErrorDePrueba();
        if (mock === "vacio") return undefined;
        // API: GET /portal/despachos · GET /admin/despachos
        const L = await repos.despachos.listarDespachos(ctx);
        return mock === "incompleto" ? danarDespachos(L) : L;
      }, [] as unknown),
    ]);
    const [sucursales, trabajos, cliente, clientes] = await Promise.all([
      accesorio("sucursales", ctx, () => (modo === "admin" ? sucursalesAdmin(ctx) : sucursalesMini(ctx)), []),
      mock === "vacio" ? Promise.resolve([]) : accesorio("trabajos", ctx, async () => normalizarTrabajos(await repos.trabajos.listarTrabajos(ctx)).filter((t) => t.origen === "cot"), []),
      modo === "admin"
        ? Promise.resolve({ nombre: "", razonSocial: "", rut: "" })
        : accesorio("cliente", ctx, async () => {
            const c = await repos.clientes.obtenerCliente(ctx);
            return { nombre: c?.nombre ?? "", razonSocial: c?.razonSocial ?? "", rut: c?.rut ?? "" };
          }, { nombre: "", razonSocial: "", rut: "" }),
      modo === "admin"
        ? accesorio("clientes", ctx, async () => Object.fromEntries((await repos.panel.listarClientes(ctx)).map((c) => [c.id, { nombre: c.nombre, razonSocial: c.razonSocial, rut: c.rut }])), {})
        : Promise.resolve({}),
    ]);
    const cotizaciones = normalizarCotizaciones(cot);
    // Ejecutivo comercial de la cuenta: el de su cotización más reciente (prototipo QD_EJEC).
    const reciente = cotizaciones.filter((c) => c.ejecutivo.nombre).sort((a, b) => (b.emitida ?? "").localeCompare(a.emitida ?? ""))[0];
    return {
      ok: true,
      cotizaciones,
      despachos: normalizarDespachos(desp),
      trabajos,
      sucursales,
      cliente,
      clientes,
      // Sin cotizaciones: en el demo, el del prototipo; con datos reales no se inventa un nombre.
      ejecutivo: reciente?.ejecutivo ?? (usandoDemo() ? { nombre: "Gustavo Coloma", correo: "gcoloma@grupodmc.cl" } : { nombre: "", correo: "" }),
    };
  } catch {
    return { ok: false };
  }
}

/** Admin: todas las sucursales, con el cliente delante del nombre («Puma · Parque Arauco»). */
async function sucursalesAdmin(ctx: Contexto): Promise<SucursalMini[]> {
  const repos = getRepos();
  // API: GET /admin/sucursales · GET /admin/clientes
  const [sucursales, clientes] = await Promise.all([repos.panel.listarSucursales(ctx), repos.panel.listarClientes(ctx)]);
  const cli = new Map(clientes.map((c) => [c.id, c]));
  return sucursales.map((s) => {
    const c = cli.get(s.clienteId);
    return { id: s.id, nombre: `${c?.nombre ?? "Cliente"} · ${nombreLocal(s.nombre, c?.marcas ?? [])}`, comuna: s.comuna, region: s.region, mall: s.mall, activa: s.estado !== "inactiva", clienteId: s.clienteId };
  });
}
