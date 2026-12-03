import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { LandingShell } from "@/builder/site/LandingShell";
import { loadPublicSettings } from "@/lib/public/load";
import { loadAgenda } from "@/lib/services/agenda";
import { AgendaView } from "./AgendaView";

/**
 * Agenda pública del congreso, con la navbar y el footer globales de la landing.
 * Los datos vienen del backend de GEN (ver `loadAgenda`), así que se editan desde su
 * administrador y no desde el constructor de páginas.
 */
export async function generateMetadata(): Promise<Metadata> {
  await connection();
  const { site } = await loadPublicSettings();
  return {
    title: site.siteName ? `Agenda · ${site.siteName}` : "Agenda",
    description: "Programación académica del congreso por día y salón.",
  };
}

async function Content() {
  // Se resuelve por petición (los datos siguen cacheados), así el build no consulta
  // Firestore ni el backend.
  await connection();
  const [settings, agenda] = await Promise.all([loadPublicSettings(), loadAgenda()]);
  return (
    // Con navbar transparente el título quedaría debajo de ella: aquí siempre sólida.
    <LandingShell settings={settings} overrides={{ navbar: "solid" }}>
      <section className="lp-section lp-contained lp-agenda">
        <div className="lp-section-inner">
          <header className="lp-agenda-header">
            <p className="lp-subtitle">Programación</p>
            <h1>Agenda</h1>
            {agenda?.eventName ? <p className="lp-agenda-lead">{agenda.eventName}</p> : null}
            <p className="lp-agenda-note">Horarios en hora de Colombia (GMT-5).</p>
          </header>
          {agenda ? <AgendaView agenda={agenda} /> : <p className="lp-agenda-empty">No fue posible cargar la agenda. Intenta de nuevo en unos minutos.</p>}
        </div>
      </section>
    </LandingShell>
  );
}

export default function AgendaPage() {
  return (
    <Suspense fallback={<div className="min-h-screen" aria-busy="true" />}>
      <Content />
    </Suspense>
  );
}
