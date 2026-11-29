import Link from "next/link";

export default function NoEncontrada() {
  return (
    <main className="lg-page">
      <section className="lg-card" aria-labelledby="nfT">
        <h1 id="nfT">No encontramos esta página</h1>
        <p className="lg-sub">El enlace puede estar mal escrito, o la página no es parte de lo que tu cuenta puede ver.</p>
        <Link className="btn-pri" href="/" style={{ display: "block", textAlign: "center", textDecoration: "none" }}>
          Ir al inicio
        </Link>
      </section>
    </main>
  );
}
