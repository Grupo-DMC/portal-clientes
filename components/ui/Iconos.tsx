// Íconos del prototipo (IC y los SVG sueltos del HTML), como componentes.
// Mismos trazos y tamaños para que el CSS del prototipo calce tal cual.
import type { IconoNav } from "@/lib/navegacion";

type P = { tam?: number; className?: string };
const base = (tam: number, sw: number) => ({
  width: tam,
  height: tam,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: sw,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
});

/** Íconos del menú (18 px, trazo 1.8). */
export function IconoMenu({ nombre }: { nombre: IconoNav }) {
  const p = base(18, 1.8);
  switch (nombre) {
    case "dash":
      return (<svg {...p}><rect x="3" y="3" width="7" height="8" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="15" width="7" height="6" rx="1.5" /></svg>);
    case "suc":
      return (<svg {...p}><path d="M3 9 4.5 4h15L21 9" /><path d="M4 9v11h16V9" /><path d="M3 9h18" /><path d="M10 20v-5h4v5" /></svg>);
    case "cal":
      return (<svg {...p}><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /><path d="m9 15 2 2 4-4" /></svg>);
    case "tic":
      return (<svg {...p}><path d="M3 8a2 2 0 0 0 0 4v4a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1v-4a2 2 0 0 1 0-4V5a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1z" transform="translate(0 1)" /><path d="M14 5v14" strokeDasharray="2 2" /></svg>);
    case "plan":
      return (<svg {...p}><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M16 2v4M8 2v4M3 10h18M7 14h4M7 17h7" /></svg>);
    case "doc":
      return (<svg {...p}><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6M8 13h8M8 17h5" /></svg>);
    case "key":
      return (<svg {...p}><circle cx="7.5" cy="15.5" r="4.5" /><path d="m10.7 12.3 9.3-9.3M17 6l3 3M15 8l2 2" /></svg>);
    case "mall":
      return (<svg {...p}><path d="M3 21h18" /><path d="M5 21V8l7-5 7 5v13" /><path d="M9 21v-5h6v5" /><path d="M9 11h.01M15 11h.01" /></svg>);
    case "users":
      return (<svg {...p}><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></svg>);
  }
}

export const IcCampana = ({ tam = 18 }: P) => (<svg {...base(tam, 1.8)}><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>);
export const IcCerrar = ({ tam = 16 }: P) => (<svg {...base(tam, 2)}><path d="M18 6 6 18M6 6l12 12" /></svg>);
export const IcMenu = ({ tam = 18 }: P) => (<svg {...base(tam, 1.9)}><path d="M4 7h16M4 12h16M4 17h16" /></svg>);
export const IcSalir = ({ tam = 16 }: P) => (<svg {...base(tam, 1.9)}><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="m16 17 5-5-5-5" /><path d="M21 12H9" /></svg>);
export const IcModo = ({ tam = 15 }: P) => (<svg {...base(tam, 2)}><path d="M16 3h5v5M21 3l-7 7M8 21H3v-5M3 21l7-7" /></svg>);
export const IcIzq = ({ tam = 16, className }: P) => (<svg {...base(tam, 2)} className={className}><path d="m15 18-6-6 6-6" /></svg>);
export const IcDer = ({ tam = 16, className }: P) => (<svg {...base(tam, 2)} className={className}><path d="m9 18 6-6-6-6" /></svg>);
export const IcAbajo = ({ tam = 14, className }: P) => (<svg {...base(tam, 2)} className={className}><path d="m6 9 6 6 6-6" /></svg>);
export const IcIr = ({ tam = 16, className = "pc-go" }: P) => (<svg {...base(tam, 2)} className={className}><path d="M5 12h14M13 6l6 6-6 6" /></svg>);
export const IcBuscar = ({ tam = 15 }: P) => (<svg {...base(tam, 2)}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>);
export const IcFiltros = ({ tam = 15 }: P) => (<svg {...base(tam, 2)}><path d="M3 6h18M7 12h10M10 18h4" /></svg>);
export const IcCalendario = ({ tam = 15 }: P) => (<svg {...base(tam, 2)}><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /></svg>);
export const IcOjo = ({ tam = 18 }: P) => (<svg {...base(tam, 1.8)}><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12" /><circle cx="12" cy="12" r="3" /></svg>);
export const IcCheck = ({ tam = 12 }: P) => (<svg {...base(tam, 3)}><path d="M20 6 9 17l-5-5" /></svg>);
export const IcMas = ({ tam = 16 }: P) => (
  <svg width={tam} height={tam} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>
);
export const IcQuitar = ({ tam = 12 }: P) => (<svg {...base(tam, 2.4)}><path d="M18 6 6 18M6 6l12 12" /></svg>);
export const IcDescargar = ({ tam = 15 }: P) => (<svg {...base(tam, 2)}><path d="M12 3v12M7 10l5 5 5-5M5 21h14" /></svg>);
