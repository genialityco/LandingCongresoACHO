import { NextResponse } from "next/server";
import { DEFAULT_AGENDA_EVENT_ID, loadAgenda } from "@/lib/services/agenda";

/**
 * Agenda de un evento de GEN para el bloque «Agenda del evento» (editor y landing pública).
 * `loadAgenda` cachea 30 s, así los cambios del administrador de GEN llegan solos.
 */
export async function GET(req: Request) {
  const eventId = new URL(req.url).searchParams.get("eventId")?.trim() || DEFAULT_AGENDA_EVENT_ID;
  const agenda = await loadAgenda(eventId);
  if (!agenda) return NextResponse.json({ error: "No fue posible cargar la agenda." }, { status: 502 });
  return NextResponse.json(agenda, { headers: { "Cache-Control": "public, max-age=0, s-maxage=30, stale-while-revalidate=60" } });
}
