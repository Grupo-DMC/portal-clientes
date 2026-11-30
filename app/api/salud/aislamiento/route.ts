import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { AMBITO_ADMIN, ambitoCliente, consultar } from "@/lib/data/contexto";
import { getRepos, usandoDemo } from "@/lib/datos";
import { PERMISOS, type Contexto } from "@/lib/datos/contratos/comun";
import { leerFotos } from "@/lib/datos/sql/archivos";
import { env } from "@/lib/env";
import { log } from "@/lib/log";

// Prueba de aislamiento entre clientes con datos REALES, solo lectura.
//
//   curl -H "Authorization: Bearer $HEALTHCHECK_TOKEN" http://localhost:3000/api/salud/aislamiento
//
// Toma los dos clientes con más sucursales y arma una sesión de cliente A y otra de B (sin
// contraseñas ni cookies: contextos como los que arma lib/server/contexto.ts). Comprueba, para
// cada lectura de la capa de datos, que A solo ve lo suyo, que pedir cosas de B devuelve
// vacío o «no encontrado», y que el admin ve a los dos. No escribe nada (las acciones de
// escritura se prueban solo hasta su validación de pertenencia, que ocurre antes de escribir).
// Sin HEALTHCHECK_TOKEN la ruta no existe (404). Solo con DATA_SOURCE=sql.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function autorizado(req: NextRequest, esperado: string): boolean {
  const cabecera = req.headers.get("authorization") ?? "";
  const recibido = cabecera.startsWith("Bearer ") ? cabecera.slice(7) : "";
  const a = Buffer.from(recibido);
  const b = Buffer.from(esperado);
  return a.length === b.length && timingSafeEqual(a, b);
}

const ctxCliente = (cuentaId: string, clienteId: string): Contexto => ({
  tipo: "cliente", cuentaId, nombre: "Prueba de aislamiento", correo: "", clienteId, rolId: "r-adm", permisos: PERMISOS,
  sucursales: null, vistaCliente: false, soloLectura: false, rutCompleto: false, sesionId: "00000000-0000-0000-0000-000000000000",
});
const ctxAdmin: Contexto = {
  tipo: "admin", cuentaId: "e0", nombre: "Prueba de aislamiento", correo: "", rolPanel: "ADMIN", permisos: [], sucursales: null,
  vistaCliente: false, soloLectura: false, rutCompleto: false, sesionId: "00000000-0000-0000-0000-000000000000",
};

interface Prueba { prueba: string; ok: boolean; detalle?: string }

