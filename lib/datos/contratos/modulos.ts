// Tipos de dominio de cada módulo (lo que devuelven los repos). Los nombres de
// campo siguen al prototipo. Los RUT de terceros llegan YA enmascarados salvo
// que el contexto pida los completos (ver reglas/rut.ts). Cada fase completa los
// campos que su pantalla necesita.
import type { Alcance, Fecha, FechaHora, Permiso, PersonaDmc } from "./comun";

// ── Clientes ────────────────────────────────────────────────────────────────
export interface Cliente {
  id: string;
  nombre: string;
  razonSocial: string;
  rut: string;
  marcas: string[];
  sucursales: number;
  cuentas: number;
  visitasAnio: number;
  ultimaVisita: Fecha | null;
  planCalibracion: boolean;
  /** Registro de prueba en producción: se muestra con la etiqueta «Prueba» y no cuenta en los KPIs. */
  prueba: boolean;
  estado: "activo" | "inactivo";
  logo: string | null;
}

/** Plan de garantía vigente del cliente (prototipo: GARANTIA). null = sin plan registrado. */
export interface Garantia {
  nombre: string;
  inicio: Fecha;
  fin: Fecha;
  cobertura: string;
  /** Sucursales que cubre el plan. */
  sucursales: number;
}

// ── Sucursales ──────────────────────────────────────────────────────────────
export type EstadoSucursal = "operativa" | "observaciones" | "inactiva";
export interface Sucursal {
  id: string;
  clienteId: string;
  nombre: string;
  marca: string;
  codigo: string;
  mall: string | null;
  /** Dirección (la del mall si está en uno); "" si no se conoce. */
  direccion: string;
  comuna: string;
  region: string;
  estado: EstadoSucursal;
  ultimaVisita: Fecha | null;
  ticketsAbiertos: number;
  ticketsAlta: number;
}

// ── Malls ───────────────────────────────────────────────────────────────────
export interface Mall {
  id: string;
  nombre: string;
  alias: string[];
  comuna: string;
  region: string;
  direccion: string;
  estado: "activo" | "inactivo";
  sucursales: number;
  clientes: number;
  problemasAbiertos: number;
}

// ── Visitas ─────────────────────────────────────────────────────────────────
export type EstadoVisita = "programada" | "en curso" | "completada" | "cancelada";
export interface Firma {
  nombre: string;
  cargo: string;
  /** Enmascarado (16.842.***-1) salvo con «Mostrar RUT completos». */
  rut: string;
  /** Hay imagen de la firma para mostrar. En actas antiguas solo quedaron los datos de quien firmó. */
  imagen: boolean;
}
export interface Visita {
  folio: string;
  sucursalId: string;
  clienteId: string;
  fecha: Fecha;
  /** Minutos desde medianoche. */
  inicio: number;
  termino: number;
  motivo: string;
  tecnico: PersonaDmc;
  ayudante: PersonaDmc | null;
  trabajos: string[];
  /** `nota`: lo que anotó el técnico (panel «Problemas» del detalle de la visita). */
  problemas: { tipo: string; estado: string; nota?: string }[];
  firma: Firma | null;
  fotos: number;
  videos: number;
  /** Notas del técnico con las credenciales ya ocultas. */
  notas: string;
  estado: EstadoVisita;
}
/** Foto o video de una visita (solo el material para el cliente, nunca el interno). */
export interface Evidencia {
  id: string;
  tipo: "foto" | "video";
  nombre: string;
  /** Solo video: duración en segundos. */
  duracion: number | null;
}
/** Detalle de una visita (página /portal/visitas/[folio]). */
export interface VisitaDetalle extends Visita {
  /** Lo que se pidió hacer. */
  solicitado: string;
  /** «Plan de calibración» o «Pedido por {nombre}». */
  origen: string;
  /** Observaciones del técnico, con las credenciales ya ocultas. */
  observaciones: string;
  evidencia: Evidencia[];
}

// ── Problemas ───────────────────────────────────────────────────────────────
/** Estados del prototipo; en la BD calzan 1:1 con tecnico.catalogo_problema_estado (§5.7). */
export type EstadoProblema = "abierto" | "agendado" | "repuesto" | "resuelto";
export interface Problema {
  id: string;
  clienteId: string;
  /** Nombre, mall, comuna, marca y última visita salen de SucursalAdm (cargarDatosAdmin). */
  sucursalId: string;
  tipo: string;
  componente: string;
  cantidad: number;
  nota: string;
  /** Folio de la visita en que se registró. */
  folio: string;
  /** Cuándo se registró. */
  fecha: FechaHora;
  resueltoEn: FechaHora | null;
  estado: EstadoProblema;
  tecnico: PersonaDmc;
  /** Lo más antiguo primero. `quien` = «Tú» cuando es la cuenta que mira. */
  bitacora: { fecha: FechaHora; quien: string; texto: string }[];
}

