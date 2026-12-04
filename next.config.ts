import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

// CSP: Next inyecta scripts inline para hidratar, por eso 'unsafe-inline' en
// scripts; en desarrollo además 'unsafe-eval' (React lo usa para depurar).
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  // Como en sys_tecnicos: una instancia aparte (tests, verificación con otra
  // DATA_SOURCE) construye en otra carpeta (NEXT_DIST_DIR) para no pisar el
  // `.next` de quien esté corriendo `npm run dev`.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Las páginas «*.dev.tsx» (p. ej. /dev/componentes) solo existen con `next dev`:
  // en el build de producción esa extensión no se reconoce y la ruta no se genera.
  pageExtensions: isDev ? ["dev.tsx", "tsx", "ts", "jsx", "js"] : ["tsx", "ts", "jsx", "js"],
  serverExternalPackages: ["mssql", "tedious"],
  // El PDF del acta lee el logo y la tipografía Inter del disco.
  outputFileTracingIncludes: {
    // Datos demo (lib/datos/demo/almacen.ts los lee del disco al arrancar).
    "/*": ["./lib/datos/demo/prototipo.json"],
    "/api/portal/visitas/[folio]/acta": ["./public/DMC-logo.png", "./public/fonts/*.ttf"],
    "/api/panel/visitas/[folio]/acta": ["./public/DMC-logo.png", "./public/fonts/*.ttf"],
  },
  // Las Server Actions reciben el logo del cliente (y la foto de perfil) como data URL en
  // base64: hasta 3 MB de imagen son ~4 MB de cuerpo. El servidor lo deja en WebP de 256 px.
  experimental: {
    serverActions: { bodySizeLimit: "4mb" },
  },
  poweredByHeader: false,
  // El ícono es app/icon.svg; algunos navegadores piden igual /favicon.ico.
  async rewrites() {
    return [{ source: "/favicon.ico", destination: "/icon.svg" }];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "geolocation=(), camera=(self), microphone=()" },
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
        ],
      },
    ];
  },
};

export default nextConfig;
