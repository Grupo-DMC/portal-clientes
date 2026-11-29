// Tipos comunes de la capa de datos. Los usan las dos implementaciones
// (demo hoy, SQL Server en la etapa de datos) y nunca dependen de React.
//
// Fechas: siempre texto en hora local de Chile, sin zona horaria.
//   Fecha      "2026-11-25"
//   FechaHora  "2026-11-25T08:45:00"
// Así el servidor y el navegador muestran lo mismo aunque estén en zonas distintas.

export type Fecha = string;
export type FechaHora = string;

/** Permisos de las cuentas del portal (prototipo: PERMS_P). */
export const PERMISOS = ["dash", "suc", "vis", "pdf", "tk", "cot", "cred", "usr", "rol"] as const;
export type Permiso = (typeof PERMISOS)[number];

/** Roles del equipo DMC que entran al panel. */
export type RolPanel = "ADMIN" | "COORDINADOR";

/** Qué sucursales ve una cuenta de cliente. */
export interface Alcance {
  t: "todo" | "regiones" | "sucursales";
  /** Regiones (t = regiones) o ids de sucursal (t = sucursales). */
  v: string[];
}

/** Quién pide los datos. Lo arma el servidor desde la sesión (lib/server/contexto.ts); nunca viene del navegador. */
export interface Contexto {
  tipo: "admin" | "cliente";
  cuentaId: string;
  nombre: string;
  correo: string;
  /** Solo admin. */
  rolPanel?: RolPanel;
  /** Cliente de la cuenta, o el que mira el admin en la vista cliente. */
  clienteId?: string;
  /** Solo cliente: rol del portal (r-adm, r-zona, r-tienda, r-local o uno propio). */
  rolId?: string;
  permisos: readonly Permiso[];
  /** Solo cliente: ids de sucursal que puede ver; null = todas las de su cliente. */
  sucursales: ReadonlySet<string> | null;
  /** El admin está viendo el portal de un cliente: todo es de solo lectura. */
  vistaCliente: boolean;
  soloLectura: boolean;
  /** Solo ADMIN: «Mostrar RUT completos» encendido en su sesión. */
  rutCompleto: boolean;
  /** Id de la sesión (para listar y cerrar sesiones). */
  sesionId: string;
}

/** Resultado de una acción: ok, o error general y por campo (para pintar bajo cada input). */
export type Resultado<T = null> =
  | { ok: true; datos: T }
  | { ok: false; error: string; campos?: Record<string, string> };

export interface Pagina<T> {
  filas: T[];
  total: number;
}

export interface RangoFechas {
  desde?: Fecha;
  hasta?: Fecha;
}

/** Persona del equipo DMC tal como se muestra (técnico, ejecutivo). */
export interface PersonaDmc {
  id: string;
  nombre: string;
}
