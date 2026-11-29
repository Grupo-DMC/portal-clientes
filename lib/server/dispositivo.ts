import "server-only";

/** «Chrome en Windows», «Safari en iPhone»… a partir del user agent (para «Sesiones abiertas»). */
export function describirDispositivo(ua: string | null): string {
  const u = ua ?? "";
  const nav = /Edg\//.test(u) ? "Edge" : /OPR\//.test(u) ? "Opera" : /Firefox\//.test(u) ? "Firefox" : /Chrome\//.test(u) ? "Chrome" : /Safari\//.test(u) ? "Safari" : "Navegador";
  const so = /iPhone/.test(u) ? "iPhone" : /iPad/.test(u) ? "iPad" : /Android/.test(u) ? "Android" : /Windows/.test(u) ? "Windows" : /Mac OS X/.test(u) ? "Mac" : /Linux/.test(u) ? "Linux" : "otro equipo";
  return `${nav} en ${so}`;
}
