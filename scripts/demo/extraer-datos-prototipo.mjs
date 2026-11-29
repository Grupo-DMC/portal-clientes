// Extrae los datos demo del prototipo (portal-cliente.html) a un JSON.
//
// El prototipo genera sus datos con un generador con semilla fija; este script
// lo ejecuta tal cual (en jsdom, con la zona horaria de Chile, la misma con que
// se diseñó) y guarda el resultado. Así el demo tiene exactamente los mismos
// clientes, sucursales, malls, técnicos, folios y fechas que el prototipo.
//
// No es parte de la app ni del build: se corre a mano cuando cambia el prototipo.
//
//   npm i --no-save jsdom@25        (o en otra carpeta, y JSDOM_DIR=esa carpeta)
//   node scripts/demo/extraer-datos-prototipo.mjs <portal-cliente.html> lib/datos/demo/prototipo.json
//
// Las fechas se guardan como hora local de Chile sin zona ("2026-11-25T08:45:00")
// y la app las relee como hora local: no dependen de la zona del servidor.

process.env.TZ = "America/Santiago";

import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const [, , entrada, salida] = process.argv;
if (!entrada || !salida) {
  console.error("Uso: node scripts/demo/extraer-datos-prototipo.mjs <portal-cliente.html> <salida.json>");
  process.exit(1);
}

const req = createRequire(path.join(process.env.JSDOM_DIR || process.cwd(), "package.json"));
const { JSDOM } = req("jsdom");

// Lo que se exporta del cierre del prototipo (sus constantes de datos).
const NOMBRES = `CLIENTE SUCURSALES REGION GARANTIA POR_MES MOTIVOS_V VISITAS TECNICOS_V TRABAJOS_M PROB_T FIRMANTES VIS_ALL
SYS_TICKETS TK_NOW TK_TIPOS TK_PRI TK_EST TK_SLA TICKETS TP_TIPOS TP_EST TRABAJOS AVISOS USUARIO_ADM SESIONES NTF_OPC
NT_EV_C NTF_C ADM CLIENTES_ADM NOMBRES_CTA MALLS_CL NOTAS_PB SUC_ADM MALL_INFO MALLS_SIN MALLS_ADM PB_COMP PB_TRAMOS
PB_ESTL PB_ALL PERMS_P ROLES_P CUENTAS_P SOLIC CU_EST ALC_TXT PERM_CLI CR_TIPOS TK_OTROS QD_EMISOR QD_EJEC QD_PROD
QD_EST QD_DEST QD_PASOS COTIZ DESP TP_OTROS AQ_EJEC AQ_COT AQ_DESP MOTIVOS_A VIS_ADM AV_EST NT_EV_A NTF_A REGIONES
AP_NTF AP_SES OBS_V SOL_M HOY AHORA PUMA_ID`.split(/\s+/).filter(Boolean);

const html = readFileSync(entrada, "utf8");
const cola = "  router();\n})();";
const i = html.lastIndexOf(cola);
if (i < 0) throw new Error("No encontré el cierre del script del prototipo (router(); })();).");

const exportar = `
  window.__DATOS__ = { ${NOMBRES.join(", ")}, NT_LIST_A: ntListA(), CR_CLI_ID: CR_CLI && CR_CLI.id };
`;
const fuente = html.slice(0, i) + "  router();\n" + exportar + "})();" + html.slice(i + cola.length);

const dom = new JSDOM(fuente, {
  url: "http://localhost/",
  runScripts: "dangerously",
  pretendToBeVisual: true,
  beforeParse(w) {
    w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
    w.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
    w.scrollTo = () => {};
    w.HTMLElement.prototype.scrollIntoView = () => {};
  },
});

const datos = dom.window.__DATOS__;
if (!datos) throw new Error("El prototipo no expuso los datos (¿falló su script?).");

// Copia plana: fechas como hora local, getters materializados, sin funciones.
const pad = (n) => String(n).padStart(2, "0");
const local = (d) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const pila = new Set();
function plano(v, clave) {
  if (v === null || v === undefined) return v ?? null;
  if (typeof v === "function") return undefined;
  if (typeof v !== "object") return v;
  if (Object.prototype.toString.call(v) === "[object Date]") return { $fecha: local(v) };
  if (clave === "tkObj") return { $ticket: v.id };
  if (pila.has(v)) throw new Error(`Referencia circular en «${clave}»`);
  pila.add(v);
  let r;
  if (Array.isArray(v)) r = v.map((x) => plano(x, clave));
  else if (v instanceof dom.window.Set || v instanceof Set) r = { $set: [...v].map((x) => plano(x, clave)) };
  else {
    r = {};
    for (const k of Object.getOwnPropertyNames(v)) {
      const x = plano(v[k], k);
      if (x !== undefined) r[k] = x;
    }
  }
  pila.delete(v);
  return r;
}

const salidaJson = { generado: "portal-cliente.html", zona: "America/Santiago", datos: plano(datos, "datos") };
writeFileSync(salida, JSON.stringify(salidaJson));
const tam = (Buffer.byteLength(JSON.stringify(salidaJson)) / 1024).toFixed(0);
console.log(`Listo: ${salida} (${tam} KB). Conjuntos: ${Object.keys(datos).length}.`);
for (const k of Object.keys(datos)) {
  const v = datos[k];
  if (Array.isArray(v)) console.log(`  ${k}: ${v.length}`);
}
dom.window.close();
