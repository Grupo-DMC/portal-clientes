import type { Metadata, Viewport } from "next";
import { Figtree, Outfit } from "next/font/google";
import "./estilos/tailwind.css";
import "./estilos/prototipo.css";
import "./estilos/app.css";
import "./estilos/selector.css";
import "./estilos/media.css";
import { errorDeConfiguracion } from "@/lib/modo";

// Tipografías del prototipo, autoalojadas por next/font (sin pedidos a Google
// desde el navegador; la CSP sigue siendo font-src 'self').
const figtree = Figtree({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--f-figtree", display: "swap" });
const outfit = Outfit({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--f-outfit", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Portal de clientes · Grupo DMC", template: "%s · Portal de clientes · Grupo DMC" },
  description: "Portal de clientes de Grupo DMC: sucursales, visitas, tickets, trabajos y cotizaciones.",
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#6A1F7E" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  // Configuración inválida (p. ej. DATA_SOURCE=demo sin DEMO_PERMITIDO=true): la app no
  // atiende y lo dice claro, en vez de una pantalla en blanco. El arranque también falla.
  const error = errorDeConfiguracion();
  return (
    <html lang="es-CL" className={`${figtree.variable} ${outfit.variable}`}>
      {/* suppressHydrationWarning: extensiones del navegador (p. ej. ColorZilla) agregan atributos al body antes de hidratar. */}
      <body suppressHydrationWarning>
        {error ? (
          <main className="cfg-err">
            <section role="alert">
              <h1>La app no puede arrancar con esta configuración</h1>
              <p>Revisa las variables de entorno del servidor:</p>
              <code>{error}</code>
            </section>
          </main>
        ) : (
          children
        )}
      </body>
    </html>
  );
}
