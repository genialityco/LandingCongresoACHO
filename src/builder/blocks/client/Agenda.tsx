"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { Clock, MapPin, User } from "lucide-react";
import type { Agenda, AgendaSession } from "@/lib/services/agenda";

const EVENT_TIME_ZONE = "America/Bogota";
const ALL = "";

/** Fecha de hoy (YYYY-MM-DD) en la zona horaria del evento. */
function todayKey() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: EVENT_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

function matchesRoom(s: AgendaSession, room: string) {
  // Las sesiones sin salón son generales (acreditación, receso…): se ven con cualquier filtro.
  return !room || !s.rooms.length || s.rooms.includes(room) || s.subSessions.some((c) => c.rooms.includes(room));
}

function Time({ s }: { s: AgendaSession }) {
  return (
    <span className="lp-agenda-time">
      {s.startLabel}
      {s.endLabel && s.endLabel !== s.startLabel ? <> – {s.endLabel}</> : null}
    </span>
  );
}

function Speakers({ s }: { s: AgendaSession }) {
  if (!s.speakers.length) return null;
  return (
    <ul className="lp-agenda-speakers">
      {s.speakers.map((sp) => (
        <li key={sp.id}>
          {sp.image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={sp.image} alt="" loading="lazy" />
          ) : (
            <span className="lp-agenda-avatar" aria-hidden>
              <User size={14} />
            </span>
          )}
          <span>
            {sp.name}
            {sp.location ? <small>{sp.location}</small> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** "1" / "2" para Salón 1 / Salón 2: el CSS les da su color. */
const roomKey = (name: string) => /^sal[oó]n\s+([12])\b/i.exec(name)?.[1];

/** Franja horaria: una sesión general a todo el ancho, o las sesiones simultáneas de cada salón. */
type Slot = { id: string; start: number; end: number; startLabel: string; endLabel: string; general: AgendaSession | null; byRoom: Map<string, AgendaSession[]> };

/**
 * Agrupa las sesiones del día en franjas: las de distintos salones que se cruzan en horario
 * quedan en la misma fila. Las generales (sin salón o en todos los salones) van solas.
 */
function buildSlots(sessions: AgendaSession[], rooms: string[]): Slot[] {
  const slots: Slot[] = [];
  let current: Slot | null = null;
  for (const s of sessions) {
    const cols = rooms.filter((r) => s.rooms.includes(r));
    if (!cols.length || cols.length === rooms.length) {
      slots.push({ id: s.id, start: s.start, end: s.end, startLabel: s.startLabel, endLabel: s.endLabel, general: s, byRoom: new Map() });
      current = null;
      continue;
    }
    if (!current || s.start >= current.end) {
      current = { id: s.id, start: s.start, end: s.end, startLabel: s.startLabel, endLabel: s.endLabel, general: null, byRoom: new Map() };
      slots.push(current);
    } else if (s.end > current.end) {
      current.end = s.end;
      current.endLabel = s.endLabel;
    }
    for (const r of cols) current.byRoom.set(r, [...(current.byRoom.get(r) ?? []), s]);
  }
  return slots;
}

function SessionCard({ s, room, slot, now }: { s: AgendaSession; room: string; slot: Slot; now: number | null }) {
  const live = (x: AgendaSession) => now !== null && now >= x.start && now < x.end;
  const subs = room ? s.subSessions.filter((c) => !c.rooms.length || c.rooms.includes(room)) : s.subSessions;
  // La hora de la franja ya se ve en la fila: solo se repite si esta sesión tiene otra.
  const ownTime = s.start !== slot.start || s.end !== slot.end;
  return (
    <article className={`lp-agenda-item${live(s) ? " is-live" : ""}`}>
      <div className="lp-agenda-meta">
        {live(s) ? <span className="lp-agenda-live">En curso</span> : null}
        {ownTime ? (
          <span className="lp-agenda-own-time">
            <Clock size={12} aria-hidden /> <Time s={s} />
          </span>
        ) : null}
        {s.type ? <span className="lp-agenda-tag">{s.type}</span> : null}
        {s.room && s.room !== room ? (
          <span className="lp-agenda-room">
            <MapPin size={13} aria-hidden /> {s.room}
          </span>
        ) : null}
      </div>
      <h4>{s.title}</h4>
      {s.module ? (
        <p className="lp-agenda-module">
          {s.module}
          {s.moderator ? <> · Modera: {s.moderator}</> : null}
        </p>
      ) : null}
      <Speakers s={s} />
      {subs.length ? (
        <ol className="lp-agenda-subs">
          {subs.map((c) => (
            <li key={c.id} className={live(c) ? "is-live" : undefined}>
              <Time s={c} />
              <div>
                <p className="lp-agenda-sub-title">{c.title}</p>
                {c.room && c.room !== room && c.room !== s.room ? (
                  <span className="lp-agenda-room">
                    <MapPin size={12} aria-hidden /> {c.room}
                  </span>
                ) : null}
                <Speakers s={c} />
              </div>
            </li>
          ))}
        </ol>
      ) : null}
    </article>
  );
}

function Schedule({ sessions, rooms, filterRoom, now }: { sessions: AgendaSession[]; rooms: string[]; filterRoom: string; now: number | null }) {
  if (!sessions.length) {
    return <p className="lp-agenda-empty">No hay actividades{filterRoom ? " en este salón" : ""} para el día seleccionado.</p>;
  }
  const slots = buildSlots(sessions, rooms);
  const cols = { "--lp-agenda-cols": Math.max(rooms.length, 1) } as CSSProperties;

  return (
    <div className="lp-agenda-schedule" style={cols}>
      {rooms.length > 1 ? (
        <div className="lp-agenda-columns" aria-hidden>
          {rooms.map((r) => (
            <span key={r} className="lp-agenda-room-heading" data-room={roomKey(r)}>
              <MapPin size={17} /> {r}
            </span>
          ))}
        </div>
      ) : null}
      <ol className="lp-agenda-list">
        {slots.map((slot) => (
          <li key={slot.id} className="lp-agenda-slot">
            <div className="lp-agenda-when">
              <Clock size={15} aria-hidden />
              <span className="lp-agenda-time">
                {slot.startLabel}
                {slot.endLabel && slot.endLabel !== slot.startLabel ? <> – {slot.endLabel}</> : null}
              </span>
            </div>
            <div className="lp-agenda-cells">
              {slot.general ? (
                <div className="lp-agenda-cell is-general">
                  <SessionCard s={slot.general} room={filterRoom} slot={slot} now={now} />
                </div>
              ) : (
                rooms.map((r) => {
                  const list = slot.byRoom.get(r) ?? [];
                  return (
                    <div key={r} className={`lp-agenda-cell${list.length ? "" : " is-empty"}`} data-room={roomKey(r)}>
                      {list.length ? <span className="lp-agenda-cell-room">{r}</span> : null}
                      {list.map((s) => (
                        <SessionCard key={s.id} s={s} room={r} slot={slot} now={now} />
                      ))}
                    </div>
                  );
                })
              )}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

export type AgendaClientProps = { eventId: string; showRoomFilter: boolean; note: string; emptyText: string };

/**
 * Agenda en vivo desde el backend de GEN (vía /api/agenda). Se carga en el navegador para
 * funcionar igual en el editor y en la landing; los cambios del administrador de GEN
 * aparecen en menos de un minuto sin volver a publicar la página.
 */
export function AgendaClient({ eventId, showRoomFilter, note, emptyText }: AgendaClientProps) {
  const [agenda, setAgenda] = useState<Agenda | null>(null);
  const [failed, setFailed] = useState(false);
  const [dayKey, setDayKey] = useState("");
  const [selectedRoom, setRoom] = useState(ALL);
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    setAgenda(null);
    setFailed(false);
    fetch(`/api/agenda?eventId=${encodeURIComponent(eventId || "")}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? (r.json() as Promise<Agenda>) : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((a) => {
        setAgenda(a);
        // Durante el congreso abre el día en curso.
        const today = todayKey();
        setDayKey(a.days.some((d) => d.key === today) ? today : (a.days[0]?.key ?? ""));
      })
      .catch((e) => {
        if (e?.name !== "AbortError") setFailed(true);
      });
    return () => ctrl.abort();
  }, [eventId]);

  // Hora actual solo en el cliente, para resaltar lo que está pasando.
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  if (failed) return <p className="lp-agenda-empty">No fue posible cargar la agenda. Intenta de nuevo en unos minutos.</p>;
  if (!agenda) return <p className="lp-agenda-loading" aria-busy="true">Cargando agenda…</p>;

  const { days } = agenda;
  const day = days.find((d) => d.key === dayKey) ?? days[0];
  if (!day) return <p className="lp-agenda-empty">{emptyText || "La agenda se publicará muy pronto."}</p>;

  // Cada día tiene sus salones: si el elegido no existe en este día se muestran todos.
  const { rooms } = day;
  const canFilterRooms = showRoomFilter && rooms.length > 1;
  const room = canFilterRooms && rooms.includes(selectedRoom) ? selectedRoom : ALL;
  const visibleRooms = room ? [room] : rooms;

  return (
    <>
      {note ? <p className="lp-agenda-note">{note}</p> : null}
      <div className="lp-agenda-days" role="tablist" aria-label="Días del evento">
        {days.map((d) => (
          <button
            key={d.key}
            type="button"
            role="tab"
            aria-selected={d.key === day.key}
            className={d.key === day.key ? "is-active" : undefined}
            onClick={() => setDayKey(d.key)}
          >
            <span className="lp-agenda-day-long">{d.label}</span>
            <span className="lp-agenda-day-short">{d.shortLabel}</span>
          </button>
        ))}
      </div>

      {canFilterRooms ? (
        <div className="lp-agenda-rooms" aria-label="Filtrar por salón">
          {[ALL, ...rooms].map((r) => (
            <button key={r || "all"} type="button" aria-pressed={r === room} className={r === room ? "is-active" : undefined} onClick={() => setRoom(r)}>
              {r || "Todos los salones"}
            </button>
          ))}
        </div>
      ) : null}

      <div role="tabpanel" aria-label={day.label}>
        <Schedule sessions={day.sessions.filter((s) => matchesRoom(s, room))} rooms={visibleRooms} filterRoom={room} now={now} />
      </div>
    </>
  );
}
