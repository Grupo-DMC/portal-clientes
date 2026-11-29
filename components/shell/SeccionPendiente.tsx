import { contextoPanel, contextoPortal } from "@/lib/server/contexto";

// Página de una sección que todavía no tiene su fase (plan §0.4, punto 8).
// Igual exige la sesión y el permiso de la ruta en el servidor: así ya se
// prueba qué ve cada perfil.

interface Props {
  superficie: "portal" | "panel";
  ruta: string;
  titulo: string;
  fase: number;
  descripcion: string;
}

export async function SeccionPendiente({ superficie, ruta, titulo, fase, descripcion }: Props) {
  if (superficie === "portal") await contextoPortal(ruta);
  else await contextoPanel();
  return (
    <main className="pc-main">
      <div className="ms-head">
        <div>
          <h2 className="ms-title">{titulo}</h2>
          <p className="pc-sub ms-lead">{descripcion}</p>
        </div>
      </div>
      <section className="card">
        <div className="ms-empty">
          <b>Esta sección llega en su fase</b>
          La base del portal ya está lista; esta pantalla se construye en la fase {fase}, igual que en el prototipo.
          <div>
            <span className="pend-fase">Fase {fase}</span>
          </div>
        </div>
      </section>
    </main>
  );
}
