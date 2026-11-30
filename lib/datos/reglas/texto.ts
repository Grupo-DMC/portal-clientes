// Reglas de texto compartidas por el servidor y los formularios (prototipo).

/** Solo dígitos. */
export const telDigitos = (s: string) => String(s || "").replace(/\D/g, "");

/** 912345678 → 9 1234 5678. */
export const telFormato = (d: string) => (d.length === 9 ? `${d[0]} ${d.slice(1, 5)} ${d.slice(5)}` : d);

/** Teléfono chileno: 9 dígitos (el +56 va aparte, fijo). */
export const telValido = (s: string) => telDigitos(s).length === 9;

/** Para guardar: +56 y los 9 dígitos. */
export const telGuardar = (s: string) => (telValido(s) ? `+56${telDigitos(s)}` : "");

export const correoValido = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);

/** Usuario de una cuenta de local: 4 a 40 letras, números, punto o guion, sin espacios. */
export const usuarioValido = (s: string) => /^[a-z0-9.\-]{4,40}$/i.test(s);

// ── Credenciales en notas ────────────────────────────────────────────────
const CRED = /\b(clave|contraseña|password|pass|pin)\b([^:=\n]{0,25})[:=]\s*\S+/gi;

/** «clave wifi: abc123» → «clave wifi: [oculta]». Se aplica en la capa de datos. */
export const credencialesOcultas = (t: string) => String(t || "").replace(CRED, (_m, a: string, b: string) => `${a}${b}: [oculta]`);

/** ¿El texto trae una credencial escrita? (para avisar «Se ocultó una credencial»). */
export const tieneCredencial = (t: string) => /\b(clave|contraseña|password|pass|pin)\b[^:=\n]{0,25}[:=]\s*\S+/i.test(t || "");

// ── Contraseñas ──────────────────────────────────────────────────────────
export interface ReglasClave {
  len: boolean;
  may: boolean;
  num: boolean;
  sim: boolean;
  eq: boolean;
}

/** Reglas y medidor de Mi perfil del prototipo (0 a 4). */
export function evaluarClave(nueva: string, repetida: string): { reglas: ReglasClave; nivel: number; texto: string; cumple: boolean } {
  const a = nueva;
  const reglas: ReglasClave = {
    len: a.length >= 8,
    may: /[A-ZÁÉÍÓÚÑ]/.test(a),
    num: /\d/.test(a),
    sim: /[^A-Za-z0-9ÁÉÍÓÚÜÑáéíóúüñ\s]/.test(a),
    eq: !!a && a === repetida,
  };
  let s = a ? [reglas.len, reglas.may, reglas.num, reglas.sim].filter(Boolean).length : 0;
  if (s === 4 && a.length < 12) s = 3;
  if (a && s === 0) s = 1;
  const completas = reglas.len && reglas.may && reglas.num && reglas.sim;
  const texto = !a
    ? "Escribe una contraseña nueva"
    : ["", "Débil", "Regular", "Buena", "Fuerte"][s] + (s === 3 && completas ? " · con 12 caracteres o más queda fuerte" : "");
  return { reglas, nivel: s, texto, cumple: completas };
}

/** Iniciales para avatares. */
export const iniciales = (s: string) =>
  String(s || "")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();

/** Para buscar sin tildes ni mayúsculas. */
export const normalizar = (s: string) =>
  String(s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

export const plural = (n: number, uno: string, varios: string) => (n === 1 ? uno : varios);

/** «Puma · Mall Plaza Norte» → «Mall Plaza Norte»; quita también «Puma » al inicio (prototipo: splitName). */
export function nombreLocal(nombre: string, marcas: readonly string[]): string {
  const i = nombre.indexOf(" · ");
  if (i > -1) return nombre.slice(i + 3);
  const m = marcas.find((x) => nombre.startsWith(x + " "));
  return m ? nombre.slice(m.length + 1) : nombre;
}

/** Clave de un mall para agrupar sus variantes de nombre («Cenco Costanera» = «Costanera»; prototipo: mallKey). */
export const claveMall = (n: string) =>
  normalizar(n)
    .replace(/^cenco\s+/, "")
    .replace(/mall\s*plaza/g, "mallplaza")
    .replace(/[^a-z0-9]/g, "");
