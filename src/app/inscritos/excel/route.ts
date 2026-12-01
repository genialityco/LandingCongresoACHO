import type { NextRequest } from "next/server";
import { categoryLabel } from "@/lib/services/registrations";
import { loadPublicRegistrations, parseCategory } from "@/lib/services/public-registrations";
import { buildXlsx } from "@/lib/utils/xlsx";

/**
 * Descarga en Excel del listado público de inscritos (mismos campos que la página,
 * incluido el documento; nunca correo ni teléfono). Respeta el filtro `?categoria=`.
 */
export async function GET(request: NextRequest) {
  const selected = parseCategory(request.nextUrl.searchParams.get("categoria"));
  const rows = await loadPublicRegistrations();
  if (!rows) return new Response("No fue posible cargar los inscritos.", { status: 503 });

  const filtered = selected ? rows.filter((r) => r.categoria === selected) : rows;
  const file = buildXlsx({
    name: "Inscritos",
    header: ["#", "Nombre", "Documento", "Categoría", "Perfil", "Ciudad / País"],
    rows: filtered.map((r, i) => [i + 1, r.nombre, r.documento, categoryLabel(r.categoria), r.perfil, r.lugar]),
    widths: [6, 36, 18, 48, 32, 30],
  });

  const date = new Date().toISOString().slice(0, 10);
  const filename = `inscritos${selected ? `-${selected}` : ""}-${date}.xlsx`;
  return new Response(file as BodyInit, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
