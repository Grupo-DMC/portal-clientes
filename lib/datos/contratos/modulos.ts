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
  problemas: { tipo: string; estado: string }[];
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
  sucursalId: string;
  tipo: string;
  componente: string;
  cantidad: number;
  nota: string;
  folio: string;
  fecha: Fecha;
  resueltoEn: Fecha | null;
  estado: EstadoProblema;
  tecnico: PersonaDmc;
  bitacora: { fecha: Fecha; quien: string; texto: string }[];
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
  pedido: { fecha: Fecha; motivo: string } | null;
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
  franja: string;
  transporte: string;
  seguimiento: string;
  /** Quien recibió: RUT enmascarado salvo con «Mostrar RUT completos». */
  recibio: { nombre: string; rut: string } | null;
  conforme: boolean | null;
  problema: { tipo: string; detalle: string; resuelto: FechaHora | null; nota: string } | null;
  items: ItemCotizacion[];
}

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
}
export interface RolPortal {
  id: string;
  nombre: string;
  descripcion: string;
  alcance: "todo" | "varias" | "una" | "libre";
  permisos: Permiso[];
  /** Rol base de DMC (no se elimina; el cliente puede ajustarlo). */
  base: boolean;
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
  leida: boolean;
  enlace: string | null;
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
export type AccionAuditada = "VISTA_CLIENTE_ENTRAR" | "VISTA_CLIENTE_SALIR" | "RUT_COMPLETO_MOSTRAR" | "DEMO_REINICIAR" | "LOGIN" | "LOGOUT";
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
