import "server-only";
import { cacheLife, cacheTag } from "next/cache";

/**
 * Agenda del congreso leída del backend de GEN (la misma que se edita en su administrador).
 * La caché es corta (30 s) para que los cambios hechos allí aparezcan en la landing sin
 * publicar nada aquí. Se normaliza a datos planos con las horas ya formateadas en la zona
 * horaria del evento, así el cliente no depende de la zona horaria del visitante.
 */
const API_URL = (process.env.AGENDA_API_URL || "https://achoapi.geniality.com.co").replace(/\/+$/, "");
/** Evento por defecto; el bloque Agenda puede indicar otro. */
export const DEFAULT_AGENDA_EVENT_ID = process.env.AGENDA_EVENT_ID || "6b117fe2c742b5bf269d8226";
export const EVENT_TIME_ZONE = "America/Bogota";
export const AGENDA_TAG = "event-agenda";
const OBJECT_ID = /^[a-f0-9]{24}$/i;

type VisibleRoom = { match: RegExp; label: string };

const SALON_1: VisibleRoom = { match: /\bsal[oó]n 1\b/i, label: "Salón 1 - Congreso Nacional" };
const SALON_2_CUMBRE: VisibleRoom = { match: /\bsal[oó]n 2\b/i, label: "Salón 2 - Cumbre Iberoamericana" };
const SALON_2_CONGRESO: VisibleRoom = { ...SALON_2_CUMBRE, label: "Salón 2 - Congreso Nacional" };
/** Lugares que no son salones (acreditaciones…): la sesión es general y no crea opción de filtro. */
const GENERAL_PLACE = /^planta baja$/i;

/**
 * Salones visibles por evento y día (YYYY-MM-DD), con el nombre que se muestra en la landing.
 * En un día listado aquí solo salen estos salones: las sesiones de los demás se ocultan (las
 * generales se mantienen). Una sesión conjunta («Salón 1 y Salón 2») pertenece a ambos.
 * Un día sin listar muestra todos los suyos.
 */
const VISIBLE_ROOMS: Record<string, Record<string, VisibleRoom[]>> = {
  "6b117fe2c742b5bf269d8226": {
    "2027-04-22": [SALON_1, SALON_2_CUMBRE],
    "2027-04-23": [SALON_1, SALON_2_CONGRESO],
    "2027-04-24": [SALON_1, SALON_2_CONGRESO],
  },
};

export type AgendaSpeaker = { id: string; name: string; image: string; location: string };

export type AgendaSession = {
  id: string;
  title: string;
  /** Milisegundos epoch, para resaltar la sesión en curso en el cliente. */
  start: number;
  end: number;
  /** "08:00" en la hora del evento. */
  startLabel: string;
  endLabel: string;
  /** Lugar que se muestra en la sesión. */
  room: string;
  /** Salones del filtro a los que pertenece; vacío = general (se ve con cualquier filtro). */
  rooms: string[];
  type: string;
  module: string;
  moderator: string;
  speakers: AgendaSpeaker[];
  subSessions: AgendaSession[];
};

export type AgendaDay = { key: string; label: string; shortLabel: string; sessions: AgendaSession[]; rooms: string[] };

export type Agenda = { eventName: string; days: AgendaDay[] };

type RawSpeaker = { _id?: string; names?: string; imageUrl?: string; location?: string } | string | null;
type RawModule = { title?: string; moderator?: string } | string | null;
type RawSession = {
  _id?: string;
  title?: string;
  startDateTime?: string;
  endDateTime?: string;
  room?: string;
  typeSession?: string;
  moduleId?: RawModule;
  speakers?: RawSpeaker[];
  subSessions?: RawSession[];
};
export type RawAgenda = { eventId?: { name?: string } | string; sessions?: RawSession[] };

