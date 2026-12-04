// Lo que las pantallas de Tickets y Trabajos planificados de la administración
// necesitan de clientes y sucursales (solo los campos que pintan). Funciones
// puras: la página las usa en el servidor.
import { nombreLocal } from "@/lib/datos/reglas/texto";
import type { DatosAdmin } from "../comun";

export interface ClienteMini {
  id: string;
  nombre: string;
  logo: string | null;
  /** Activo y no de prueba: se le puede crear un ticket o agendar un trabajo. */
  elegible: boolean;
}

export interface TiendaMini {
  id: string;
  clienteId: string;
  /** Nombre del local, sin la marca. */
  nombre: string;
  comuna: string;
  region: string;
  activa: boolean;
}

export function datosMini(d: DatosAdmin): { clientes: ClienteMini[]; tiendas: TiendaMini[] } {
  const marcas = new Map(d.clientes.map((c) => [c.id, c.marcas]));
  const conTienda = new Set(d.sucursales.filter((s) => s.estado !== "inactiva").map((s) => s.clienteId));
  return {
    clientes: d.clientes
      .map((c) => ({ id: c.id, nombre: c.nombre, logo: c.logo, elegible: c.estado === "activo" && !c.prueba && conTienda.has(c.id) }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, "es")),
    tiendas: d.sucursales
      .map((s) => ({ id: s.id, clienteId: s.clienteId, nombre: nombreLocal(s.nombre, marcas.get(s.clienteId) ?? []), comuna: s.comuna, region: s.region, activa: s.estado !== "inactiva" }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, "es")),
  };
}
