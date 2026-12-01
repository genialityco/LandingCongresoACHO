import type { Metadata } from "next";
import Link from "next/link";
import { cacheLife, cacheTag } from "next/cache";
import { Suspense } from "react";
import { adminDb } from "@/lib/firebase/admin";
import { categoryLabel, REGISTRATION_CATEGORIES, REGISTRATIONS_COLLECTION } from "@/lib/services/registrations";

/**
 * Listado público de inscritos. Las reglas no dejan leer `inscritos` al público (guarda
 * correo, teléfono y documento), así que se lee con Admin SDK y solo se exponen
 * nombre, categoría, perfil y lugar. Se cachea un minuto para no leer toda la
 * colección en cada visita.
 */
export const metadata: Metadata = {
  title: "Inscritos",
  robots: { index: false, follow: false },
};

type PublicRegistration = { id: string; nombre: string; categoria: string; perfil: string; lugar: string; createdAt: number };

async function loadPublicRegistrations(): Promise<PublicRegistration[] | null> {
  "use cache";
  cacheTag("public-registrations");
  cacheLife({ stale: 30, revalidate: 60, expire: 3600 });
  try {
    const snap = await adminDb.collection(REGISTRATIONS_COLLECTION).get();
    return snap.docs
      .map((d, i) => {
        const r = d.data();
        const perfil = r.perfil === "Fellow" && r.universidad ? `Fellow (${r.universidad})` : r.perfil === "Otro" && r.perfilOtro ? r.perfilOtro : r.perfil || r.profesion || "";
        return {
          id: String(i),
          nombre: [r.nombres, r.apellidos].filter(Boolean).join(" ") || r.nombre || "",
          categoria: typeof r.categoria === "string" ? r.categoria : "",
          perfil: String(perfil),
          lugar: [r.ciudad, r.pais].filter(Boolean).join(", "),
          createdAt: typeof r.createdAt?.toMillis === "function" ? r.createdAt.toMillis() : 0,
        };
      })
      .sort((a, b) => a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" }));
  } catch (error) {
    console.error("[inscritos] No se pudo leer la lista pública", error);
    return null;
  }
}

type Props = { searchParams: Promise<{ categoria?: string | string[] }> };

async function Content({ searchParams }: Props) {
  const raw = (await searchParams).categoria;
  const selected = REGISTRATION_CATEGORIES.some((c) => c.value === raw) ? (raw as string) : "";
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

      <p className="mb-3 text-sm text-muted-foreground">
        Mostrando <strong className="text-foreground">{filtered.length}</strong> {filtered.length === 1 ? "inscrito" : "inscritos"}
        {selected ? <> en «{categoryLabel(selected)}»</> : null}
      </p>

      {filtered.length === 0 ? (
        <p className="rounded-lg border p-6 text-center text-muted-foreground">No hay inscritos en esta categoría.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted/50 text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">#</th>
                <th className="px-4 py-3 font-medium">Nombre</th>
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
