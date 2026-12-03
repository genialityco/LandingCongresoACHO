"use client";

import { useEffect, useRef, useState, type FormEvent, type InputHTMLAttributes } from "react";
import { COLOMBIA_CITIES, COUNTRIES } from "@/lib/data/places";
import {
  categoryLabel, createRegistration, REGISTRATION_CATEGORIES, type RegistrationCategory, MemberDebtError, memberInGoodStanding, MemberMissingError, MEMBER_QUOTA_DOC, MEMBERS_COLLECTION, QUOTA_COLLECTION,
  QuotaFullError, type MemberQuota, type RegistrationValues as Values,
} from "@/lib/services/registrations";

const EMAIL_RE = /^[^\s@/]+@[^\s@/]+\.[^\s@/]{2,}$/;
/** Nombres y apellidos: letras (con tildes), espacios, apóstrofos, guiones y puntos; al menos una letra. */
const NAME_RE = /^(?=.*\p{L})[\p{L}\p{M} '’.-]+$/u;
/** Mientras se escribe: quita de nombres y apellidos los números y símbolos que NAME_RE no admite. */
const onlyNameChars = (s: string) => s.replace(/[^\p{L}\p{M} '’.-]/gu, "");

/**
 * El documento es solo numérico (también antes de elegir categoría), como el teléfono.
 * Solo los Miembros ACHO conservan el alfanumérico de su base.
 */
export const numericDocument = (categoria?: string) => categoria !== "miembro";
const onlyDigits = (s: string) => s.replace(/\D/g, "");

// Reexportadas para el código que ya las importaba desde aquí.
export { categoryLabel, REGISTRATION_CATEGORIES, type RegistrationCategory };

/** Pasarela ZonaPagos: pesos para residentes en Colombia, dólares para el resto. */
export const PAYMENT_LINKS = {
  cop: "https://zonapagos.com/t_acho/pagos.asp",
  usd: "https://zonapagos.com/t_achobasUS/pagos.asp",
} as const;

/** Valor de la inscripción para quienes no son Miembros ACHO. */
export const REGISTRATION_FEES: Partial<Record<string, string>> = {
  "no-miembro": "USD $150 / $571.200 pesos m/cte",
  afines: "USD $50 / $190.400 pesos m/cte",
};

/** Link de pago de la inscripción; los Miembros ACHO no pagan por este medio. */
export function paymentLink(categoria?: string, pais?: string) {
  if (categoria !== "afines" && categoria !== "no-miembro") return null;
  return pais === "Colombia" ? { url: PAYMENT_LINKS.cop, currency: "COP" } : { url: PAYMENT_LINKS.usd, currency: "USD" };
}

export const PROFESSIONAL_PROFILES =["Hematología", "Hematología y Oncología", "Fellow", "Medicina Interna", "Medicina General", "Otro"] as const;

/** Solo dígitos; quita el indicativo de Colombia para que "+57 315…" y "315…" sean el mismo número. */
export function normalizePhone(raw: string) {
  const digits = raw.replace(/\D/g, "");
  return digits.length === 12 && digits.startsWith("57") ? digits.slice(2) : digits;
}

/** Documento de identidad: alfanumérico en mayúsculas, sin puntos, guiones ni espacios ("1.020.304-5" → "10203045"). */
export function normalizeDocument(raw: string) {
  return raw
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}
export const DOCUMENT_RE = /^[A-Z0-9]{4,20}$/;

export type RegistrationTexts = {
  selectPlaceholder: string;
  submitLabel: string;
  successMessage: string;
  duplicateMessage: string;
  alreadyRegisteredMessage: string;
  memberMismatchMessage: string;
  memberFoundMessage: string;
  memberDebtMessage: string;
  membersFullMessage: string;
};

export const REGISTRATION_DEFAULTS: RegistrationTexts = {
  selectPlaceholder: "Selecciona…",
  submitLabel: "INSCRIBIRME",
  successMessage: "Tu inscripción al congreso quedó registrada correctamente.",
  duplicateMessage: "No pudimos confirmar la inscripción. Revisa tus datos. Si ya te inscribiste, puedes confirmar el registro con la organización.",
  alreadyRegisteredMessage: "Este documento de identidad ya está inscrito en el congreso. Si necesitas confirmar tu registro, comunícate con la organización.",
  memberMismatchMessage: "El número de identificación no coincide con la categoría de registro seleccionada.",
  memberFoundMessage: "Encontramos tus datos de miembro ACHO. Revísalos antes de continuar.",
  memberDebtMessage: "No es posible realizar tu inscripción como Miembro ACHO porque no te encuentras a paz y salvo con la Asociación. Comunícate con la Asociación al +57 311 5744479 y/o +57 315 5026643.",
  membersFullMessage: "Se agotaron los cupos para Miembros ACHO. Puedes inscribirte en otra categoría.",
};

/** Textos predeterminados de versiones anteriores, guardados en bloques ya publicados: se reemplazan por los actuales. */
const LEGACY_TEXTS = new Set([
  "Ya existe una inscripción con este documento, correo o teléfono, así que no es necesario registrarte de nuevo.",
  "¡Te has registrado en el evento!",
  "Ya te has registrado con anterioridad.",
  "Ya existe un registro con este documento, correo o teléfono.",
  "Tu inscripción al congreso quedó registrada correctamente. No necesitas hacer nada más.",
]);

const EMPTY: Values = { categoria: "", documento: "", nombres: "", apellidos: "", email: "", telefono: "", pais: "", departamento: "", ciudad: "", perfil: "", universidad: "", perfilOtro: "" };

/** Texto acotado y con espacios simples. */
const clean = (v: string, max = 120) => v.trim().replace(/\s+/g, " ").slice(0, max);

/** Busca el municipio en la DIVIPOLA sin importar mayúsculas ni tildes. */
function matchPlace(list: readonly string[], raw?: string) {
  const key = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  const k = key(raw ?? "");
  return k ? (list.find((x) => key(x) === k) ?? "") : "";
}

/** Estado del documento: ya inscrito, disponible (afines/no miembro) o resultado de la búsqueda de miembro. */
type MemberState = "idle" | "checking" | "registered" | "available" | "found" | "missing" | "debt" | "error";

/** ¿El documento ya está inscrito? `null` si no se pudo consultar: la transacción igual rechaza duplicados. */
async function isRegistered(documento: string): Promise<boolean | null> {
  try {
    const res = await fetch("/api/inscripciones/documento", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ documento }),
      cache: "no-store",
    });
    if (!res.ok) return null;
    return ((await res.json()) as { registered?: boolean }).registered === true;
  } catch {
    return null;
  }
}

