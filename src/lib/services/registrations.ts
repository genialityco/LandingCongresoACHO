import type { Firestore } from "firebase/firestore";

export const REGISTRATIONS_COLLECTION = "inscritos";
export const REGISTRATION_PHONES_COLLECTION = "inscritosTelefonos";
export const REGISTRATION_DOCUMENTS_COLLECTION = "inscritosDocumentos";
export const MEMBERS_COLLECTION = "miembrosACHO";
export const QUOTA_COLLECTION = "cupos";
export const MEMBER_QUOTA_DOC = "miembros";
// Debe coincidir con el límite inicial de firestore.rules.
export const MEMBER_QUOTA_DEFAULT = 50;
export type MemberQuota = { count: number; limit: number; ultimo?: string };

/** Categorías de registro. El valor se guarda en Firestore y las reglas lo validan. */
export const REGISTRATION_CATEGORIES = [
  { value: "miembro", label: "Miembro ACHO (Emérito, Número o Adherente a paz y salvo)" },
  { value: "afines", label: "Enfermeros, Estudiantes de Medicina y otras afines" },
  { value: "no-miembro", label: "No Miembros ACHO" },
] as const;
export type RegistrationCategory = (typeof REGISTRATION_CATEGORIES)[number]["value"];
export const categoryLabel = (v?: string) => REGISTRATION_CATEGORIES.find((c) => c.value === v)?.label ?? v ?? "";

export type RegistrationValues = {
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

export class QuotaFullError extends Error {}
export class MemberMissingError extends Error {}
/** El miembro existe pero no está a paz y salvo (`pazYSalvo: false`). */
export class MemberDebtError extends Error {}

/** Sin el campo (bases anteriores) se considera a paz y salvo. */
export const memberInGoodStanding = (member: { pazYSalvo?: unknown } | undefined) => member?.pazYSalvo !== false;

export async function createRegistration(db: Firestore, registration: RegistrationValues & { source: string }) {
  const { doc, runTransaction, serverTimestamp } = await import("firebase/firestore");
  const { categoria, documento, email, telefono } = registration;
  await runTransaction(db, async (tx) => {
    if (categoria === "miembro") {
      const member = await tx.get(doc(db, MEMBERS_COLLECTION, documento));
      if (!member.exists()) throw new MemberMissingError();
      if (!memberInGoodStanding(member.data())) throw new MemberDebtError();
      const quotaRef = doc(db, QUOTA_COLLECTION, MEMBER_QUOTA_DOC);
      const quota = (await tx.get(quotaRef)).data() as MemberQuota | undefined;
      const count = quota?.count ?? 0;
      const limit = quota?.limit ?? MEMBER_QUOTA_DEFAULT;
      if (count >= limit) throw new QuotaFullError();
      tx.set(quotaRef, { count: count + 1, limit, ultimo: email });
    }
    tx.set(doc(db, REGISTRATIONS_COLLECTION, email), { ...registration, createdAt: serverTimestamp() });
    tx.set(doc(db, REGISTRATION_PHONES_COLLECTION, telefono), { email, createdAt: serverTimestamp() });
    tx.set(doc(db, REGISTRATION_DOCUMENTS_COLLECTION, documento), { email, createdAt: serverTimestamp() });
  });
}

export async function deleteRegistration(db: Firestore, id: string) {
  const { deleteField, doc, runTransaction } = await import("firebase/firestore");
  const registrationRef = doc(db, REGISTRATIONS_COLLECTION, id);
  const quotaRef = doc(db, QUOTA_COLLECTION, MEMBER_QUOTA_DOC);

  await runTransaction(db, async (tx) => {
    const registration = (await tx.get(registrationRef)).data();
    if (!registration) return;

    const { telefono, documento, categoria } = registration;
    const indexes: [string, unknown][] = [
      [REGISTRATION_PHONES_COLLECTION, telefono],
      [REGISTRATION_DOCUMENTS_COLLECTION, documento],
    ];
    const ownIndexes = await Promise.all(indexes.map(async ([path, key]) => {
      if (typeof key !== "string" || !key || key.includes("/")) return null;
      const ref = doc(db, path, key);
      return (await tx.get(ref)).data()?.email === id ? ref : null;
    }));
    const quota = categoria === "miembro"
      ? (await tx.get(quotaRef)).data() as MemberQuota | undefined
      : undefined;

    tx.delete(registrationRef);
    for (const ref of ownIndexes) {
      if (ref) tx.delete(ref);
    }
    if (quota) {
      tx.update(quotaRef, {
        count: Math.max(0, quota.count - 1),
        ...(quota.ultimo === id ? { ultimo: deleteField() } : {}),
      });
    }
  });
}