// ── Tickets ─────────────────────────────────────────────────────────────────
export type EstadoTicket = "ingresado" | "asignado" | "visita" | "resuelto" | "cerrado";
export type PrioridadTicket = "baja" | "media" | "alta" | "critica";
export interface Ticket {
  id: string;
  clienteId: string;
  sucursalId: string;
  equipo: { modelo: string; ubicacion: string; serie: string } | null;
  tipos: string[];
  prioridad: PrioridadTicket;
  estado: EstadoTicket;
  creado: FechaHora;
  resuelto: FechaHora | null;
  tecnico: PersonaDmc | null;
  contacto: { nombre: string; telefono: string };
  /** Con las credenciales ya ocultas. */
  descripcion: string;
  solucion: string | null;
  porNombre: string;
  adjuntos: number;
  movimientos: { fecha: FechaHora; texto: string; mensajeDmc?: string }[];
}

// ── Trabajos planificados (= tecnico.visita programada + portal.trabajo) ─────
export type OrigenTrabajo = "plan" | "cot" | "tk";
export type EstadoTrabajo = "conf" | "prop" | "repr";
export interface Trabajo {
  id: string;
  clienteId: string;
  sucursalId: string;
  origen: OrigenTrabajo;
  referencia: string;
  titulo: string;
  tareas: string[];
  inicio: FechaHora;
  /** Minutos. */
  duracion: number;
  tecnico: PersonaDmc;
  apoyo: PersonaDmc | null;
  estado: EstadoTrabajo;
  /** Fecha preferida ("" = cualquiera cercana) y motivo, cuando el cliente pidió otra fecha. */
  pedido: { fecha: Fecha; motivo: string } | null;
  /** Ticket que originó la visita (origen «tk»). */
  ticketId: string | null;
}

// ── Cotizaciones ────────────────────────────────────────────────────────────
export type EstadoCotizacion = "pend" | "aprob" | "rech" | "venc" | "anul" | "sol";
export interface ItemCotizacion {
  codigo: string;
  descripcion: string;
  cantidad: number;
  precio: number;
  descuento: number;
  servicio: boolean;
}
export interface Cotizacion {
  folio: string;
  clienteId: string;
  sucursalId: string | null;
  titulo: string;
  emitida: FechaHora | null;
  vence: Fecha | null;
  ejecutivo: { nombre: string; correo: string };
  estado: EstadoCotizacion;
  items: ItemCotizacion[];
  observaciones: string;
  aprobacion: { fecha: FechaHora; por: string; oc: string; horario: string } | null;
  rechazo: { fecha: FechaHora; motivo: string; comentario: string } | null;
  anulacion: { fecha: FechaHora; por: string } | null;
  /** Último recordatorio que DMC le mandó al cliente. */
  recordado: FechaHora | null;
  /** Solo las solicitudes (estado «sol»): lo que pidió el cliente. */
  solicitud: { que: string[]; detalle: string; cuando: string; por: string } | null;
}

// ── Despachos ───────────────────────────────────────────────────────────────
export type EstadoDespacho = "prep" | "prog" | "ruta" | "entr";
export interface Despacho {
  id: string;
  cotizacion: string;
  clienteId: string;
  sucursalId: string | null;
  estado: EstadoDespacho;
  fecha: FechaHora | null;
  /** Cuándo se agendó (o reagendó) la entrega. */
  agendado: FechaHora | null;
  /** Cuándo salió de bodega («en camino»). */
  salio: FechaHora | null;
  /** Cuándo confirmó el cliente la recepción conforme. */
  confirmado: FechaHora | null;
  /** Ventana de entrega («09:00–12:00») o «Lo lleva el técnico el día del trabajo». */
  franja: string;
  transporte: string;
  seguimiento: string;
  /** Quien recibió: RUT enmascarado salvo con «Mostrar RUT completos». */
  recibio: { nombre: string; rut: string } | null;
  conforme: boolean | null;
  problema: { tipo: string; detalle: string; resuelto: FechaHora | null; nota: string } | null;
  items: ItemCotizacion[];
  /** Trabajo planificado al que va el despacho (cuando lo lleva el técnico). */
  trabajoId: string | null;
}

// ── Catálogo comercial (formularios del admin) ──────────────────────────────
export interface ProductoCatalogo {
  codigo: string;
  descripcion: string;
  /** Precio neto. */
  precio: number;
  servicio: boolean;
}
export interface EjecutivoDmc {
  nombre: string;
  correo: string;
}
export interface CatalogoComercial {
  productos: ProductoCatalogo[];
  ejecutivos: EjecutivoDmc[];
  /** Folio que tomaría la próxima cotización (solo para mostrarlo); null si no se sabe antes de crearla. */
  siguienteFolio: string | null;
}

