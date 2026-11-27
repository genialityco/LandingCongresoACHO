import { readFileSync } from "node:fs";
import { initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { deleteDoc, doc, getDocFromServer, setDoc } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createRegistration, deleteRegistration, MemberDebtError, MemberMissingError } from "@/lib/services/registrations";
import { fsOf, PROJECT_ID } from "../rules/helpers";

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: readFileSync("firestore.rules", "utf8") },
  });
});
beforeEach(() => env.clearFirestore());
afterAll(() => env?.cleanup());

const registration = {
  categoria: "miembro",
  documento: "80123456",
  nombres: "Carlos",
  apellidos: "Ruiz",
  email: "carlos@example.com",
  telefono: "3111111113",
  pais: "Perú",
  departamento: "",
  ciudad: "",
  perfil: "Hematología",
  universidad: "",
  perfilOtro: "",
  source: "/inscripcion",
};

describe("sincronización de inscripciones con Firestore", () => {
  it("elimina inscripción, índices y cupo una sola vez y permite inscribirse de nuevo", async () => {
    const admin = fsOf(env, "admin");
    const publicDb = fsOf(env, "anon");
    const memberRef = doc(admin, "miembrosACHO", registration.documento);
    const quotaRef = doc(publicDb, "cupos/miembros");
    const registrationRef = doc(admin, "inscritos", registration.email);
    const phoneRef = doc(admin, "inscritosTelefonos", registration.telefono);
    const documentRef = doc(admin, "inscritosDocumentos", registration.documento);

    await setDoc(memberRef, { nombres: registration.nombres });
    const another = { ...registration, email: "otro@example.com", telefono: "3111111114", documento: "80123457" };
    await setDoc(doc(admin, "miembrosACHO", another.documento), { nombres: "Otro miembro" });
    await createRegistration(publicDb, another);
    await createRegistration(publicDb, registration);
    expect((await getDocFromServer(registrationRef)).exists()).toBe(true);
    await Promise.all([deleteRegistration(admin, registration.email), deleteRegistration(admin, registration.email)]);

    expect((await getDocFromServer(registrationRef)).exists()).toBe(false);
    expect((await getDocFromServer(phoneRef)).exists()).toBe(false);
    expect((await getDocFromServer(documentRef)).exists()).toBe(false);
    expect((await getDocFromServer(quotaRef)).data()).toEqual({ count: 1, limit: 50 });
    await createRegistration(publicDb, registration);
    expect((await getDocFromServer(quotaRef)).data()?.count).toBe(2);

    await deleteDoc(memberRef);
    await expect(createRegistration(publicDb, registration)).rejects.toBeInstanceOf(MemberMissingError);
    expect((await getDocFromServer(registrationRef)).exists()).toBe(true);
  });

  it("varios envíos simultáneos de la misma persona guardan una sola inscripción y un solo cupo", async () => {
    const admin = fsOf(env, "admin");
    const publicDb = fsOf(env, "anon");
    await setDoc(doc(admin, "miembrosACHO", registration.documento), { nombres: registration.nombres });

    const results = await Promise.allSettled([1, 2, 3].map(() => createRegistration(publicDb, registration)));

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await getDocFromServer(doc(publicDb, "cupos/miembros"))).data()?.count).toBe(1);
    // La misma persona con otro correo y teléfono tampoco pasa: el documento ya está usado.
    await expect(createRegistration(publicDb, { ...registration, email: "otro@example.com", telefono: "3999999999" })).rejects.toMatchObject({ code: "permission-denied" });
  });

  it("rechaza al miembro que no está a paz y salvo sin tomar cupo", async () => {
    const admin = fsOf(env, "admin");
    const publicDb = fsOf(env, "anon");
    await setDoc(doc(admin, "miembrosACHO", registration.documento), { nombres: registration.nombres, pazYSalvo: false });

    await expect(createRegistration(publicDb, registration)).rejects.toBeInstanceOf(MemberDebtError);
    expect((await getDocFromServer(doc(admin, "inscritos", registration.email))).exists()).toBe(false);
    expect((await getDocFromServer(doc(publicDb, "cupos/miembros"))).exists()).toBe(false);
    // Puede inscribirse en otra categoría.
    await createRegistration(publicDb, { ...registration, categoria: "no-miembro" });
  });

  it("borra una inscripción antigua y conserva el índice de otra persona", async () => {
    const admin = fsOf(env, "admin");
    const { email, telefono: phone } = registration;
    const oldRef = doc(admin, "inscritos", email);
    const indexRef = doc(admin, "inscritosTelefonos", phone);
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc(oldRef.path).set({ email, telefono: phone, nombre: "Carlos Ruiz" });
      await ctx.firestore().doc(indexRef.path).set({ email: "otra-persona@example.com" });
    });

    await deleteRegistration(admin, email);

    expect((await getDocFromServer(oldRef)).exists()).toBe(false);
    expect((await getDocFromServer(indexRef)).data()?.email).toBe("otra-persona@example.com");
  });
});
