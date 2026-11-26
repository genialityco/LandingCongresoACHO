"use client";

import { useEffect, useRef, useState, type FormEvent, type InputHTMLAttributes } from "react";
import { COLOMBIA_CITIES, COUNTRIES } from "@/lib/data/places";

export const REGISTRATIONS_COLLECTION = "inscritos";
export const REGISTRATION_PHONES_COLLECTION = "inscritosTelefonos";
export const REGISTRATION_DOCUMENTS_COLLECTION = "inscritosDocumentos";
/** Base de miembros ACHO: `miembrosACHO/{documento}`. El público solo puede leer un documento por su id. */
export const MEMBERS_COLLECTION = "miembrosACHO";
/**
 * Cupos de la categoría «Miembro ACHO»: `cupos/miembros` = { count, limit, ultimo }.
 * Cada inscripción de miembro suma 1 en la misma transacción; las reglas impiden pasar de `limit`.
 */
export const QUOTA_COLLECTION = "cupos";
export const MEMBER_QUOTA_DOC = "miembros";
/** Cupos por defecto si el administrador aún no los ha configurado (debe coincidir con firestore.rules). */
export const MEMBER_QUOTA_DEFAULT = 50;
export type MemberQuota = { count: number; limit: number; ultimo?: string };
const EMAIL_RE = /^[^\s@/]+@[^\s@/]+\.[^\s@/]{2,}$/;

/** Categorías de registro. El valor se guarda en Firestore y las reglas lo validan. */
export const REGISTRATION_CATEGORIES = [
  { value: "miembro", label: "Miembro ACHO (Emérito, Número o Adherente a paz y salvo)" },
  { value: "afines", label: "Enfermeros, Estudiantes de Medicina y otras afines" },
  { value: "no-miembro", label: "No Miembros ACHO" },
] as const;
export type RegistrationCategory = (typeof REGISTRATION_CATEGORIES)[number]["value"];
export const categoryLabel = (v?: string) => REGISTRATION_CATEGORIES.find((c) => c.value === v)?.label ?? v ?? "";

export const PROFESSIONAL_PROFILES = ["Hematología", "Hematología y Oncología", "Fellow", "Medicina Interna", "Medicina General", "Otro"] as const;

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
  memberMismatchMessage: string;
  memberFoundMessage: string;
  membersFullMessage: string;
};

export const REGISTRATION_DEFAULTS: RegistrationTexts = {
  selectPlaceholder: "Selecciona…",
  submitLabel: "INSCRIBIRME",
  successMessage: "Tu inscripción al congreso quedó registrada correctamente.",
  duplicateMessage: "Ya existe una inscripción con este documento, correo o teléfono, así que no es necesario registrarte de nuevo.",
  memberMismatchMessage: "El número de identificación no coincide con la categoría de registro seleccionada.",
  memberFoundMessage: "Encontramos tus datos de miembro ACHO. Revísalos antes de continuar.",
  membersFullMessage: "Se agotaron los cupos para Miembros ACHO. Puedes inscribirte en otra categoría.",
};

class QuotaFullError extends Error {}

/** Textos predeterminados de versiones anteriores, guardados en bloques ya publicados: se reemplazan por los actuales. */
const LEGACY_TEXTS = new Set(["¡Te has registrado en el evento!", "Ya te has registrado con anterioridad.", "Ya existe un registro con este documento, correo o teléfono.", "Tu inscripción al congreso quedó registrada correctamente. No necesitas hacer nada más."]);

type Values = {
  categoria: string;
  documento: string;
  nombres: string;
  apellidos: string;
  email: string;
  telefono: string;
  pais: string;
  departamento: string;
  ciudad: string;
  perfil: string;
  universidad: string;
  perfilOtro: string;
};
const EMPTY: Values = { categoria: "", documento: "", nombres: "", apellidos: "", email: "", telefono: "", pais: "", departamento: "", ciudad: "", perfil: "", universidad: "", perfilOtro: "" };

/** Texto acotado y con espacios simples. */
const clean = (v: string, max = 120) => v.trim().replace(/\s+/g, " ").slice(0, max);

/** Busca el municipio en la DIVIPOLA sin importar mayúsculas ni tildes. */
function matchPlace(list: readonly string[], raw?: string) {
  const key = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  const k = key(raw ?? "");
  return k ? (list.find((x) => key(x) === k) ?? "") : "";
}

