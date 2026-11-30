import "server-only";
import { headers } from "next/headers";

/** ¿La petición viene de esta misma máquina? (localhost / 127.0.0.1 / ::1). */
export async function esEntornoLocal(): Promise<boolean> {
  const host = ((await headers()).get("host") ?? "").toLowerCase().replace(/:\d+$/, "");
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host.endsWith(".localhost");
}
