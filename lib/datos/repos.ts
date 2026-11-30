// Interfaces de la capa de datos, una por módulo. Las pantallas, las Server
// Actions y los Route Handlers solo conocen esto; la implementación (demo hoy,
// SQL Server mañana) se elige en lib/datos/index.ts.
//
// Reglas que cumple TODA implementación:
//   - Recibe el Contexto armado en el servidor y filtra ahí: un cliente solo ve
//     lo suyo y solo las sucursales de su alcance.
//   - Enmascara los RUT de terceros salvo ctx.rutCompleto, y oculta las
//     credenciales escritas en notas y descripciones.
//   - Con ctx.soloLectura (vista cliente) rechaza toda escritura.
//   - Las bajas son lógicas: nada se borra.
//
// Los métodos llevan el nombre de su Server Action o lectura de §6 del plan.
// Los que todavía no tienen su fase responden PendienteDeFase (ver errores.ts).
import type { Contexto, Fecha, FechaHora, Pagina, RangoFechas, Resultado } from "./contratos/comun";
import type {
  CuentaDemo,
  CuentaPortal,
  Cliente,
  ContadoresAdmin,
  ContadoresCliente,
  Cotizacion,
  Despacho,
  EstadoProblema,
  Evidencia,
  EventoAuditoria,
  Garantia,
  Mall,
  Notificacion,
  Perfil,
  Problema,
  RolPortal,
  SesionAbierta,
  SolicitudClave,
  Sucursal,
  Ticket,
  Trabajo,
  Visita,
  VisitaDetalle,
} from "./contratos/modulos";

export interface ClientesRepo {
  /** Cliente de la sesión (cabecera del portal y tarjeta de la barra lateral). */
  obtenerCliente(ctx: Contexto): Promise<Cliente | null>;
  /** Plan de garantía del cliente de la sesión; null = sin plan registrado. */
  obtenerGarantia(ctx: Contexto): Promise<Garantia | null>;
  listarClientes(ctx: Contexto): Promise<Cliente[]>;
  detalleCliente(ctx: Contexto, id: string): Promise<Cliente | null>;
  crearCliente(ctx: Contexto, datos: Record<string, unknown>): Promise<Resultado<{ id: string }>>;
  actualizarCliente(ctx: Contexto, id: string, datos: Record<string, unknown>): Promise<Resultado>;
  desactivarCliente(ctx: Contexto, id: string, opciones: { sucursales: boolean }): Promise<Resultado>;
  activarCliente(ctx: Contexto, id: string): Promise<Resultado>;
  subirLogoCliente(ctx: Contexto, id: string, imagen: { mime: string; bytes: Uint8Array }): Promise<Resultado>;
  quitarLogoCliente(ctx: Contexto, id: string): Promise<Resultado>;
}

export interface SucursalesRepo {
  listarSucursales(ctx: Contexto): Promise<Sucursal[]>;
  detalleSucursal(ctx: Contexto, id: string): Promise<Sucursal | null>;
  crearSucursal(ctx: Contexto, datos: Record<string, unknown>): Promise<Resultado<{ id: string }>>;
  actualizarSucursal(ctx: Contexto, id: string, datos: Record<string, unknown>): Promise<Resultado>;
  desactivarSucursal(ctx: Contexto, id: string): Promise<Resultado>;
  activarSucursal(ctx: Contexto, id: string): Promise<Resultado>;
}

export interface MallsRepo {
  listarMalls(ctx: Contexto): Promise<Mall[]>;
  crearMall(ctx: Contexto, datos: Record<string, unknown>): Promise<Resultado<{ id: string }>>;
  actualizarMall(ctx: Contexto, id: string, datos: Record<string, unknown>): Promise<Resultado>;
  desactivarMall(ctx: Contexto, id: string): Promise<Resultado>;
  activarMall(ctx: Contexto, id: string): Promise<Resultado>;
}

export interface FiltrosVisitas extends RangoFechas {
  estado?: string;
  region?: string;
  comuna?: string;
  /** Clave del mall (reglas/texto.ts · claveMall). */
  mall?: string;
  cliente?: string;
  tecnico?: string;
  sucursal?: string;
  q?: string;
  anio?: number;
}
export interface VisitasRepo {
  listarVisitas(ctx: Contexto, filtros?: FiltrosVisitas): Promise<Visita[]>;
  /** null si no existe o no es del cliente y del alcance de la cuenta. */
  detalleVisita(ctx: Contexto, folio: string): Promise<VisitaDetalle | null>;
  /** Fotos y videos para el cliente; [] si la visita no es suya. */
  listarEvidencia(ctx: Contexto, folio: string): Promise<Evidencia[]>;
}

export interface ProblemasRepo {
  listarProblemas(ctx: Contexto): Promise<Problema[]>;
  actualizarProblema(ctx: Contexto, id: string, cambios: { estado?: EstadoProblema; tipo?: string }): Promise<Resultado>;
  agendarVisitaProblema(ctx: Contexto, id: string): Promise<Resultado>;
}

