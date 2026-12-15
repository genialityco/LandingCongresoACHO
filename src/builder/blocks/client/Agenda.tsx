"use client";

import { useEffect, useState } from "react";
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
  const room = rooms.includes(selectedRoom) ? selectedRoom : ALL;
  const sessions = day.sessions.filter((s) => matchesRoom(s, room));
  const live = (s: AgendaSession) => now !== null && now >= s.start && now < s.end;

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

      {showRoomFilter && rooms.length > 1 ? (
        <div className="lp-agenda-rooms" aria-label="Filtrar por salón">
          {[ALL, ...rooms].map((r) => (
            <button key={r || "all"} type="button" aria-pressed={r === room} className={r === room ? "is-active" : undefined} onClick={() => setRoom(r)}>
              {r || "Todos los salones"}
            </button>
          ))}
        </div>
      ) : null}

      <div role="tabpanel" aria-label={day.label}>
        {sessions.length === 0 ? (
          <p className="lp-agenda-empty">No hay actividades en este salón para el día seleccionado.</p>
        ) : (
          <ol className="lp-agenda-list">
            {sessions.map((s) => {
              const subs = room ? s.subSessions.filter((c) => !c.rooms.length || c.rooms.includes(room)) : s.subSessions;
              return (
                <li key={s.id} className={`lp-agenda-item${live(s) ? " is-live" : ""}`}>
                  <div className="lp-agenda-when">
                    <Clock size={15} aria-hidden />
                    <Time s={s} />
                  </div>
                  <div className="lp-agenda-body">
                    <div className="lp-agenda-meta">
                      {live(s) ? <span className="lp-agenda-live">En curso</span> : null}
                      {s.type ? <span className="lp-agenda-tag">{s.type}</span> : null}
                      {s.room ? (
                        <span className="lp-agenda-room">
                          <MapPin size={13} aria-hidden /> {s.room}
                        </span>
                      ) : null}
                    </div>
                    <h3>{s.title}</h3>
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
                              {c.room && c.room !== s.room ? (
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
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </>
  );
}