/** Cómo aprobó el cliente cuando lo registra DMC. */
export const VIAS_APROBACION = ["Orden de compra", "Correo", "Teléfono"] as const;
export type ViaAprobacion = (typeof VIAS_APROBACION)[number];
export const FRANJAS_DESPACHO = ["09:00–12:00", "12:00–15:00", "15:00–18:00"] as const;
export type FranjaDespacho = (typeof FRANJAS_DESPACHO)[number];
export const TRANSPORTES_DESPACHO = ["Camión DMC", "Starken"] as const;
export type TransporteDespacho = (typeof TRANSPORTES_DESPACHO)[number];

// ── Cuentas del portal ──────────────────────────────────────────────────────
export type EstadoCuenta = "activa" | "invitada" | "suspendida";
export interface CuentaPortal {
  id: string;
  clienteId: string;
  nombre: string;
  correo: string;
  /** Solo las cuentas de local entran con usuario. */
  usuario: string | null;
  telefono: string;
  rolId: string;
  alcance: Alcance;
  estado: EstadoCuenta;
  creadaPorDmc: boolean;
  creadaPor: string;
  creada: Fecha;
  ultimoIngreso: Fecha | null;
  bitacora: { fecha: Fecha; texto: string }[];
  /** Solo cuando su rol es propio del cliente y no viene en la lista de roles. */
  rolNombre?: string;
  permisos?: Permiso[];
}
export interface RolPortal {
  id: string;
  nombre: string;
  descripcion: string;
  alcance: "todo" | "varias" | "una" | "libre";
  permisos: Permiso[];
  /** Rol base de DMC (no se elimina; el cliente puede ajustarlo). */
  base: boolean;
  /** Solo los roles propios: el cliente que lo creó. */
  clienteId?: string;
}
export interface SolicitudClave {
  id: string;
  cuentaId: string;
  nombre: string;
  correo: string;
  clienteId: string;
  pedida: FechaHora;
}

/** Cuenta con la que se puede entrar en el login demo. */
export interface CuentaDemo {
  id: string;
  tipo: "admin" | "cliente";
  nombre: string;
  rolTexto: string;
  correo: string;
  usuario: string | null;
  clienteNombre: string | null;
  alcanceTexto: string;
}

// ── Notificaciones ──────────────────────────────────────────────────────────
export interface Notificacion {
  id: string;
  evento: string;
  actor: { nombre: string; iniciales: string; clase: "" | "sis" | "yo" };
  /** Texto con <b> como único marcado (se sanea al pintar). */
  html: string;
  sub: string;
  detalle: string;
  fecha: FechaHora;
  etiqueta: string;
  /** «desde el celular», «desde el portal»… ("" si no aplica). */
  origen: string;
  leida: boolean;
  enlace: string | null;
}

/** Qué hace la campana con cada evento: suma al número, solo lo lista o no lo muestra. */
export type PrefEvento = "avisar" | "mostrar" | "ocultar";
export interface PreferenciasNotif {
  /** Mostrar «Mis cambios» (nunca suman al número). */
  propios: boolean;
  /** Avisos del navegador en este equipo. */
  navegador: boolean;
  sonido: boolean;
  ev: Record<string, PrefEvento>;
}
/** Lo que entrega GET /portal/notificaciones (o /admin/notificaciones): la lista y las preferencias guardadas de ese modo. */
export interface BandejaNotif {
  modo: "cliente" | "admin";
  /** Avisos y «Mis cambios» (evento «mio»), en cualquier orden. */
  lista: Notificacion[];
  preferencias: PreferenciasNotif;
}

// ── Perfil y sesiones ───────────────────────────────────────────────────────
export interface Perfil {
  nombre: string;
  correo: string;
  telefono: string;
  cargo: string;
  rolTexto: string;
  alcanceTexto: string;
  foto: string | null;
  dosPasos: boolean;
  /** Avisos por correo (visitas, tickets, garantía). */
  avisos: Record<string, boolean>;
}
export interface SesionAbierta {
  id: string;
  dispositivo: string;
  lugar: string;
  cuando: string;
  actual: boolean;
  icono: "pc" | "tel";
}