type MemberState = "idle" | "checking" | "found" | "missing" | "error";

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
  const [state, setState] = useState<"idle" | "sending" | "done" | "already" | "error">("idle");
  const [invalid, setInvalid] = useState("");
  const [member, setMember] = useState<MemberState>("idle");
  /** Documento de la última consulta: descarta respuestas que llegan tarde. */
  const lookup = useRef("");
  /** Cupos de Miembro ACHO agotados: la opción se deshabilita. */
  const [membersFull, setMembersFull] = useState(false);

  useEffect(() => {
    if (editing) return;
    let alive = true;
    (async () => {
      try {
        const [{ db }, { doc, getDoc }] = await Promise.all([import("@/lib/firebase/client"), import("firebase/firestore")]);
        const snap = await getDoc(doc(db, QUOTA_COLLECTION, MEMBER_QUOTA_DOC));
        const q = snap.data() as MemberQuota | undefined;
        if (alive && q && q.count >= q.limit) setMembersFull(true);
      } catch {
        // Si no se puede leer, la transacción de inscripción vuelve a comprobarlo.
      }
    })();
    return () => {
      alive = false;
    };
  }, [editing]);

  const set = (patch: Partial<Values>) => setV((prev) => ({ ...prev, ...patch }));

  /** Consulta la base de miembros y autocompleta los campos disponibles. */
  async function checkMember(categoria: string, rawDocument: string): Promise<MemberState> {
    const documento = normalizeDocument(rawDocument);
    if (editing || categoria !== "miembro" || !DOCUMENT_RE.test(documento)) {
      lookup.current = "";
      setMember("idle");
      return "idle";
    }
    lookup.current = documento;
    setMember("checking");
    try {
      const [{ db }, { doc, getDoc }] = await Promise.all([import("@/lib/firebase/client"), import("firebase/firestore")]);
      const snap = await getDoc(doc(db, MEMBERS_COLLECTION, documento));
      if (lookup.current !== documento) return "idle";
      if (!snap.exists()) {
        setMember("missing");
        return "missing";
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
      if (lookup.current === documento) setMember("error");
      return "error";
    }
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (editing) return;
    if (new FormData(e.currentTarget).get("_website")) return setState("done");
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
    if (!DOCUMENT_RE.test(documento)) return setInvalid("Escribe un documento de identidad válido (solo letras y números).");
    if (nombres.length < 2) return setInvalid("Escribe tus nombres.");
    if (apellidos.length < 2) return setInvalid("Escribe tus apellidos.");
    if (!EMAIL_RE.test(email) || email.length > 200) return setInvalid("Escribe un correo electrónico válido (debe incluir @).");
    if (!/^[0-9]{7,15}$/.test(telefono)) return setInvalid("Escribe un número de teléfono válido (solo números).");
    if (!pais) return setInvalid("Selecciona tu país.");
    if (isColombia && (!departamento || !ciudad)) return setInvalid("Selecciona el departamento y la ciudad.");
    if (!perfil) return setInvalid("Selecciona tu perfil profesional.");
    if (perfil === "Fellow" && universidad.length < 2) return setInvalid("Indica la universidad del programa.");
    if (perfil === "Otro" && perfilOtro.length < 2) return setInvalid("Indica cuál es tu perfil profesional.");

    setInvalid("");
    setState("sending");
    if (categoria === "miembro") {
      const result = member === "found" && lookup.current === documento ? "found" : await checkMember(categoria, documento);
      if (result === "missing") return setState("idle");
      if (result !== "found") return setState("error");
    }
    try {
      const [{ db }, { doc, runTransaction, serverTimestamp }] = await Promise.all([import("@/lib/firebase/client"), import("firebase/firestore")]);
      await runTransaction(db, async (tx) => {
        if (categoria === "miembro") {
          // Toma un cupo: la transacción se reintenta si otra inscripción lo tomó al mismo tiempo.
          const ref = doc(db, QUOTA_COLLECTION, MEMBER_QUOTA_DOC);
          const q = (await tx.get(ref)).data() as MemberQuota | undefined;
          const count = q?.count ?? 0;
          const limit = q?.limit ?? MEMBER_QUOTA_DEFAULT;
          if (count >= limit) throw new QuotaFullError();
          tx.set(ref, { count: count + 1, limit, ultimo: email });
        }
        tx.set(doc(db, REGISTRATIONS_COLLECTION, email), {
        categoria,
        documento,
        nombres,
        apellidos,
        email,
        telefono,
        pais,
        departamento,
        ciudad,
        perfil,
        universidad,
        perfilOtro,
        source: window.location.pathname.slice(0, 120) || "/",
        createdAt: serverTimestamp(),
        });
        tx.set(doc(db, REGISTRATION_PHONES_COLLECTION, telefono), { email, createdAt: serverTimestamp() });
        tx.set(doc(db, REGISTRATION_DOCUMENTS_COLLECTION, documento), { email, createdAt: serverTimestamp() });
      });
      setState("done");
    } catch (err) {
      if (err instanceof QuotaFullError) {
        setMembersFull(true);
        set({ categoria: "" });
        setMember("idle");
        return setState("idle");
      }
      // La regla rechaza sobrescribir: el documento, el correo o el teléfono ya estaban inscritos.
      setState((err as { code?: string }).code === "permission-denied" ? "already" : "error");
    }
  }

  if (state === "done" || state === "already") {
    const done = state === "done";
    const summary = done
      ? [
          ["Categoría", categoryLabel(v.categoria)],
          ["Documento", normalizeDocument(v.documento)],
          ["Correo", v.email.trim().toLowerCase()],
        ].filter(([, value]) => value)
      : [];
    return (
      <div className={`lp-registration-status${done ? "" : " is-already"}`} role="status">
        <p className="lp-registration-status-title">{done ? `¡Inscripción completada${clean(v.nombres) ? `, ${clean(v.nombres).split(" ")[0]}` : ""}!` : "Ya estás inscrito"}</p>
        <p>{done ? texts.successMessage : texts.duplicateMessage}</p>
        {summary.length ? (
          <dl>
            {summary.map(([k, value]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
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

  const select = (name: keyof Values, label: string, options: readonly (string | { value: string; label: string; disabled?: boolean })[], wide = false, onChange?: (value: string) => void) => (
    <label className={wide ? "is-wide" : undefined}>
      <span>{label}</span>
      <select name={name} required value={v[name]} onChange={(e) => (onChange ? onChange(e.target.value) : set({ [name]: e.target.value }))}>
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
      <input type="text" name={name} required maxLength={120} value={v[name]} onChange={(e) => set({ [name]: e.target.value })} {...props} />
    </label>
  );

  const countries = ["Colombia", ...COUNTRIES.filter((c) => c !== "Colombia")];

  return (
    <form className="lp-registration-form" onSubmit={onSubmit} noValidate>
      {select(
        "categoria",
        "Categoría de registro",
        REGISTRATION_CATEGORIES.map((c) => (c.value === "miembro" && membersFull ? { ...c, label: `${c.label} — cupos agotados`, disabled: true } : c)),
        true,
        (categoria) => {
          set({ categoria });
          void checkMember(categoria, v.documento);
        },
      )}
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
          onChange: (e) => {
            set({ documento: e.target.value });
            if (member !== "idle") {
              lookup.current = "";
              setMember("idle");
            }
          },
          onBlur: (e) => void checkMember(v.categoria, e.target.value),
          "aria-invalid": member === "missing" || undefined,
        },
        true,
      )}
      {member === "checking" ? (
        <p className="lp-registration-note is-wide" role="status">
          Verificando en la base de miembros ACHO…
        </p>
      ) : member === "found" ? (
        <p className="lp-registration-note is-wide" role="status">
          {texts.memberFoundMessage}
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
      {input("nombres", "Nombres", { autoComplete: "given-name", placeholder: "Nombres" })}
      {input("apellidos", "Apellidos", { autoComplete: "family-name", placeholder: "Apellidos" })}
      {input("email", "Correo electrónico", { type: "email", autoComplete: "email", maxLength: 200, placeholder: "ejemplo@ejemplo.com" })}
      {input("telefono", "Teléfono", {
        type: "tel",
        autoComplete: "tel",
        inputMode: "numeric",
        maxLength: 15,
        placeholder: "Número de teléfono",
        onChange: (e) => set({ telefono: e.target.value.replace(/\D/g, "") }),
      })}
      {select("pais", "País", countries, true, (pais) => set({ pais, departamento: "", ciudad: "" }))}
      {v.pais === "Colombia" ? (
        <>
          {select("departamento", "Departamento", Object.keys(COLOMBIA_CITIES), false, (departamento) => set({ departamento, ciudad: "" }))}
          <label>
            <span>Ciudad</span>
            <select name="ciudad" required value={v.ciudad} disabled={!v.departamento} onChange={(e) => set({ ciudad: e.target.value })}>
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
      {state === "error" ? (
        <p className="lp-registration-error is-wide" role="alert">
          No se pudo completar la inscripción. Inténtalo de nuevo.
        </p>
      ) : null}
      <button type="submit" className="is-wide" disabled={state === "sending" || member === "checking"}>
        {state === "sending" ? "Enviando…" : texts.submitLabel}
      </button>
    </form>
  );
}
