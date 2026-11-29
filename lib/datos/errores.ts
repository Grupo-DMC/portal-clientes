// Errores de la capa de datos.

/** Método cuya pantalla todavía no tiene su fase (etapa demo, plan §0.5). */
export class PendienteDeFase extends Error {
  constructor(metodo: string, fase: number) {
    super(`«${metodo}» llega en la fase ${fase}.`);
    this.name = "PendienteDeFase";
  }
}

/** La cuenta no tiene permiso, o el dato no es de su cliente o de su alcance. */
export class SinPermiso extends Error {
  constructor(mensaje = "No tienes permiso para esto.") {
    super(mensaje);
    this.name = "SinPermiso";
  }
}

/** Vista cliente del admin: las escrituras se bloquean en el servidor. */
export class SoloLectura extends Error {
  constructor() {
    super("Estás viendo el portal como administrador: no se puede modificar nada.");
    this.name = "SoloLectura";
  }
}

/** Helper para los métodos pendientes del demo. */
export function pendiente(metodo: string, fase: number): never {
  throw new PendienteDeFase(metodo, fase);
}
