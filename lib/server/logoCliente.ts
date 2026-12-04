import "server-only";
import sql from "mssql";
import { AMBITO_ADMIN, consultar, ejecutar, type Ambito } from "@/lib/data/contexto";

// Logo de cada cliente: clientes.cliente_logo (sql/migracion-001-logo-del-cliente.sql).
//
// Todo pasa por lib/data/contexto.ts (el ámbito se fija en la base y el Row-Level
// Security de la migración 011/013 filtra):
//   - escribir: SOLO el panel (ámbito admin, equipo DMC verificado);
//   - leer: el panel (ámbito admin, cualquier cliente) o el portal (ámbito del
//     cliente de la sesión, solo el suyo).
//
// La tabla acepta solo PNG o WebP de hasta 512 KB (CHECK de la migración 001): toda
// imagen que llega (PNG, JPG, WEBP o SVG) se convierte aquí a WebP cuadrado de 256 px.

export class LogoNoDisponible extends Error {
  constructor() {
    super("Falta crear clientes.cliente_logo (sql/migracion-001-logo-del-cliente.sql).");
    this.name = "LogoNoDisponible";
  }
}

/** Lado del logo guardado, en px. */
export const LADO_LOGO = 256;
/** Tope de la columna (CHECK ck_cliente_logo_bytes). */
const MAX_BYTES = 512 * 1024;
/** Tope de lo que se acepta subir, antes de convertir. */
export const MAX_SUBIDA = 3 * 1024 * 1024;

/** 208 = «Invalid object name» (la tabla no existe); 229/230 = sin permiso. */
function traducir(err: unknown): never {
  const n = (err as { number?: number })?.number;
  if (n === 208 || n === 229 || n === 230) throw new LogoNoDisponible();
  throw err;
}

const dataUrl = (mime: string, bytes: Buffer | Uint8Array) => `data:${mime};base64,${Buffer.from(bytes).toString("base64")}`;

/** Logo de un cliente como data URL (lo pinta el <img> sin otra ruta), o null. */
export async function logoDe(ambito: Ambito, clienteId: number): Promise<string | null> {
  try {
    const [f] = await consultar<{ mime: string; contenido: Buffer }>(ambito, `SELECT mime, contenido FROM clientes.cliente_logo WHERE cliente_id = @id`, [["id", sql.BigInt, clienteId]]);
    return f?.contenido ? dataUrl(f.mime, f.contenido) : null;
  } catch (err) {
    return traducir(err);
  }
}

/** Todos los logos guardados (lista del panel), por id de cliente. Solo admin. */
export async function logosDelPanel(): Promise<Map<string, string>> {
  try {
    const filas = await consultar<{ id: string; mime: string; contenido: Buffer }>(AMBITO_ADMIN, `SELECT cliente_id AS id, mime, contenido FROM clientes.cliente_logo`);
    return new Map(filas.filter((f) => f.contenido).map((f) => [String(f.id), dataUrl(f.mime, f.contenido)]));
  } catch (err) {
    return traducir(err);
  }
}

/** Guarda o reemplaza el logo (ya convertido con prepararLogo). Solo admin. */
export async function guardarLogo(clienteId: number, webp: Buffer, usuarioId: number | null): Promise<void> {
  try {
    await ejecutar(
      AMBITO_ADMIN,
      `UPDATE clientes.cliente_logo SET mime = 'image/webp', contenido = @bytes, actualizado_en = SYSDATETIME(), actualizado_por = @usuario WHERE cliente_id = @id;
       IF @@ROWCOUNT = 0
         INSERT INTO clientes.cliente_logo (cliente_id, mime, contenido, actualizado_por) VALUES (@id, 'image/webp', @bytes, @usuario);`,
      [["id", sql.BigInt, clienteId], ["bytes", sql.VarBinary(sql.MAX), webp], ["usuario", sql.BigInt, usuarioId]]
    );
  } catch (err) {
    traducir(err);
  }
}

/** Quita el logo. Devuelve si había uno. Solo admin. */
export async function quitarLogo(clienteId: number): Promise<boolean> {
  try {
    const r = await ejecutar(AMBITO_ADMIN, `DELETE FROM clientes.cliente_logo WHERE cliente_id = @id`, [["id", sql.BigInt, clienteId]]);
    return r.filas > 0;
  } catch (err) {
    return traducir(err);
  }
}

/** ¿Qué es la imagen, según sus bytes (no según lo que dice el navegador)? */
function tipoReal(b: Uint8Array): "jpg" | "png" | "webp" | "svg" | null {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  if (String.fromCharCode(...b.subarray(0, 4)) === "RIFF" && String.fromCharCode(...b.subarray(8, 12)) === "WEBP") return "webp";
  // SVG: texto que abre con <svg (puede venir con BOM, declaración XML o comentarios antes).
  const inicio = Buffer.from(b.subarray(0, 2048)).toString("utf8").replace(/^﻿/, "");
  if (/^\s*(<\?xml[\s\S]*?\?>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(inicio)) return "svg";
  return null;
}

/**
 * Convierte la imagen subida (PNG, JPG, WEBP o SVG, validada por sus bytes) a WebP
 * cuadrado de 256 px, centrada y con fondo transparente. null si no es una imagen
 * válida o no cabe en el límite de la tabla.
 */
export async function prepararLogo(bytes: Uint8Array): Promise<Buffer | null> {
  const tipo = tipoReal(bytes);
  if (!tipo || bytes.length > MAX_SUBIDA) return null;
  // Un SVG con entidades o referencias externas no se procesa.
  if (tipo === "svg" && /<!ENTITY|xlink:href\s*=\s*["'](?!#|data:)|\shref\s*=\s*["'](?!#|data:)/i.test(Buffer.from(bytes).toString("utf8"))) return null;
  const { default: sharp } = await import("sharp");
  try {
    for (const calidad of [90, 75, 60]) {
      const salida = await sharp(bytes, { limitInputPixels: 40_000_000, ...(tipo === "svg" ? { density: 300 } : {}) })
        .rotate()
        .resize(LADO_LOGO, LADO_LOGO, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .webp({ quality: calidad, alphaQuality: 100 })
        .toBuffer();
      if (salida.length > 0 && salida.length <= MAX_BYTES) return salida;
    }
    return null;
  } catch {
    return null;
  }
}
