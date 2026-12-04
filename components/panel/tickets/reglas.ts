// Validaciones de los formularios de tickets de la administración (prototipo:
// atNuevo y atAcciones). Las usan la pantalla y las Server Actions: los mismos
// textos en los dos lados.
import type { DatosTicketAdm } from "@/lib/datos/repos";
import { telDigitos } from "@/lib/datos/reglas/texto";

export const MIN_SOLUCION = 10;
export const MIN_MENSAJE = 3;
export const ERR_TECNICO = "Elige un técnico.";
export const ERR_SOLUCION = `Cuenta qué se hizo (mínimo ${MIN_SOLUCION} caracteres).`;
export const ERR_MENSAJE = "Escribe el mensaje.";

/** Errores por campo de «+ Nuevo ticket»; objeto vacío = se puede crear. */
export function validarTicketAdm(x: DatosTicketAdm): Record<string, string> {
  const e: Record<string, string> = {};
  if (!x.clienteId) e.cliente = "Elige el cliente.";
  else if (!x.sucursal) e.sucursal = "Elige la tienda.";
  if (!x.tipos.length) e.tipos = "Marca al menos un tipo de falla.";
  if (x.descripcion.trim().length < 10) e.descripcion = "Describe la falla (mínimo 10 caracteres).";
  if (x.contacto.trim().length < 3) e.contacto = "Escribe quién recibe al técnico.";
  if (!/^\d{9}$/.test(telDigitos(x.telefono))) e.telefono = "Debe tener 9 dígitos, por ejemplo 9 1234 5678.";
  return e;
}
