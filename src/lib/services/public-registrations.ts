import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { adminDb } from "@/lib/firebase/admin";
import { REGISTRATION_CATEGORIES, REGISTRATIONS_COLLECTION } from "@/lib/services/registrations";

/**
 * Datos públicos de los inscritos. Las reglas no dejan leer `inscritos` al público (guarda
 * correo, teléfono y documento), así que se lee con Admin SDK y solo se exponen
 * nombre, documento, categoría, perfil y lugar (nunca correo ni teléfono). Se cachea un minuto para no leer toda la
 * colección en cada visita. Lo usan la página /inscritos y su descarga en Excel.
 */
export type PublicRegistration = { id: string; nombre: string; documento: string; categoria: string; perfil: string; lugar: string; createdAt: number };

export async function loadPublicRegistrations(): Promise<PublicRegistration[] | null> {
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
          documento: typeof r.documento === "string" ? r.documento : "",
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

/** Devuelve la categoría si es válida, o "" para «todas». */
export function parseCategory(raw: string | string[] | null | undefined): string {
  return REGISTRATION_CATEGORIES.some((c) => c.value === raw) ? (raw as string) : "";
}
