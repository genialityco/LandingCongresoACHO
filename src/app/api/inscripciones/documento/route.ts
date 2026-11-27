import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase/admin";
import { REGISTRATION_DOCUMENTS_COLLECTION } from "@/lib/services/registrations";

export const dynamic = "force-dynamic";

/**
 * Indica si un documento de identidad ya está inscrito. Las reglas no dejan leer
 * `inscritosDocumentos` al público (cada registro guarda el correo), así que se consulta
 * con Admin SDK y solo se devuelve sí/no.
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { documento?: unknown };
  const documento = typeof body.documento === "string" ? body.documento : "";
  if (!/^[A-Z0-9]{4,20}$/.test(documento)) return NextResponse.json({ error: "Documento inválido" }, { status: 400 });
  try {
    const snap = await adminDb.collection(REGISTRATION_DOCUMENTS_COLLECTION).doc(documento).get();
    return NextResponse.json({ registered: snap.exists }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "No disponible" }, { status: 503 });
  }
}