// ── Auditoría ───────────────────────────────────────────────────────────────
export type AccionAuditada = "VISTA_CLIENTE_ENTRAR" | "VISTA_CLIENTE_SALIR" | "VISTA_CLIENTE_PIDE_FECHA" | "RUT_COMPLETO_MOSTRAR" | "DEMO_REINICIAR" | "LOGIN" | "LOGOUT";
export interface EventoAuditoria {
  fecha: FechaHora;
  cuentaId: string;
  accion: AccionAuditada;
  entidad: string;
  entidadId: string;
  detalle: string;
}

// ── Contadores de la barra lateral ──────────────────────────────────────────
export interface ContadoresCliente {
  sucursales: number;
  visitas: number;
  ticketsAbiertos: number;
  trabajosSemana: number;
  comercialPendiente: number;
}
export interface ContadoresAdmin {
  ticketsVigentes: number;
  trabajosPidenFecha: number;
  problemasAbiertos: number;
  comercialPendiente: number;
  clientes: number;
  sucursales: number;
  malls: number;
  cuentas: number;
}

// ── Administración (vista de admin, fases 11 y 17 a 21) ─────────────────────
// Formas que usan las pantallas del panel. Siguen al prototipo (CLIENTES_ADM,
// SUC_ADM, MALLS_ADM, CUENTAS_P, SOLIC y ADM).

export interface ClienteAdm {
  id: string;
  nombre: string;
  razonSocial: string;
  rut: string;
  marcas: string[];
  sucursales: number;
  cuentas: number;
  /** Cuentas que no están suspendidas. Si falta, `cuentas` ya cuenta solo esas (SQL). */
  cuentasActivas?: number;
  visitasAnio: number;
  ultimaVisita: Fecha | null;
  /** null = sin indicar. */
  planCalibracion: boolean | null;
  garantiaMeses: number | null;
  prueba: boolean;
  estado: "activo" | "inactivo";
  logo: string | null;
  notas: string;
}

export interface ProblemaSucursal {
  tipo: string;
  folio: string;
  fecha: Fecha;
  nota: string;
}

export type EstadoSucursalAdm = "activa" | "observaciones" | "inactiva";
export interface SucursalAdm {
  id: string;
  clienteId: string;
  nombre: string;
  marca: string;
  codigo: string;
  mallId: string | null;
  mall: string | null;
  direccion: string;
  comuna: string;
  region: string;
  telefono: string;
  instalacion: Fecha | null;
  remota: boolean | null;
  garantiaMeses: number | null;
  /** Plan de calibración propio (cuando su cliente no está en plan). */
  planPropio: boolean | null;
  estado: EstadoSucursalAdm;
  notas: string;
  ultimaVisita: Fecha | null;
  visitasAnio: number;
  /** Fechas de las visitas del año en curso (gráfico por mes de la ficha del cliente). */
  visitasFechas: Fecha[];
  garantiaHasta: Fecha | null;
  /** Problemas abiertos. */
  problemas: ProblemaSucursal[];
}

export interface MallAdm {
  id: string;
  nombre: string;
  /** Otras formas en que aparece escrito («Mallplaza X»). */
  alias: string[];
  direccion: string | null;
  comuna: string;
  region: string;
  estado: "activo" | "inactivo";
  sucursales: string[];
  clientes: string[];
  problemas: number;
  visitasAnio: number;
}

export interface SolicitudClaveAdm {
  id: string;
  cuentaId: string;
  pedida: FechaHora;
  canal: string;
  estado: "pendiente" | "atendida" | "descartada";
  resultado: string;
}

export interface DashboardAdm {
  correo: string;
  clientesActivos: number;
  clientesInactivos: number;
  sucursales: number;
  malls: number;
  cuentas: number;
  problemas: number;
  /** 12 meses: [mes corto, visitas]. */
  meses: [string, number][];
  tipos: [string, number][];
  top: [string, number][];
  edad: [string, number, string][];
  /** [días desde hoy, minutos o null (todo el día), cliente, sucursal, técnico, motivo, estado]. */
  prox: [number, number | null, string, string, string, string, string | null][];
  /** [folio, fecha, cliente, sucursal, tipos, nota]. */
  probs: [string, Fecha, string, string, string[], string][];
  /** [hh:mm, quién, qué (con <b>), «yo» o «técnico»]. */
  act: [string, string, string, string][];
}

export interface PerfilAdm {
  nombre: string;
  correo: string;
  usuario: string;
  telefono: string;
  cargo: string;
  foto: string | null;
  rol: string;
  alcance: string;
  creada: Fecha;
  ingreso: FechaHora;
  dosPasos: boolean;
  avisos: { k: string; t: string; s: string; on: boolean }[];
}

/** «Mis cambios» de la campana (prototipo: ntMine). */
export interface CambioPropio {
  id: string;
  /** Texto con <b> como único marcado. */
  html: string;
  fecha: FechaHora;
  enlace: string | null;
}