/**
 * Inscripción al V Congreso y IV Cumbre Iberoamericana de Hematología 2027.
 * Escribe en una transacción `inscritos/{correo}`, `inscritosTelefonos/{teléfono}` e
 * `inscritosDocumentos/{documento}`: las reglas solo permiten crear (nunca sobrescribir),
 * así que si el documento, el correo o el teléfono ya existen el lote completo se rechaza.
 * Si la categoría es «Miembro ACHO», el documento debe existir en `miembrosACHO` y debe quedar cupo
 * en `cupos/miembros`.
 */
export function RegistrationForm({ texts: given, editing }: { texts: Partial<RegistrationTexts>; editing?: boolean }) {
  // Los bloques guardados antes de añadir un texto no lo traen: se completa con los predeterminados.
  const texts = { ...REGISTRATION_DEFAULTS, ...Object.fromEntries(Object.entries(given).filter(([k, v]) => k in REGISTRATION_DEFAULTS && v !== undefined && v !== "" && !LEGACY_TEXTS.has(v as string))) } as RegistrationTexts;
  const [v, setV] = useState<Values>(EMPTY);
  const [state, setState] = useState<"idle" | "sending" | "done" | "rejected" | "error">("idle");
  const [invalid, setInvalid] = useState("");
  const [member, setMember] = useState<MemberState>("idle");
  /** Documento de la última consulta: descarta respuestas que llegan tarde. */
  const lookup = useRef("");
  /** Envío en curso (síncrono, a diferencia de `state`). */
  const submitting = useRef(false);
  /** Cupos de Miembro ACHO agotados: la opción se deshabilita. */
  const [membersFull, setMembersFull] = useState(false);

  useEffect(() => {
    if (editing) return;
    let alive = true;
    let unsubscribe: (() => void) | undefined;
    (async () => {
      try {
        const [{ db }, { doc, onSnapshot }] = await Promise.all([import("@/lib/firebase/client"), import("firebase/firestore")]);
        if (!alive) return;
        unsubscribe = onSnapshot(doc(db, QUOTA_COLLECTION, MEMBER_QUOTA_DOC), { includeMetadataChanges: true }, (snap) => {
          if (snap.metadata.hasPendingWrites) return;
          const quota = snap.data() as MemberQuota | undefined;
          setMembersFull(!snap.metadata.fromCache && !!quota && quota.count >= quota.limit);
        }, () => setMembersFull(false));
      } catch {
        // Si no se puede leer, la transacción de inscripción vuelve a comprobarlo.
      }
    })();
    return () => {
      alive = false;
      unsubscribe?.();
    };
  }, [editing]);

  const set = (patch: Partial<Values>) => setV((prev) => ({ ...prev, ...patch }));

  /**
   * Comprueba primero que el documento no esté inscrito (todas las categorías). Si la categoría
   * es «Miembro ACHO», consulta además la base de miembros y autocompleta los campos disponibles.
   */
  async function checkMember(categoria: string, rawDocument: string): Promise<MemberState> {
    const documento = normalizeDocument(rawDocument);
    if (editing || !categoria || !DOCUMENT_RE.test(documento)) {
      lookup.current = "";
      setMember("idle");
      return "idle";
    }
    const key = `${categoria}:${documento}`;
    lookup.current = key;
    setMember("checking");
    const registered = await isRegistered(documento);
    if (lookup.current !== key) return "idle";
    if (registered) {
      setMember("registered");
      return "registered";
    }
    if (categoria !== "miembro") {
      setMember("available");
      return "available";
    }
    try {
      const [{ db }, { doc, getDocFromServer }] = await Promise.all([import("@/lib/firebase/client"), import("firebase/firestore")]);
      const snap = await getDocFromServer(doc(db, MEMBERS_COLLECTION, documento));
      if (lookup.current !== key) return "idle";
      if (!snap.exists()) {
        setMember("missing");
        return "missing";
      }
      // Miembro que no está a paz y salvo: no puede inscribirse y no se autocompletan sus datos.
      if (!memberInGoodStanding(snap.data())) {
        setMember("debt");
        return "debt";
      }
      const m = snap.data() as Partial<Record<keyof Values, string>>;
      const pais = matchPlace(COUNTRIES, m.pais);
      const departamento = pais === "Colombia" ? matchPlace(Object.keys(COLOMBIA_CITIES), m.departamento) : "";
      const ciudad = departamento ? matchPlace(COLOMBIA_CITIES[departamento], m.ciudad) : "";
      // Un perfil de la base que no está en la lista se lleva a «Otro» con su texto en «¿Cuál?».
      const perfilOtro = m.perfil && !matchPlace(PROFESSIONAL_PROFILES, m.perfil) ? m.perfil.trim() : "";
      const perfil = perfilOtro ? "Otro" : matchPlace(PROFESSIONAL_PROFILES, m.perfil);
      setV((prev) => ({
        ...prev,
        nombres: m.nombres || prev.nombres,
        apellidos: m.apellidos || prev.apellidos,
        email: m.email || prev.email,
        telefono: m.telefono || prev.telefono,
        ...(pais ? { pais, departamento, ciudad } : {}),
        ...(perfil ? { perfil, universidad: perfil === "Fellow" ? m.universidad || prev.universidad : "", perfilOtro } : {}),
      }));
      setMember("found");
      return "found";
    } catch {
      if (lookup.current === key) setMember("error");
      return "error";
    }
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // Bloqueo síncrono: el botón deshabilitado tarda un render en aplicarse, y un doble clic o
    // varios Enter seguidos alcanzarían a lanzar dos envíos (el segundo, rechazado por duplicado,
    // mostraría un error encima de la inscripción exitosa).
    if (submitting.current) return;
    if (editing || new FormData(e.currentTarget).get("_website")) return;
    submitting.current = true;
    try {
      await submit();
    } finally {
      submitting.current = false;
    }
  }

  async function submit() {
    const categoria = v.categoria as RegistrationCategory;
    const documento = normalizeDocument(v.documento);
    const nombres = clean(v.nombres);
    const apellidos = clean(v.apellidos);
    const email = v.email.trim().toLowerCase();
    const telefono = normalizePhone(v.telefono);
    const pais = clean(v.pais);
    const isColombia = pais === "Colombia";
    const departamento = isColombia ? clean(v.departamento) : "";
    const ciudad = isColombia ? clean(v.ciudad) : "";
    const perfil = clean(v.perfil);
    const universidad = perfil === "Fellow" ? clean(v.universidad) : "";
    const perfilOtro = perfil === "Otro" ? clean(v.perfilOtro) : "";

    if (!REGISTRATION_CATEGORIES.some((c) => c.value === categoria)) return setInvalid("Selecciona la categoría de registro.");
    if (categoria === "miembro" && membersFull) return setInvalid(texts.membersFullMessage);
    if (numericDocument(categoria) && !/^[0-9]+$/.test(documento)) return setInvalid("El documento de identidad solo puede tener números.");
    if (!DOCUMENT_RE.test(documento)) return setInvalid("Escribe un documento de identidad válido (solo letras y números).");
    if (nombres.length < 2) return setInvalid("Escribe tus nombres.");
    if (!NAME_RE.test(nombres)) return setInvalid("Los nombres solo pueden tener letras.");
    if (apellidos.length < 2) return setInvalid("Escribe tus apellidos.");
    if (!NAME_RE.test(apellidos)) return setInvalid("Los apellidos solo pueden tener letras.");
    if (!EMAIL_RE.test(email) || email.length > 200) return setInvalid("Escribe un correo electrónico válido (debe incluir @).");
    if (!/^[0-9]{7,15}$/.test(telefono)) return setInvalid("Escribe un número de teléfono válido (solo números).");
    if (!pais) return setInvalid("Selecciona tu país.");
    if (isColombia && (!departamento || !ciudad)) return setInvalid("Selecciona el departamento y la ciudad.");
    if (!perfil) return setInvalid("Selecciona tu perfil profesional.");
    if (perfil === "Fellow" && universidad.length < 2) return setInvalid("Indica la universidad del programa.");
    if (perfil === "Otro" && perfilOtro.length < 2) return setInvalid("Indica cuál es tu perfil profesional.");

    setInvalid("");
    setState("sending");
    const checked = (member === "found" || member === "available") && lookup.current === `${categoria}:${documento}`;
    const result = checked ? member : await checkMember(categoria, documento);
    if (result === "registered" || result === "missing" || result === "debt") return setState("idle");
    if (categoria === "miembro" && result !== "found") return setState("error");
    try {
      const { db } = await import("@/lib/firebase/client");
      await createRegistration(db, {
        categoria, documento, nombres, apellidos, email, telefono, pais,
        departamento, ciudad, perfil, universidad, perfilOtro,
        source: window.location.pathname.slice(0, 120) || "/",
      });
      lookup.current = "";
      setV({ ...v, categoria, documento, nombres, email });
      setState("done");
    } catch (err) {
      if (err instanceof QuotaFullError) {
        setMembersFull(true);
        set({ categoria: "" });
        setMember("idle");
        return setState("idle");
      }
      if (err instanceof MemberMissingError) {
        setMember("missing");
        return setState("idle");
      }
      if (err instanceof MemberDebtError) {
        setMember("debt");
        return setState("idle");
      }
      // Firestore usa el mismo código para duplicados y otros rechazos de reglas.
      setState((err as { code?: string }).code === "permission-denied" ? "rejected" : "error");
    }
  }

  if (state === "done") {
    const summary = [
      ["Categoría", categoryLabel(v.categoria)],
      ["Documento", normalizeDocument(v.documento)],
      ["Correo", v.email.trim().toLowerCase()],
    ];
    const payment = paymentLink(v.categoria, clean(v.pais));
    return (
      <div className="lp-registration-status" role="status">
        <p className="lp-registration-status-title">¡Inscripción completada, {clean(v.nombres).split(" ")[0]}!</p>
        <p>{texts.successMessage}</p>
        <dl>
          {summary.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        {payment ? (
          <>
            <p>
              Para finalizar, realiza el pago de tu inscripción {payment.currency === "COP" ? "en pesos colombianos" : "en dólares (USD)"}.
            </p>
            <a className="lp-registration-pay" href={payment.url} target="_blank" rel="noopener noreferrer">
              Pagar inscripción
            </a>
          </>
        ) : null}
        <button
          type="button"
          onClick={() => {
            setV(EMPTY);
            setMember("idle");
            lookup.current = "";
            setState("idle");
          }}
        >
          Inscribir a otra persona
        </button>
      </div>
    );
  }

  /** Mientras se guarda, los campos quedan bloqueados para que lo enviado sea lo que se ve. */
  const busy = state === "sending";

  const select = (name: keyof Values, label: string, options: readonly (string | { value: string; label: string; disabled?: boolean })[], wide = false, onChange?: (value: string) => void) => (
    <label className={wide ? "is-wide" : undefined}>
      <span>{label}</span>
      <select name={name} required disabled={busy} value={v[name]} onChange={(e) => (onChange ? onChange(e.target.value) : set({ [name]: e.target.value }))}>
        <option value="" disabled>
          {texts.selectPlaceholder}
        </option>
        {options.map((o) =>
          typeof o === "string" ? (
            <option key={o}>{o}</option>
          ) : (
            <option key={o.value} value={o.value} disabled={o.disabled}>
              {o.label}
            </option>
          ),
        )}
      </select>
    </label>
  );

  const input = (name: keyof Values, label: string, props: InputHTMLAttributes<HTMLInputElement> = {}, wide = false) => (
    <label className={wide ? "is-wide" : undefined}>
      <span>{label}</span>
      <input type="text" name={name} required disabled={busy} maxLength={120} value={v[name]} onChange={(e) => set({ [name]: e.target.value })} {...props} />
    </label>
  );

  const countries = ["Colombia", ...COUNTRIES.filter((c) => c !== "Colombia")];

  return (
    <form className="lp-registration-form" onSubmit={onSubmit} noValidate>
      {select(
        "categoria",
        "Categoría de registro",
        REGISTRATION_CATEGORIES.map((c) =>
          c.value === "miembro" && membersFull
            ? { ...c, label: `${c.label} — cupos agotados`, disabled: true }
            : REGISTRATION_FEES[c.value] ? { ...c, label: `${c.label} — ${REGISTRATION_FEES[c.value]}` } : c,
        ),
        true,
        (categoria) => {
          const documento = numericDocument(categoria) ? onlyDigits(v.documento) : v.documento;
          set({ categoria, documento });
          void checkMember(categoria, documento);
        },
      )}
      {REGISTRATION_FEES[v.categoria] ? (
        <p className="lp-registration-note is-wide" role="status">
          Valor de la inscripción: {REGISTRATION_FEES[v.categoria]}. Al finalizar el registro encontrarás el enlace de pago.
        </p>
      ) : null}
      {membersFull ? (
        <p className="lp-registration-note is-wide" role="status">
          {texts.membersFullMessage}
        </p>
      ) : null}
      {input(
        "documento",
        "Documento de identidad",
        {
          maxLength: 30,
          autoComplete: "off",
          placeholder: "Número de documento",
          inputMode: numericDocument(v.categoria) ? "numeric" : "text",
          onChange: (e) => {
            // Afines y No Miembros: solo números (al pegar «1.020.304-5» quedan los dígitos).
            set({ documento: numericDocument(v.categoria) ? onlyDigits(e.target.value) : e.target.value });
            if (member !== "idle") {
              lookup.current = "";
              setMember("idle");
            }
          },
          onBlur: (e) => void checkMember(v.categoria, e.target.value),
          "aria-invalid": member === "missing" || member === "registered" || member === "debt" || undefined,
        },
        true,
      )}
      {member === "checking" ? (
        <p className="lp-registration-note is-wide" role="status">
          {v.categoria === "miembro" ? "Verificando el documento en la base de miembros ACHO…" : "Verificando el documento…"}
        </p>
      ) : member === "registered" ? (
        <p className="lp-registration-error is-wide" role="alert">
          {texts.alreadyRegisteredMessage}
        </p>
      ) : member === "found" ? (
        <p className="lp-registration-note is-wide" role="status">
          {texts.memberFoundMessage}
        </p>
      ) : member === "debt" ? (
        <p className="lp-registration-error is-wide" role="alert">
          {texts.memberDebtMessage}
        </p>
      ) : member === "missing" ? (
        <p className="lp-registration-error is-wide" role="alert">
          {texts.memberMismatchMessage}
        </p>
      ) : member === "error" ? (
        <p className="lp-registration-error is-wide" role="alert">
          No se pudo verificar la membresía. Inténtalo de nuevo.
        </p>
      ) : null}
      {input("nombres", "Nombres", { autoComplete: "given-name", placeholder: "Nombres", onChange: (e) => set({ nombres: onlyNameChars(e.target.value) }) })}
      {input("apellidos", "Apellidos", { autoComplete: "family-name", placeholder: "Apellidos", onChange: (e) => set({ apellidos: onlyNameChars(e.target.value) }) })}
      {input("email", "Correo electrónico", { type: "email", autoComplete: "email", maxLength: 200, placeholder: "ejemplo@ejemplo.com" })}
      {input("telefono", "Teléfono", {
        type: "tel",
        autoComplete: "tel",
        inputMode: "numeric",
        // Holgado para que al pegar «+57 315 123 4567» no se corte el último dígito; se guardan solo los números.
        maxLength: 25,
        placeholder: "Número de teléfono",
        onChange: (e) => set({ telefono: e.target.value.replace(/\D/g, "").slice(0, 15) }),
      })}
      {select("pais", "País", countries, true, (pais) => set({ pais, departamento: "", ciudad: "" }))}
      {v.pais === "Colombia" ? (
        <>
          {select("departamento", "Departamento", Object.keys(COLOMBIA_CITIES), false, (departamento) => set({ departamento, ciudad: "" }))}
          <label>
            <span>Ciudad</span>
            <select name="ciudad" required value={v.ciudad} disabled={!v.departamento || busy}onChange={(e) => set({ ciudad: e.target.value })}>
              <option value="" disabled>
                {v.departamento ? texts.selectPlaceholder : "Primero elige el departamento"}
              </option>
              {(COLOMBIA_CITIES[v.departamento] ?? []).map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
        </>
      ) : null}
      {select("perfil", "Perfil profesional", PROFESSIONAL_PROFILES, true)}
      {v.perfil === "Fellow" ? input("universidad", "Indique Universidad del programa", { placeholder: "Universidad" }, true) : null}
      {v.perfil === "Otro" ? input("perfilOtro", "¿Cuál?", { placeholder: "Perfil profesional" }, true) : null}
      <input type="text" name="_website" tabIndex={-1} autoComplete="off" aria-hidden style={{ position: "absolute", left: -9999 }} />
      {invalid ? (
        <p className="lp-registration-error is-wide" role="alert">
          {invalid}
        </p>
      ) : null}
      {state === "error" || state === "rejected" ? (
        <p className="lp-registration-error is-wide" role="alert">
          {state === "rejected" ? texts.duplicateMessage : "No se pudo completar la inscripción. Inténtalo de nuevo."}
        </p>
      ) : null}
      <button type="submit" className="is-wide" disabled={state === "sending" || member === "checking"}>
        {state === "sending" ? "Enviando…" : texts.submitLabel}
      </button>
    </form>
  );
}
