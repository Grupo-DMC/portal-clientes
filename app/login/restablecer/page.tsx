import type { Metadata } from "next";
import Restablecer from "@/components/login/Restablecer";
import { getRepos, usandoDemo } from "@/lib/datos";
import { esEntornoLocal } from "../entorno";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Crear contraseña nueva" };

/* Paso final de «¿Olvidaste tu contraseña?»: el enlace sirve una sola vez. Mismo diseño que el login. */
export default async function RestablecerPage({ searchParams }: { searchParams: Promise<{ t?: string }> }) {
  const { t = "" } = await searchParams;
  const [vigente, local] = await Promise.all([t ? getRepos().cuentas.tokenVigente(t) : Promise.resolve(false), esEntornoLocal()]);
  return <Restablecer token={t} vigente={vigente} avisoDemo={usandoDemo() && !local} />;
}