export interface TicketsRepo {
  listarTickets(ctx: Contexto): Promise<Ticket[]>;
  crearTicket(ctx: Contexto, datos: Record<string, unknown>): Promise<Resultado<{ id: string }>>;
  confirmarSolucion(ctx: Contexto, id: string): Promise<Resultado>;
  sigueFallando(ctx: Contexto, id: string, detalle: string): Promise<Resultado>;
  crearTicketParaCliente(ctx: Contexto, datos: Record<string, unknown>): Promise<Resultado<{ id: string }>>;
  cambiarPrioridad(ctx: Contexto, id: string, prioridad: string): Promise<Resultado>;
  asignarTecnico(ctx: Contexto, id: string, tecnicoId: string): Promise<Resultado>;
  marcarEnTienda(ctx: Contexto, id: string): Promise<Resultado>;
  resolverTicket(ctx: Contexto, id: string, solucion: string): Promise<Resultado>;
  cerrarTicket(ctx: Contexto, id: string): Promise<Resultado>;
  reabrirTicket(ctx: Contexto, id: string): Promise<Resultado>;
  enviarMensajeTicket(ctx: Contexto, id: string, texto: string): Promise<Resultado>;
}

export interface TrabajosRepo {
  listarTrabajos(ctx: Contexto, rango?: RangoFechas): Promise<Trabajo[]>;
  confirmarTrabajo(ctx: Contexto, id: string): Promise<Resultado>;
  pedirOtraFecha(ctx: Contexto, id: string, pedido: { fecha: Fecha; motivo: string }): Promise<Resultado>;
  agendarTrabajo(ctx: Contexto, datos: Record<string, unknown>): Promise<Resultado<{ id: string }>>;
  marcarConfirmado(ctx: Contexto, id: string): Promise<Resultado>;
  reprogramarTrabajo(ctx: Contexto, id: string, cambios: { inicio?: FechaHora; duracion?: number; tecnico?: string; apoyo?: string | null; estado?: string }): Promise<Resultado>;
  cancelarTrabajo(ctx: Contexto, id: string): Promise<Resultado>;
}

export interface CotizacionesRepo {
  listarCotizaciones(ctx: Contexto): Promise<Cotizacion[]>;
  pedirCotizacion(ctx: Contexto, datos: { sucursal: string; que: string[]; detalle: string; cuando: string }): Promise<Resultado<{ id: string }>>;
  aprobarCotizacion(ctx: Contexto, folio: string, datos: { oc: string; horario: string }): Promise<Resultado>;
  rechazarCotizacion(ctx: Contexto, folio: string, datos: { motivo: string; comentario: string }): Promise<Resultado>;
  preguntarCotizacion(ctx: Contexto, folio: string, texto: string): Promise<Resultado>;
  crearCotizacion(ctx: Contexto, datos: Record<string, unknown>): Promise<Resultado<{ folio: string }>>;
  descartarSolicitud(ctx: Contexto, id: string): Promise<Resultado>;
  recordarCotizacion(ctx: Contexto, folio: string): Promise<Resultado>;
  extenderValidez(ctx: Contexto, folio: string, vence: Fecha): Promise<Resultado>;
  reactivarCotizacion(ctx: Contexto, folio: string): Promise<Resultado>;
  anularCotizacion(ctx: Contexto, folio: string): Promise<Resultado>;
  registrarAprobacion(ctx: Contexto, folio: string, datos: { via: string; oc: string }): Promise<Resultado>;
}

export interface DespachosRepo {
  listarDespachos(ctx: Contexto): Promise<Despacho[]>;
  confirmarRecepcion(ctx: Contexto, guia: string): Promise<Resultado>;
  reportarProblemaDespacho(ctx: Contexto, guia: string, datos: { tipo: string; detalle: string }): Promise<Resultado>;
  agendarDespacho(ctx: Contexto, guia: string, datos: { fecha: FechaHora; franja: string; transporte: string; seguimiento: string }): Promise<Resultado>;
  marcarEnRuta(ctx: Contexto, guia: string): Promise<Resultado>;
  registrarEntrega(ctx: Contexto, guia: string, datos: { nombre: string; rut: string }): Promise<Resultado>;
  resolverProblemaDespacho(ctx: Contexto, guia: string, nota: string): Promise<Resultado>;
}

