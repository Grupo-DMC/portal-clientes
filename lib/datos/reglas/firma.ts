// Trazo de la firma del acta. En el demo no hay imagen real: el prototipo
// (vdFirma) dibuja un trazo a partir del folio para ilustrar que hay firma.
// Lo usan la página de detalle (SVG) y el PDF del acta (PNG con sharp), para
// que se vea la misma firma en los dos.

export const FIRMA_VIEWBOX = "0 0 220 70";

/** Atributo `d` del trazo, igual para el mismo folio. */
export function trazoFirma(folio: string): string {
  let semilla = Number(folio.slice(-5)) || 1;
  const r = () => (semilla = (semilla * 16807) % 2147483647) / 2147483647;
  let d = `M ${10 + r() * 20} ${40 + r() * 10}`;
  for (let i = 0; i < 6; i++) d += ` Q ${30 + i * 28 + r() * 20} ${8 + r() * 50} ${45 + i * 28 + r() * 15} ${25 + r() * 30}`;
  return d;
}