export async function GET(req: NextRequest) {
  const esperado = env("HEALTHCHECK_TOKEN");
  if (!esperado) return new NextResponse(null, { status: 404 });
  if (!autorizado(req, esperado)) return new NextResponse(null, { status: 401 });
  if (usandoDemo()) return NextResponse.json({ ok: false, error: "Solo con DATA_SOURCE=sql: el demo no tiene clientes reales." }, { status: 409 });

  const pruebas: Prueba[] = [];
  const anota = (prueba: string, ok: boolean, detalle?: string) => pruebas.push({ prueba, ok, ...(detalle ? { detalle } : {}) });
  try {
    const repos = getRepos();
    const dos = await consultar<{ cliente_id: string; n: number }>(
      AMBITO_ADMIN,
      `SELECT TOP 2 s.cliente_id, COUNT(*) AS n FROM clientes.sucursal s
         WHERE s.activo = 1 AND EXISTS (SELECT 1 FROM tecnico.visita v WHERE v.cliente_id = s.cliente_id AND v.activo = 1)
         GROUP BY s.cliente_id ORDER BY COUNT(*) DESC`
    );
    if (dos.length < 2) return NextResponse.json({ ok: false, error: "Hacen falta al menos dos clientes con sucursales y visitas para probar." }, { status: 409 });
    const A = String(dos[0].cliente_id);
    const B = String(dos[1].cliente_id);
    const ctxA = ctxCliente("c0", A);
    const ctxB = ctxCliente("c0", B);

    // Lo que tiene cada uno, visto como admin (referencia).
    const [sucA, sucB, visA, visB] = await Promise.all([
      repos.sucursales.listarSucursales(ctxA), repos.sucursales.listarSucursales(ctxB),
      repos.visitas.listarVisitas(ctxA), repos.visitas.listarVisitas(ctxB),
    ]);
    anota("A ve solo sus sucursales", sucA.length > 0 && sucA.every((s) => s.clienteId === A), `${sucA.length} sucursales`);
    anota("B ve solo sus sucursales", sucB.length > 0 && sucB.every((s) => s.clienteId === B), `${sucB.length} sucursales`);
    anota("A ve solo sus visitas", visA.length > 0 && visA.every((v) => v.clienteId === A), `${visA.length} visitas`);
    anota("B ve solo sus visitas", visB.length > 0 && visB.every((v) => v.clienteId === B), `${visB.length} visitas`);

    // A pide cosas de B: nada.
    const sucDeB = sucB[0];
    const folioDeB = visB[0];
    anota("A no abre una sucursal de B", (await repos.sucursales.detalleSucursal(ctxA, sucDeB.id)) === null);
    anota("A no abre una visita de B", (await repos.visitas.detalleVisita(ctxA, folioDeB.folio)) === null);
    anota("A no lista visitas filtrando por una sucursal de B", (await repos.visitas.listarVisitas(ctxA, { sucursal: sucDeB.id })).length === 0);
    anota("A no ve la evidencia de una visita de B", (await repos.visitas.listarEvidencia(ctxA, folioDeB.folio)).length === 0);
    anota("A no descarga las fotos de una visita de B", (await leerFotos(ctxA, folioDeB.folio)).length === 0);
    const trA = await repos.trabajos.listarTrabajos(ctxA);
    anota("A ve solo sus trabajos planificados", trA.every((t) => t.clienteId === A), `${trA.length} trabajos`);
    const trB = await repos.trabajos.listarTrabajos(ctxB);
    if (trB[0]) {
      const r = await repos.trabajos.confirmarTrabajo(ctxA, trB[0].id);
      anota("A no confirma un trabajo de B", !r.ok);
    }
    const cliA = await repos.clientes.obtenerCliente(ctxA);
    anota("A obtiene su cliente y no el de B", cliA?.id === A);
    const cuentasA = await repos.cuentas.listarCuentas(ctxA);
    anota("A ve solo cuentas de su empresa", cuentasA.every((c) => c.clienteId === A), `${cuentasA.length} cuentas`);
    const rolesA = await repos.cuentas.listarRoles(ctxA);
    anota("A tiene sus roles base", rolesA.some((r) => r.id === "r-adm"), `${rolesA.length} roles`);
    const bandeja = await repos.notificaciones.bandeja(ctxA);
    anota("La campana de A no mezcla clientes", bandeja.modo === "cliente");
    const contA = await repos.navegacion.contadoresCliente(ctxA);
    anota("Los contadores de A calzan con sus listas", contA.sucursales === sucA.length, `${contA.sucursales} = ${sucA.length}`);

    // Sin cliente en la sesión: nada.
    const sinCliente: Contexto = { ...ctxA, clienteId: undefined };
    anota("Sin cliente en la sesión no hay sucursales", (await repos.sucursales.listarSucursales(sinCliente)).length === 0);
    anota("Sin cliente en la sesión no hay visitas", (await repos.visitas.listarVisitas(sinCliente)).length === 0);

    // El cliente no puede usar las lecturas del admin.
    let bloqueado = false;
    try {
      await repos.panel.listarClientes(ctxA);
    } catch {
      bloqueado = true;
    }
    anota("Un cliente no puede listar todos los clientes (panel)", bloqueado);

    // Admin: ve a los dos.
    const clientes = await repos.panel.listarClientes(ctxAdmin);
    anota("El admin ve a los dos clientes", clientes.some((c) => c.id === A) && clientes.some((c) => c.id === B), `${clientes.length} clientes`);
    const sucAdm = await repos.panel.listarSucursales(ctxAdmin);
    anota("El admin ve las sucursales de ambos", sucAdm.some((s) => s.clienteId === A) && sucAdm.some((s) => s.clienteId === B), `${sucAdm.length} sucursales`);

    // Row-Level Security: ¿la base filtra sola, aunque la consulta no filtre?
    const [rls] = await consultar<{ activa: number | null }>(AMBITO_ADMIN, `SELECT MAX(CAST(is_enabled AS int)) AS activa FROM sys.security_policies WHERE name = N'politica_cliente_compartida'`);
    const [sinFiltro] = await consultar<{ n: number }>(ambitoCliente(Number(A)), `SELECT COUNT(*) AS n FROM tecnico.visita`);
    const [propias] = await consultar<{ n: number }>(ambitoCliente(Number(A)), `SELECT COUNT(*) AS n FROM tecnico.visita WHERE cliente_id = ${Number(A)}`);
    if (rls?.activa === 1) anota("RLS: una consulta SIN filtro de A solo ve filas de A", Number(sinFiltro.n) === Number(propias.n), `${sinFiltro.n} vistas / ${propias.n} de A`);
    else anota("RLS de tablas compartidas activo (migración 013)", false, "apagado o sin crear: el aislamiento depende solo del filtro de la app");

    const ok = pruebas.every((p) => p.ok);
    return NextResponse.json({ ok, clientes: { A, B }, pruebas }, { status: ok ? 200 : 500, headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    log.error("/api/salud/aislamiento", { err });
    return NextResponse.json({ ok: false, error: "La prueba no pudo completarse. Revisa el log del servidor.", pruebas }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
