// Piezas que comparten la lista y el detalle de visitas.

const MES3 = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** Estado que se muestra de una visita completada (prototipo: vdEstado). */
export const estadoVisita = (problemas: number): [string, string] => (problemas ? ["amb", "Con problemas"] : ["ok", "Completada"]);
/** Día y mes abreviado (prototipo: dayChip). */
export const DiaChip = ({ d }: { d: Date }) => (
  <span className="vs-day">
    <b>{d.getDate()}</b>
    <span>{MES3[d.getMonth()]}</span>
  </span>
);