const timeFmt = new Intl.DateTimeFormat("es-CO", { timeZone: EVENT_TIME_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const dayKeyFmt = new Intl.DateTimeFormat("en-CA", { timeZone: EVENT_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
const dayLabelFmt = new Intl.DateTimeFormat("es-CO", { timeZone: EVENT_TIME_ZONE, weekday: "long", day: "numeric", month: "long" });
const dayShortFmt = new Intl.DateTimeFormat("es-CO", { timeZone: EVENT_TIME_ZONE, weekday: "short", day: "numeric", month: "short" });

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

function toSpeaker(raw: RawSpeaker, i: number): AgendaSpeaker | null {
  // Si el backend no hizo populate llega solo el id: no hay nada que mostrar.
  if (!raw || typeof raw === "string" || !text(raw.names)) return null;
  return { id: raw._id || String(i), name: text(raw.names), image: text(raw.imageUrl), location: text(raw.location) };
}

function toSession(raw: RawSession, i: number): AgendaSession | null {
  const start = Date.parse(raw.startDateTime ?? "");
  const end = Date.parse(raw.endDateTime ?? "");
  if (!text(raw.title) || Number.isNaN(start)) return null;
  const mod = raw.moduleId && typeof raw.moduleId === "object" ? raw.moduleId : null;
  return {
    id: raw._id || String(i),
    title: text(raw.title),
    start,
    end: Number.isNaN(end) ? start : end,
    startLabel: timeFmt.format(start),
    endLabel: Number.isNaN(end) ? "" : timeFmt.format(end),
    room: text(raw.room),
    rooms: text(raw.room) ? [text(raw.room)] : [],
    type: text(raw.typeSession),
    module: text(mod?.title),
    moderator: text(mod?.moderator),
    speakers: (raw.speakers ?? []).map(toSpeaker).filter((s): s is AgendaSpeaker => !!s),
    subSessions: sortSessions((raw.subSessions ?? []).map(toSession).filter((s): s is AgendaSession => !!s)),
  };
}

function sortSessions(list: AgendaSession[]) {
  return list.sort((a, b) => a.start - b.start || a.end - b.end);
}

/** Deja solo los salones visibles de ese día (si está configurado) y les pone su nombre público. */
function applyVisibleRooms(sessions: AgendaSession[], visible?: VisibleRoom[]): AgendaSession[] {
  if (!visible) return sessions;
  return sessions.flatMap((s) => {
    const rooms = visible.filter((v) => v.match.test(s.room)).map((v) => v.label);
    if (!rooms.length && s.room && !GENERAL_PLACE.test(s.room)) return [];
    // Las conjuntas se muestran abreviadas: «Salón 1 y Salón 2».
    const room = rooms.length > 1 ? rooms.map((r) => r.split(" - ")[0]).join(" y ") : (rooms[0] ?? s.room);
    return [{ ...s, room, rooms, subSessions: applyVisibleRooms(s.subSessions, visible) }];
  });
}

/** Normaliza la agenda del backend: agrupa por día y calcula los salones de cada uno. */
export function buildAgenda(raw: RawAgenda | undefined, eventId: string): Agenda {
  const sessions = sortSessions((raw?.sessions ?? []).map(toSession).filter((s): s is AgendaSession => !!s));

  const days = new Map<string, AgendaDay>();
  for (const s of sessions) {
    const key = dayKeyFmt.format(s.start);
    let day = days.get(key);
    if (!day) {
      day = { key, label: capitalize(dayLabelFmt.format(s.start)), shortLabel: capitalize(dayShortFmt.format(s.start).replace(/\./g, "")), sessions: [], rooms: [] };
      days.set(key, day);
    }
    day.sessions.push(s);
  }

  for (const day of days.values()) {
    day.sessions = applyVisibleRooms(day.sessions, VISIBLE_ROOMS[eventId]?.[day.key]);
    const rooms = new Set(day.sessions.flatMap((s) => [s, ...s.subSessions]).flatMap((s) => s.rooms));
    day.rooms = [...rooms].sort((a, b) => a.localeCompare(b, "es", { numeric: true }));
  }

  return { eventName: raw && typeof raw.eventId === "object" ? text(raw.eventId?.name) : "", days: [...days.values()] };
}

/** Devuelve la agenda agrupada por día, o null si el id no es válido o el backend no responde. */
export async function loadAgenda(eventId: string = DEFAULT_AGENDA_EVENT_ID): Promise<Agenda | null> {
  "use cache";
  cacheTag(AGENDA_TAG);
  if (!OBJECT_ID.test(eventId)) return null;
  cacheLife({ stale: 30, revalidate: 30, expire: 3600 });
  let json: { data?: { items?: RawAgenda[] } };
  try {
    const res = await fetch(`${API_URL}/agendas/search?eventId=${encodeURIComponent(eventId)}&limit=1`, { headers: { accept: "application/json" } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    json = await res.json();
  } catch (error) {
    console.error("[agenda] No se pudo leer la agenda del backend", error);
    return null;
  }

  // Sin agenda creada el backend responde { status: "error" } sin data: agenda vacía.
  return buildAgenda(json.data?.items?.[0], eventId);
}
