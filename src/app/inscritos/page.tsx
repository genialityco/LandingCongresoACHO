import type { Metadata } from "next";
import Link from "next/link";
import { Download } from "lucide-react";
import { Suspense } from "react";
import { categoryLabel, REGISTRATION_CATEGORIES } from "@/lib/services/registrations";
import { loadPublicRegistrations, parseCategory } from "@/lib/services/public-registrations";

/** Listado público de inscritos (ver `loadPublicRegistrations` para qué datos se exponen). */
export const metadata: Metadata = {
  title: "Inscritos",
  robots: { index: false, follow: false },
};

type Props = { searchParams: Promise<{ categoria?: string | string[] }> };

async function Content({ searchParams }: Props) {
  const selected = parseCategory((await searchParams).categoria);
  const rows = await loadPublicRegistrations();

  if (!rows) {
    return <p className="rounded-lg border p-6 text-center text-muted-foreground">No fue posible cargar los inscritos. Intenta de nuevo en unos minutos.</p>;
  }

  const countOf = (value: string) => rows.filter((r) => r.categoria === value).length;
  const filtered = selected ? rows.filter((r) => r.categoria === selected) : rows;
  const filters = [{ value: "", label: "Todas", count: rows.length }, ...REGISTRATION_CATEGORIES.map((c) => ({ value: c.value, label: c.label, count: countOf(c.value) }))];

  return (
    <>
      <section className="mb-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {filters.map((f) => (
          <div key={f.value || "all"} className="rounded-xl border bg-card p-4">
            <p className="text-3xl font-semibold tabular-nums">{f.count}</p>
            <p className="mt-1 text-sm text-muted-foreground">{f.value ? f.label : "Total de inscritos"}</p>
          </div>
        ))}
      </section>

      <nav aria-label="Filtrar por categoría de registro" className="mb-4 flex flex-wrap gap-2">
        {filters.map((f) => {
          const active = f.value === selected;
          return (
            <Link
              key={f.value || "all"}
              href={f.value ? `/inscritos?categoria=${f.value}` : "/inscritos"}
              aria-current={active ? "page" : undefined}
              scroll={false}
              className={`rounded-full border px-3 py-1.5 text-sm transition-colors ${active ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted"}`}
            >
              {f.label} <span className="tabular-nums opacity-70">({f.count})</span>
            </Link>
          );
        })}
      </nav>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Mostrando <strong className="text-foreground">{filtered.length}</strong> {filtered.length === 1 ? "inscrito" : "inscritos"}
          {selected ? <> en «{categoryLabel(selected)}»</> : null}
        </p>
        {filtered.length > 0 ? (
          <a
            href={selected ? `/inscritos/excel?categoria=${selected}` : "/inscritos/excel"}
            download
            className="inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors hover:bg-muted"
          >
            <Download className="size-4" aria-hidden /> Descargar Excel
          </a>
        ) : null}
      </div>

      {filtered.length === 0 ? (
        <p className="rounded-lg border p-6 text-center text-muted-foreground">No hay inscritos en esta categoría.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted/50 text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">#</th>
                <th className="px-4 py-3 font-medium">Nombre</th>
                <th className="px-4 py-3 font-medium">Documento</th>
                <th className="px-4 py-3 font-medium">Categoría</th>
                <th className="px-4 py-3 font-medium">Perfil</th>
                <th className="px-4 py-3 font-medium">Ciudad / País</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r, i) => (
                <tr key={r.id} className="border-t">
                  <td className="px-4 py-2.5 tabular-nums text-muted-foreground">{i + 1}</td>
                  <td className="px-4 py-2.5 font-medium">{r.nombre || "—"}</td>
                  <td className="px-4 py-2.5 font-mono text-xs tabular-nums">{r.documento || "—"}</td>
                  <td className="px-4 py-2.5">{categoryLabel(r.categoria) || "—"}</td>
                  <td className="px-4 py-2.5">{r.perfil || "—"}</td>
                  <td className="px-4 py-2.5">{r.lugar || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

export default function PublicRegistrationsPage({ searchParams }: Props) {
  return (
    <main className="mx-auto min-h-screen max-w-6xl px-4 py-10 sm:px-6">
      <header className="mb-8">
        <h1 className="text-3xl font-semibold tracking-tight">Inscritos</h1>
        <p className="mt-2 text-muted-foreground">Personas inscritas al congreso. La lista se actualiza cada minuto.</p>
      </header>
      <Suspense fallback={<p className="text-muted-foreground" aria-busy="true">Cargando inscritos…</p>}>
        <Content searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
