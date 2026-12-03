// Descarga de un Route Handler del panel avisando si el servidor la rechaza (en
// vez de dejar un archivo con el mensaje de error o no hacer nada).

const FALLO = "No pudimos descargar el archivo. Inténtalo de nuevo.";

export async function bajarArchivo(url: string, respaldo: string, toast: (m: string) => void): Promise<void> {
  try {
    const r = await fetch(url, { cache: "no-store" });
    if (!r.ok) {
      const texto = r.headers.get("Content-Type")?.startsWith("text/plain") ? (await r.text()).slice(0, 160) : "";
      return toast(texto || FALLO);
    }
    const nombre = /filename\*=UTF-8''([^;]+)/.exec(r.headers.get("Content-Disposition") ?? "")?.[1];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(await r.blob());
    a.download = nombre ? decodeURIComponent(nombre) : respaldo;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  } catch {
    toast(FALLO);
  }
}
