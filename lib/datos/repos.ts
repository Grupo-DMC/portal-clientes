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
import type { Contexto, Fecha, FechaHora, Pagina, PersonaDmc, RangoFechas, Resultado } from "./contratos/comun";
import type {
  CambioPropio,
  CatalogoComercial,
  ClienteAdm,
  CuentaDemo,
  CuentaPortal,
  Cliente,
  ContadoresAdmin,
  ContadoresCliente,
  Cotizacion,
  DashboardAdm,
  Despacho,
  EstadoProblema,
  Evidencia,
  EventoAuditoria,
  FranjaDespacho,
  Garantia,
  OrigenTrabajo,
  MallAdm,
  BandejaNotif,
  PreferenciasNotif,
  Perfil,
  PerfilAdm,
  PrioridadTicket,
  Problema,
  RolPortal,
  SesionAbierta,
  SolicitudClave,
  SolicitudClaveAdm,
  Sucursal,
  SucursalAdm,
  Ticket,
  Trabajo,
  TransporteDespacho,
  ViaAprobacion,
  Visita,
  VisitaDetalle,
} from "./contratos/modulos";

export interface ClientesRepo {
  /** Cliente de la sesión (cabecera del portal y tarjeta de la barra lateral). */
  obtenerCliente(ctx: Contexto): Promise<Cliente | null>;
  /** Plan de garantía del cliente de la sesión; null = sin plan registrado. */
  obtenerGarantia(ctx: Contexto): Promise<Garantia | null>;
  crearCliente(ctx: Contexto, datos: DatosCliente): Promise<Resultado<{ id: string }>>;
  actualizarCliente(ctx: Contexto, id: string, datos: DatosCliente): Promise<Resultado>;
  /** Con `sucursales`, desactiva también las activas (vuelven al activarlo). Devuelve cuántas cambiaron. */
  desactivarCliente(ctx: Contexto, id: string, opciones: { sucursales: boolean }): Promise<Resultado<{ sucursales: number }>>;
  activarCliente(ctx: Contexto, id: string): Promise<Resultado<{ sucursales: number }>>;
  /** Logo ya ajustado a 256 px en el navegador (PNG) o SVG. */
  subirLogoCliente(ctx: Contexto, id: string, imagen: { mime: string; bytes: Uint8Array }): Promise<Resultado>;
  quitarLogoCliente(ctx: Contexto, id: string): Promise<Resultado>;
}

export interface SucursalesRepo {
  listarSucursales(ctx: Contexto): Promise<Sucursal[]>;
  detalleSucursal(ctx: Contexto, id: string): Promise<Sucursal | null>;
  crearSucursal(ctx: Contexto, datos: DatosSucursal): Promise<Resultado<{ id: string }>>;
  actualizarSucursal(ctx: Contexto, id: string, datos: DatosSucursal): Promise<Resultado>;
  desactivarSucursal(ctx: Contexto, id: string): Promise<Resultado>;
  /** `aviso` cuando su cliente sigue inactivo. */
  activarSucursal(ctx: Contexto, id: string): Promise<Resultado<{ aviso?: string }>>;
}

