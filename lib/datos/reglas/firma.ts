// Trazo de muestra de la firma, SOLO para el modo demo: el prototipo (vdFirma)
// dibuja un trazo a partir del folio para ilustrar que hay firma. Lo usa
// demo/muestras.ts (PNG con sharp) para la página y el PDF. Con datos reales se
// muestra la imagen guardada en la base y, si no la hay, se dice: nunca un trazo.

export const FIRMA_VIEWBOX = "0 0 220 70";

/** Atributo `d` del trazo, igual para el mismo folio. */
export function trazoFirma(folio: string): string {
  let semilla = Number(folio.slice(-5)) || 1;
  const r = () => (semilla = (semilla * 16807) % 2147483647) / 2147483647;
  let d = `M ${10 + r() * 20} ${40 + r() * 10}`;
  for (let i = 0; i < 6; i++) d += ` Q ${30 + i * 28 + r() * 20} ${8 + r() * 50} ${45 + i * 28 + r() * 15} ${25 + r() * 30}`;
  return d;
}
