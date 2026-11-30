// Fecha y hora de Chile como texto, para quien corre en UTC (Vercel). Sin zona horaria en el resultado.

const dos = (n: number) => String(n).padStart(2, "0");

function partes(ahora: Date) {
  const f = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Santiago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(ahora);
  const g = (t: string) => f.find((p) => p.type === t)?.value ?? "00";
  return { y: g("year"), m: g("month"), d: g("day"), h: g("hour"), mi: g("minute"), s: g("second") };
}

/** Hoy en Chile como "AAAA-MM-DD". */
export function hoyChile(ahora = new Date()): string {
  const p = partes(ahora);
  return `${p.y}-${p.m}-${p.d}`;
}

/** Ahora en Chile como "AAAA-MM-DDTHH:mm:ss". */
export function ahoraChile(ahora = new Date()): string {
  const p = partes(ahora);
  return `${p.y}-${p.m}-${p.d}T${p.h}:${p.mi}:${p.s}`;
}

export { dos };