export interface MallsRepo {
  listarMalls(ctx: Contexto): Promise<MallAdm[]>;
  crearMall(ctx: Contexto, datos: DatosMall): Promise<Resultado<{ id: string }>>;
  actualizarMall(ctx: Contexto, id: string, datos: DatosMall): Promise<Resultado>;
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

/** Visitas de la administración (todos los clientes). Solo admin, fuera de la vista cliente. */
export interface VisitasAdmRepo {
  // API: GET /admin/visitas  (todas, con problemas y sus notas; RUT enmascarado, credenciales ocultas)
  listarVisitasAdm(ctx: Contexto, filtros?: FiltrosVisitas): Promise<Visita[]>;
  // API: GET /admin/visitas/{folio}  (null si no existe)
  detalleVisitaAdm(ctx: Contexto, folio: string): Promise<VisitaDetalle | null>;
  // API: POST /admin/visitas/{folio}/firma/rut  («Mostrar RUT completo»: queda en la auditoría)
  rutFirmaCompleto(ctx: Contexto, folio: string): Promise<Resultado<{ rut: string }>>;
}

/** Solo admin. */
export interface ProblemasRepo {
  // API: GET /admin/problemas  (todos, abiertos y resueltos)
  listarProblemas(ctx: Contexto): Promise<Problema[]>;
  // API: GET /admin/catalogos/problemas  (nombres de tipo, para el filtro y el editor)
  listarTiposProblema(ctx: Contexto): Promise<string[]>;
  // API: PATCH /admin/problemas/{id} {estado, tipo}  (deja la línea en la bitácora; `cambios: false` = «Sin cambios»)
  actualizarProblema(ctx: Contexto, id: string, cambios: { estado?: EstadoProblema; tipo?: string }): Promise<Resultado<{ cambios: boolean }>>;
  // API: POST /admin/problemas/{id}/agendar  (visita programada a 2 días con el técnico que lo registró)
  agendarVisitaProblema(ctx: Contexto, id: string): Promise<Resultado<{ folio: string; fecha: Fecha }>>;
}

export interface TicketsRepo {
  // API: GET /portal/tickets | GET /admin/tickets  (el admin fuera de la vista cliente recibe los de todos)
  listarTickets(ctx: Contexto): Promise<Ticket[]>;
  // API: GET /portal/contactos | GET /admin/clientes/{id}/contactos
  /** Contacto sugerido por tienda (su jefe de tienda activo). `clienteId` solo lo manda el admin; el cliente usa el de su sesión. */
  contactosSugeridos(ctx: Contexto, clienteId?: string): Promise<Record<string, { nombre: string; telefono: string }>>;
  // API: POST /portal/tickets
  crearTicket(ctx: Contexto, datos: DatosTicket): Promise<Resultado<{ id: string }>>;
  // API: POST /portal/tickets/{id}/confirmar
  confirmarSolucion(ctx: Contexto, id: string): Promise<Resultado>;
  // API: POST /portal/tickets/{id}/sigue-fallando {detalle}
  sigueFallando(ctx: Contexto, id: string, detalle: string): Promise<Resultado>;
  // ── Solo admin ──
  // API: POST /admin/tickets  (con `tecnico` nace asignado; si no, ingresado)
  crearTicketParaCliente(ctx: Contexto, datos: DatosTicketAdm): Promise<Resultado<{ id: string }>>;
  // API: PATCH /admin/tickets/{id} {prioridad}
  cambiarPrioridad(ctx: Contexto, id: string, prioridad: PrioridadTicket): Promise<Resultado>;
  // API: POST /admin/tickets/{id}/asignar {tecnico}  (asigna o reasigna)
  asignarTecnico(ctx: Contexto, id: string, tecnicoId: string): Promise<Resultado>;
  // API: POST /admin/tickets/{id}/en-tienda
  marcarEnTienda(ctx: Contexto, id: string): Promise<Resultado>;
  // API: POST /admin/tickets/{id}/resolver {solucion}  (mínimo 10 caracteres)
  resolverTicket(ctx: Contexto, id: string, solucion: string): Promise<Resultado>;
  // API: POST /admin/tickets/{id}/cerrar
  cerrarTicket(ctx: Contexto, id: string): Promise<Resultado>;
  // API: POST /admin/tickets/{id}/reabrir  (vuelve a «en visita», o «ingresado» si no tiene técnico)
  reabrirTicket(ctx: Contexto, id: string): Promise<Resultado>;
  // API: POST /admin/tickets/{id}/mensajes {texto}
  enviarMensajeTicket(ctx: Contexto, id: string, texto: string): Promise<Resultado>;
}

export interface DatosTicket {
  sucursal: string;
  tipos: string[];
  prioridad: PrioridadTicket;
  descripcion: string;
  contacto: string;
  /** 9 dígitos, sin +56. */
  telefono: string;
  adjuntos: number;
}

/** «+ Nuevo ticket» del admin. */
export interface DatosTicketAdm extends DatosTicket {
  clienteId: string;
  /** «Asignar ahora a»: id de técnico; null o ausente = queda ingresado. */
  tecnico?: string | null;
}

/** Cuenta nueva desde Credenciales de locales. */
export interface DatosCuenta {
  rol: string;
  /** Rol de una tienda: la tienda; de varias: las regiones. */
  tienda?: string;
  regiones?: string[];
  usuario?: string;
  nombre?: string;
  correo: string;
  telefono?: string;
  entrega: "inv" | "tmp";
}

/** Cambios a una cuenta (un bloque a la vez, como el panel). */
export type CambiosCuenta =
  | { rol: string }
  | { alcance: { t: "todo" | "regiones" | "sucursales"; v: string[] } }
  | { datos: { nombre?: string; usuario?: string; correo: string; telefono: string } };

/** «+ Agendar trabajo» del admin. */
export interface DatosTrabajoAdm {
  clienteId: string;
  sucursalId: string;
  origen: OrigenTrabajo;
  /** Origen «cot»: folio COT-AAAA-NNNN. */
  folio?: string;
  /** Origen «tk»: ticket vigente de la tienda. */
  ticketId?: string;
  titulo: string;
  tareas: string[];
  inicio: FechaHora;
  /** Minutos (30 a 480). */
  duracion: number;
  tecnico: string;
  apoyo: string | null;
  /** «conf» = ya está coordinado con el cliente. */
  estado: "prop" | "conf";
}

/** «Guardar» / «Proponer fecha» del panel de un trabajo. */
export interface CambiosTrabajo {
  fecha: Fecha;
  /** «HH:MM» (07:00 a 19:00, cada 30 minutos). */
  hora: string;
  /** Minutos (30 a 480). */
  duracion: number;
  tecnico: string;
  apoyo: string | null;
  /** «Ya lo coordiné con el cliente»: si cambia la fecha queda confirmada en vez de propuesta. */
  coordinado: boolean;
}

export interface TrabajosRepo {
  // API: GET /portal/trabajos | GET /admin/trabajos
  listarTrabajos(ctx: Contexto, rango?: RangoFechas): Promise<Trabajo[]>;
  // API: POST /portal/trabajos/{id}/confirmar
  confirmarTrabajo(ctx: Contexto, id: string): Promise<Resultado>;
  // API: POST /portal/trabajos/{id}/otra-fecha {fecha, motivo}
  pedirOtraFecha(ctx: Contexto, id: string, pedido: { fecha: Fecha; motivo: string }): Promise<Resultado>;
  // ── Solo admin ──
  // API: POST /admin/trabajos
  agendarTrabajo(ctx: Contexto, datos: DatosTrabajoAdm): Promise<Resultado<{ id: string }>>;
  // API: POST /admin/trabajos/{id}/confirmado  (el cliente confirmó por otra vía)
  marcarConfirmado(ctx: Contexto, id: string): Promise<Resultado>;
  // API: PATCH /admin/trabajos/{id}  (`aviso`: texto para la persona, p. ej. «Sin cambios»)
  reprogramarTrabajo(ctx: Contexto, id: string, cambios: CambiosTrabajo): Promise<Resultado<{ aviso: string }>>;
  // API: DELETE /admin/trabajos/{id}  (baja lógica)
  cancelarTrabajo(ctx: Contexto, id: string): Promise<Resultado>;
}

/** «Nueva cotización» / «Cotizar solicitud» del admin. Descripción y precio salen del catálogo en el servidor. */
export interface DatosCotizacionAdm {
  clienteId: string;
  sucursalId: string;
  /** Folio de la solicitud que responde: se cierra al emitir. */
  solicitudId?: string;
  titulo: string;
  /** Correo del ejecutivo (catalogoComercial). */
  ejecutivo: string;
  /** `descuento` en % (0 a 50). */
  items: { codigo: string; cantidad: number; descuento: number }[];
  validezDias: 15 | 30;
  observaciones: string;
}

export interface DatosAgendaDespacho {
  fecha: Fecha;
  franja: FranjaDespacho;
  transporte: TransporteDespacho;
  /** N° de seguimiento (obligatorio con Starken: 6 a 20 dígitos); "" si no aplica. */
  seguimiento: string;
}

export interface CotizacionesRepo {
  // API: GET /portal/cotizaciones | GET /admin/cotizaciones  (incluye las solicitudes, estado «sol»)
  listarCotizaciones(ctx: Contexto): Promise<Cotizacion[]>;
  // API: POST /portal/cotizaciones/solicitudes
  pedirCotizacion(ctx: Contexto, datos: { sucursal: string; que: string[]; detalle: string; cuando: string }): Promise<Resultado<{ id: string }>>;
  // API: POST /portal/cotizaciones/{folio}/aprobar
  aprobarCotizacion(ctx: Contexto, folio: string, datos: { oc: string; horario: string }): Promise<Resultado>;
  // API: POST /portal/cotizaciones/{folio}/rechazar
  rechazarCotizacion(ctx: Contexto, folio: string, datos: { motivo: string; comentario: string }): Promise<Resultado>;
  // API: POST /portal/cotizaciones/{folio}/preguntas
  preguntarCotizacion(ctx: Contexto, folio: string, texto: string): Promise<Resultado>;
  // ── Solo admin ──
  // API: POST /admin/cotizaciones {cliente, sucursal, titulo, ejecutivo, items, validez, observaciones, solicitud}
  crearCotizacion(ctx: Contexto, datos: DatosCotizacionAdm): Promise<Resultado<{ folio: string }>>;
  // API: DELETE /admin/cotizaciones/solicitudes/{folio}
  descartarSolicitud(ctx: Contexto, folio: string): Promise<Resultado>;
  // API: POST /admin/cotizaciones/{folio}/recordar
  recordarCotizacion(ctx: Contexto, folio: string): Promise<Resultado>;
  // API: POST /admin/cotizaciones/{folio}/extender  (+15 días desde el mayor entre vencimiento y hoy; lo calcula el servidor)
  extenderValidez(ctx: Contexto, folio: string): Promise<Resultado<{ vence: Fecha }>>;
  // API: POST /admin/cotizaciones/{folio}/reactivar  (vencida: pendiente por 15 días)
  reactivarCotizacion(ctx: Contexto, folio: string): Promise<Resultado<{ vence: Fecha }>>;
  // API: POST /admin/cotizaciones/{folio}/anular
  anularCotizacion(ctx: Contexto, folio: string): Promise<Resultado>;
  // API: POST /admin/cotizaciones/{folio}/aprobar {via, oc}  (`despacho`: guía creada si hay productos)
  registrarAprobacion(ctx: Contexto, folio: string, datos: { via: ViaAprobacion; oc: string }): Promise<Resultado<{ despacho: string | null }>>;
}

export interface DespachosRepo {
  // API: GET /portal/despachos | GET /admin/despachos
  listarDespachos(ctx: Contexto): Promise<Despacho[]>;
  // API: POST /portal/despachos/{guia}/conforme
  confirmarRecepcion(ctx: Contexto, guia: string): Promise<Resultado>;
  // API: POST /portal/despachos/{guia}/problema
  reportarProblemaDespacho(ctx: Contexto, guia: string, datos: { tipo: string; detalle: string }): Promise<Resultado>;
  // ── Solo admin ──
  // API: PATCH /admin/despachos/{guia} {fecha, franja, transporte, seguimiento}  (agendar o reagendar)
  agendarDespacho(ctx: Contexto, guia: string, datos: DatosAgendaDespacho): Promise<Resultado<{ reagendado: boolean }>>;
  // API: POST /admin/despachos/{guia}/en-ruta
  marcarEnRuta(ctx: Contexto, guia: string): Promise<Resultado>;
  // API: POST /admin/despachos/{guia}/entregado {nombre, rut}  (se guarda el RUT y se devuelve solo enmascarado)
  registrarEntrega(ctx: Contexto, guia: string, datos: { nombre: string; rut: string }): Promise<Resultado>;
  // API: POST /admin/despachos/{guia}/resolver {nota}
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
  crearCuenta(ctx: Contexto, datos: DatosCuenta): Promise<Resultado<{ id: string; claveTemporal?: string }>>;
  actualizarCuenta(ctx: Contexto, id: string, cambios: CambiosCuenta): Promise<Resultado<{ aviso?: string }>>;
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

/**
 * Campana. El modo sale del contexto: el admin fuera de la vista cliente ve los
 * avisos de la administración; el cliente (y el admin en la vista cliente), los
 * de su empresa. Cada modo tiene su lista, sus leídos y sus preferencias.
 */
export interface NotificacionesRepo {
  bandeja(ctx: Contexto): Promise<BandejaNotif>;
  noLeidas(ctx: Contexto): Promise<number>;
  marcarLeida(ctx: Contexto, id: string): Promise<Resultado>;
  marcarTodasLeidas(ctx: Contexto): Promise<Resultado>;
  guardarPreferencias(ctx: Contexto, preferencias: PreferenciasNotif): Promise<Resultado>;
  /** «Mis cambios»: lo que hizo la cuenta. Nace leído y nunca suma al número. `html` con <b> como único marcado y los nombres ya escapados. */
  registrarCambio(ctx: Contexto, html: string, enlace: string | null): Promise<void>;
}

export interface PerfilRepo {
  obtenerPerfil(ctx: Contexto): Promise<Perfil>;
  actualizarPerfil(ctx: Contexto, datos: { nombre: string; correo: string; telefono: string; cargo?: string }): Promise<Resultado>;
  /** Foto ya recortada a 256 px en el navegador. */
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

// ── Administración ──────────────────────────────────────────────────────────
export interface DatosCliente {
  razonSocial: string;
  rut: string;
  nombre: string;
  /** Vacío = el nombre fantasía como única marca. */
  marcas: string[];
  planCalibracion: boolean | null;
  garantiaMeses: number | null;
  estado: "activo" | "inactivo";
  notas: string;
  /** Logo como data URL (PNG de 256 px o SVG); null = sin logo; undefined = no cambia. */
  logo?: string | null;
}

export interface DatosSucursal {
  clienteId: string;
  marca: string;
  /** null = a la calle. */
  mallId: string | null;
  nombre: string;
  direccion: string;
  comuna: string;
  region: string;
  codigo: string;
  /** 9 dígitos o "". */
  telefono: string;
  instalacion: Fecha | null;
  remota: boolean | null;
  garantiaMeses: number | null;
  planPropio: boolean | null;
  estado: "activa" | "observaciones" | "inactiva";
  notas: string;
}

export interface DatosMall {
  nombre: string;
  direccion: string;
  comuna: string;
  region: string;
  estado: "activo" | "inactivo";
}

/** Cuenta nueva creada por el admin (para cualquier cliente). */
export interface DatosCuentaAdm {
  clienteId: string;
  nombre: string;
  correo: string;
  telefono: string;
  rol: string;
  alcance: { t: "todo" | "regiones" | "sucursales"; v: string[] };
  entrega: "inv" | "tmp";
}

/** Lecturas y acciones propias de la vista de administración (todos los clientes). Solo admin, fuera de la vista cliente. */
export interface PanelRepo {
  dashboard(ctx: Contexto): Promise<DashboardAdm>;
  listarClientes(ctx: Contexto): Promise<ClienteAdm[]>;
  listarSucursales(ctx: Contexto): Promise<SucursalAdm[]>;
  /** Comunas conocidas y su región (formularios y filtros). */
  comunas(ctx: Contexto): Promise<Record<string, string>>;
  regiones(ctx: Contexto): Promise<string[]>;
  listarCuentas(ctx: Contexto): Promise<CuentaPortal[]>;
  listarRoles(ctx: Contexto): Promise<RolPortal[]>;
  listarSolicitudes(ctx: Contexto): Promise<SolicitudClaveAdm[]>;
  crearCuenta(ctx: Contexto, datos: DatosCuentaAdm): Promise<Resultado<{ id: string; claveTemporal?: string }>>;
  actualizarCuenta(ctx: Contexto, id: string, cambios: CambiosCuenta): Promise<Resultado<{ aviso?: string }>>;
  /** Reenvía la invitación (si no la activó) o manda un enlace para crear una contraseña nueva. */
  enviarEnlaceClave(ctx: Contexto, id: string): Promise<Resultado<{ invitacion: boolean }>>;
  generarClaveTemporal(ctx: Contexto, id: string): Promise<Resultado<{ clave: string }>>;
  suspenderCuenta(ctx: Contexto, id: string): Promise<Resultado>;
  reactivarCuenta(ctx: Contexto, id: string): Promise<Resultado>;
  eliminarCuenta(ctx: Contexto, id: string): Promise<Resultado>;
  atenderSolicitud(ctx: Contexto, id: string, como: "enlace" | "temporal" | "descartar"): Promise<Resultado<{ clave?: string }>>;
  perfil(ctx: Contexto): Promise<PerfilAdm>;
  guardarPerfil(ctx: Contexto, datos: { nombre: string; correo: string; telefono: string; cargo: string }): Promise<Resultado>;
  guardarAviso(ctx: Contexto, clave: string, activo: boolean): Promise<Resultado>;
  dosPasos(ctx: Contexto, activa: boolean): Promise<Resultado>;
  /** «Mis cambios» de la campana, lo más nuevo primero. */
  misCambios(ctx: Contexto): Promise<CambioPropio[]>;
  registrarCambio(ctx: Contexto, html: string, enlace: string | null): Promise<void>;
}

/**
 * Lecturas de la administración que usan las pantallas de operación. Van en una
 * interfaz aparte (se suman en ReposApp) y las implementa cada módulo.
 */
export interface PanelOperacionRepo {
  // API: GET /admin/catalogos/tecnicos  (activos, por nombre)
  tecnicos(ctx: Contexto): Promise<PersonaDmc[]>;
  // API: GET /admin/catalogos/comercial  (productos con precio neto y ejecutivos)
  catalogoComercial(ctx: Contexto): Promise<CatalogoComercial>;
  // API: GET /admin/clientes/{id}/cuentas
  listarCuentasCliente(ctx: Contexto, clienteId: string): Promise<CuentaPortal[]>;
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
  panel: PanelRepo;
  /** null fuera del modo demo. */
  demo: DemoRepo | null;
}

// Partes de administración de los repos que comparten interfaz con el portal.
export type TicketsAdmRepo = Pick<TicketsRepo, "crearTicketParaCliente" | "cambiarPrioridad" | "asignarTecnico" | "marcarEnTienda" | "resolverTicket" | "cerrarTicket" | "reabrirTicket" | "enviarMensajeTicket">;
export type TrabajosAdmRepo = Pick<TrabajosRepo, "agendarTrabajo" | "marcarConfirmado" | "reprogramarTrabajo" | "cancelarTrabajo">;
export type CotizacionesAdmRepo = Pick<CotizacionesRepo, "crearCotizacion" | "descartarSolicitud" | "recordarCotizacion" | "extenderValidez" | "reactivarCotizacion" | "anularCotizacion" | "registrarAprobacion">;
export type DespachosAdmRepo = Pick<DespachosRepo, "agendarDespacho" | "marcarEnRuta" | "registrarEntrega" | "resolverProblemaDespacho">;

/** Lo que entrega getRepos(): la base más lo propio de la administración. */
export interface ReposApp extends Repos {
  visitas: VisitasRepo & VisitasAdmRepo;
  panel: PanelRepo & PanelOperacionRepo;
}