export interface CuentasRepo {
  /** Login demo: busca por correo o usuario. */
  buscarParaLogin(identificador: string): Promise<CuentaDemo | null>;
  listarCuentasDemo(): Promise<CuentaDemo[]>;
  /** Datos de la cuenta para armar el Contexto (rol, alcance, permisos). */
  cuentaDeSesion(cuentaId: string): Promise<{ cuenta: CuentaDemo; clienteId: string | null; rolId: string | null; alcance: CuentaPortal["alcance"] | null; permisos: string[]; estado: string } | null>;
  /** Sucursales que ve un alcance dentro de su cliente (null = todas). */
  sucursalesDeAlcance(clienteId: string, alcance: CuentaPortal["alcance"]): Promise<string[] | null>;
  listarCuentas(ctx: Contexto): Promise<CuentaPortal[]>;
  listarRoles(ctx: Contexto): Promise<RolPortal[]>;
  listarSolicitudesClave(ctx: Contexto): Promise<SolicitudClave[]>;
  crearCuenta(ctx: Contexto, datos: Record<string, unknown>): Promise<Resultado<{ id: string; claveTemporal?: string }>>;
  actualizarCuenta(ctx: Contexto, id: string, cambios: Record<string, unknown>): Promise<Resultado>;
  enviarEnlaceClave(ctx: Contexto, id: string): Promise<Resultado>;
  /** Devuelve la clave temporal UNA vez; se guarda solo su hash. */
  generarClaveTemporal(ctx: Contexto, id: string): Promise<Resultado<{ clave: string }>>;
  suspenderCuenta(ctx: Contexto, id: string): Promise<Resultado>;
  reactivarCuenta(ctx: Contexto, id: string): Promise<Resultado>;
  eliminarCuenta(ctx: Contexto, id: string): Promise<Resultado>;
  guardarRol(ctx: Contexto, rol: RolPortal): Promise<Resultado<{ id: string }>>;
  eliminarRol(ctx: Contexto, id: string): Promise<Resultado>;
  restaurarPermisosDmc(ctx: Contexto, id: string): Promise<Resultado>;
  /** «¿Olvidaste tu contraseña?»: crea un enlace de un solo uso. Responde igual exista o no la cuenta. */
  pedirRestablecer(correo: string): Promise<{ token: string | null }>;
  /** Consume el enlace (una sola vez) y fija la contraseña nueva. */
  restablecerClave(token: string, nueva: string): Promise<Resultado>;
  tokenVigente(token: string): Promise<boolean>;
}

export interface NotificacionesRepo {
  listarNotificaciones(ctx: Contexto): Promise<Notificacion[]>;
  noLeidas(ctx: Contexto): Promise<number>;
  marcarLeida(ctx: Contexto, id: string): Promise<Resultado>;
  marcarTodasLeidas(ctx: Contexto): Promise<Resultado>;
  guardarPreferencias(ctx: Contexto, preferencias: Record<string, unknown>): Promise<Resultado>;
}

export interface PerfilRepo {
  obtenerPerfil(ctx: Contexto): Promise<Perfil>;
  actualizarPerfil(ctx: Contexto, datos: { nombre: string; correo: string; telefono: string; cargo?: string }): Promise<Resultado>;
  subirFoto(ctx: Contexto, imagen: { mime: string; bytes: Uint8Array }): Promise<Resultado>;
  quitarFoto(ctx: Contexto): Promise<Resultado>;
  guardarAvisosCorreo(ctx: Contexto, avisos: Record<string, boolean>): Promise<Resultado>;
  cambiarContrasena(ctx: Contexto, actual: string, nueva: string): Promise<Resultado>;
}

export interface SesionesRepo {
  crearSesion(cuentaId: string, dispositivo: string): Promise<string>;
  sesionVigente(sesionId: string): Promise<boolean>;
  listarSesiones(ctx: Contexto): Promise<SesionAbierta[]>;
  cerrarSesion(ctx: Contexto, id: string): Promise<Resultado>;
  cerrarOtrasSesiones(ctx: Contexto): Promise<Resultado<{ cerradas: number }>>;
  revocar(sesionId: string): Promise<void>;
}

export interface AuditoriaRepo {
  registrar(evento: Omit<EventoAuditoria, "fecha">): Promise<void>;
  listar(ctx: Contexto, filtro?: { accion?: string }): Promise<Pagina<EventoAuditoria>>;
}

/** Contadores de la barra lateral (los arma la implementación con sus propios datos). */
export interface NavegacionRepo {
  contadoresCliente(ctx: Contexto): Promise<ContadoresCliente>;
  contadoresAdmin(ctx: Contexto): Promise<ContadoresAdmin>;
}

/** Solo la implementación demo: «Reiniciar datos demo». */
export interface DemoRepo {
  reiniciar(): Promise<void>;
}

export interface Repos {
  clientes: ClientesRepo;
  sucursales: SucursalesRepo;
  malls: MallsRepo;
  visitas: VisitasRepo;
  problemas: ProblemasRepo;
  tickets: TicketsRepo;
  trabajos: TrabajosRepo;
  cotizaciones: CotizacionesRepo;
  despachos: DespachosRepo;
  cuentas: CuentasRepo;
  notificaciones: NotificacionesRepo;
  perfil: PerfilRepo;
  sesiones: SesionesRepo;
  auditoria: AuditoriaRepo;
  navegacion: NavegacionRepo;
  /** null fuera del modo demo. */
  demo: DemoRepo | null;
}
