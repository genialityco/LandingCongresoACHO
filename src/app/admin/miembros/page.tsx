"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { collection, deleteDoc, doc, getCountFromServer, limit, onSnapshot, query, runTransaction, serverTimestamp, where, writeBatch } from "firebase/firestore";
import { toast } from "sonner";
import { Loader2, RefreshCw, Search, Trash2, Upload } from "lucide-react";
import { PageHeader } from "@/components/admin/AdminShell";
import { useAuth } from "@/components/admin/auth";
import { errorMessage, useConfirm } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DOCUMENT_RE, normalizeDocument, normalizePhone } from "@/builder/blocks/client/Registration";
import { db } from "@/lib/firebase/client";
import { MEMBER_QUOTA_DEFAULT, MEMBER_QUOTA_DOC, MEMBERS_COLLECTION, QUOTA_COLLECTION, REGISTRATIONS_COLLECTION, type MemberQuota } from "@/lib/services/registrations";

type Field = "nombres" | "apellidos" | "email" | "telefono" | "pais" | "departamento" | "ciudad" | "perfil" | "universidad";
type Member = { id: string; pazYSalvo?: boolean } & Partial<Record<Field, string>>;
type Imported = Partial<Record<Field, string>> & { pazYSalvo?: boolean };

/** Nombres de columna aceptados en el CSV (sin tildes, en minúsculas). */
const HEADER_ALIASES: Record<string, Field | "documento" | "pazYSalvo"> = {
  "paz y salvo": "pazYSalvo",
  "a paz y salvo": "pazYSalvo",
  estado: "pazYSalvo",
  "estado de cartera": "pazYSalvo",
  documento: "documento",
  "documento de identidad": "documento",
  "numero de documento": "documento",
  cedula: "documento",
  identificacion: "documento",
  "numero de identificacion": "documento",
  "d.i.": "documento",
  di: "documento",
  nombres: "nombres",
  nombre: "nombres",
  apellidos: "apellidos",
  apellido: "apellidos",
  correo: "email",
  email: "email",
  "correo electronico": "email",
  telefono: "telefono",
  celular: "telefono",
  pais: "pais",
  departamento: "departamento",
  ciudad: "ciudad",
  municipio: "ciudad",
  perfil: "perfil",
  "perfil profesional": "perfil",
  especialidad: "perfil",
  universidad: "universidad",
};
const headerKey = (h: string) =>
  h
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[_\s]+/g, " ")
    .trim();

/** CSV con «,» o «;» (Excel en español) y comillas dobles. */
function parseCsv(text: string): string[][] {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const sep = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

export default function MembersPage() {
  const { can } = useAuth();
  const confirm = useConfirm();
  const [rows, setRows] = useState<Member[] | null>(null);
  const [readError, setReadError] = useState("");
  const [search, setSearch] = useState("");
  const [importing, setImporting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => onSnapshot(query(collection(db, MEMBERS_COLLECTION), limit(10000)), { includeMetadataChanges: true }, (snap) => {
    if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
    setRows(snap.docs.map((d) => ({ ...(d.data() as Omit<Member, "id">), id: d.id }))
      .sort((a, b) => (a.apellidos ?? "").localeCompare(b.apellidos ?? "", "es")));
  }, (e) => setReadError(errorMessage(e))), []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (rows ?? []).filter((r) => !q || [r.id, r.nombres, r.apellidos, r.email].some((v) => v?.toLowerCase().includes(q)));
  }, [rows, search]);

  async function importFile(file: File) {
    setImporting(true);
    try {
      const [header, ...data] = parseCsv(await file.text());
      // «SUPRA ESPECIALIDAD (PARA INFORMACION ESTADISTICA…)» y similares cuentan como perfil.
      const cols = (header ?? []).map((h) => {
        const k = headerKey(h.replace(/^﻿/, ""));
        return HEADER_ALIASES[k] ?? (/^(supra )?especialidad/.test(k) ? "perfil" : undefined);
      });
      if (!cols.includes("documento") || !cols.includes("nombres")) {
        throw new Error("El CSV debe tener al menos las columnas «documento» y «nombres».");
      }
      const members = new Map<string, Imported>();
      let skipped = 0;
      for (const r of data) {
        const m: Imported = {};
        let documento = "";
        cols.forEach((c, i) => {
          const value = (r[i] ?? "").trim().replace(/\s+/g, " ").slice(0, 120);
          if (c === "pazYSalvo") {
            // Solo «DEBE» bloquea; «AL DÍA», «0» o vacío (eméritos y adherentes) quedan habilitados.
            m.pazYSalvo = !/^debe/i.test(value);
            return;
          }
          if (!c || !value) return;
          if (c === "documento") documento = normalizeDocument(value);
          else if (c === "email") m.email = value.toLowerCase();
          else if (c === "telefono") m.telefono = normalizePhone(value);
          else m[c] = value;
        });
        if (!DOCUMENT_RE.test(documento) || (m.nombres ?? "").length < 2) {
          skipped++;
          continue;
        }
        members.set(documento, m);
      }
      if (!members.size) throw new Error("No se encontró ninguna fila válida.");
      if (!(await confirm({ title: `¿Importar ${members.size} miembros?`, description: `Los documentos que ya existan se actualizan con los datos del archivo.${skipped ? ` Se omiten ${skipped} filas sin documento o nombre válidos.` : ""}`, confirmLabel: "Importar" }))) return;
      const entries = [...members];
      for (let i = 0; i < entries.length; i += 400) {
        const batch = writeBatch(db);
        for (const [id, m] of entries.slice(i, i + 400)) batch.set(doc(db, MEMBERS_COLLECTION, id), { ...m, updatedAt: serverTimestamp() });
        await batch.commit();
      }
      toast.success(`${members.size} miembros importados.`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setImporting(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <>
      <PageHeader
        title="Miembros ACHO"
        description="Base con la que se verifica la categoría «Miembro ACHO» del formulario de inscripción y se autocompletan sus datos. Importa un CSV con las columnas: documento, nombres, apellidos, correo, telefono, pais, departamento, ciudad, perfil, paz y salvo (solo documento y nombres son obligatorias). En «paz y salvo», el valor «DEBE» impide la inscripción como miembro."
        actions={
          can.admin ? (
            <>
              <input ref={fileRef} type="file" accept=".csv,text/csv" hidden onChange={(e) => e.target.files?.[0] && importFile(e.target.files[0])} />
              <Button onClick={() => fileRef.current?.click()} disabled={importing}>
                {importing ? <Loader2 className="animate-spin" /> : <Upload />} Importar CSV
              </Button>
            </>
          ) : null
        }
      />
      <div className="space-y-4 p-8">
        <QuotaCard />
        <p className="max-w-3xl text-sm text-muted-foreground">
          Cualquier persona que conozca un número de documento puede ver los datos de ese miembro en el formulario (así funciona el autocompletado). Importa solo los campos que deban aparecer prellenados.
        </p>
        <div className="flex items-center gap-3">
          <div className="relative w-80">
            <Search className="absolute top-2 left-2 size-4 text-muted-foreground" />
            <Input className="pl-8" placeholder="Buscar documento, nombre o correo…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          {rows ? <span className="text-sm text-muted-foreground">{filtered.length} de {rows.length}</span> : null}
        </div>
        {readError ? (
          <p className="text-sm text-destructive" role="alert">No se pudieron consultar los miembros. {readError}</p>
        ) : rows === null ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status"><Loader2 className="size-4 animate-spin" /> Consultando miembros en Firebase…</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">Todavía no hay miembros cargados.</p>
        ) : (
          <div className="rounded-xl border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Documento</TableHead>
                  <TableHead>Nombres</TableHead>
                  <TableHead>Apellidos</TableHead>
                  <TableHead>Correo</TableHead>
                  <TableHead>Teléfono</TableHead>
                  <TableHead>Ubicación</TableHead>
                  <TableHead>Perfil</TableHead>
                  <TableHead>Paz y salvo</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.slice(0, 500).map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="font-mono text-xs">{r.id}</TableCell>
                    <TableCell className="font-medium">{r.nombres}</TableCell>
                    <TableCell>{r.apellidos || "—"}</TableCell>
                    <TableCell>{r.email || "—"}</TableCell>
                    <TableCell className="font-mono text-xs">{r.telefono || "—"}</TableCell>
                    <TableCell className="max-w-48 whitespace-normal">{[r.ciudad, r.departamento, r.pais].filter(Boolean).join(", ") || "—"}</TableCell>
                    <TableCell>{r.perfil || "—"}</TableCell>
                    <TableCell className={r.pazYSalvo === false ? "font-medium text-destructive" : undefined}>{r.pazYSalvo === false ? "Debe" : "Sí"}</TableCell>
                    <TableCell className="text-right">
                      {can.admin ? (
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`Eliminar ${r.id}`}
                          onClick={async () => {
                            if (!(await confirm({ title: `¿Eliminar a ${r.nombres} ${r.apellidos ?? ""}?`, description: "Ya no podrá inscribirse con la categoría «Miembro ACHO».", destructive: true, confirmLabel: "Eliminar" }))) return;
                            try {
                              await deleteDoc(doc(db, MEMBERS_COLLECTION, r.id));
                              toast.success("Miembro eliminado.");
                            } catch (e) {
                              toast.error(errorMessage(e));
                            }
                          }}
                        >
                          <Trash2 />
                        </Button>
                      ) : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {filtered.length > 500 ? <p className="p-3 text-sm text-muted-foreground">Se muestran los primeros 500. Usa la búsqueda para encontrar un miembro.</p> : null}
          </div>
        )}
      </div>
    </>
  );
}

/** Cupos de la categoría «Miembro ACHO»: usados, límite y recálculo desde los inscritos. */
function QuotaCard() {
  const { can } = useAuth();
  const [quota, setQuota] = useState<MemberQuota | null>(null);
  const [limitDraft, setLimitDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => onSnapshot(doc(db, QUOTA_COLLECTION, MEMBER_QUOTA_DOC), { includeMetadataChanges: true }, (snap) => {
    if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
    setQuota((snap.data() as MemberQuota | undefined) ?? { count: 0, limit: MEMBER_QUOTA_DEFAULT });
  }, (e) => toast.error(errorMessage(e))), []);

  async function save(limit?: number) {
    setBusy(true);
    try {
      const ref = doc(db, QUOTA_COLLECTION, MEMBER_QUOTA_DOC);
      await runTransaction(db, async (tx) => {
        const current = (await tx.get(ref)).data() as MemberQuota | undefined;
        const count = limit === undefined
          ? (await getCountFromServer(query(collection(db, REGISTRATIONS_COLLECTION), where("categoria", "==", "miembro")))).data().count
          : current?.count ?? 0;
        tx.set(ref, { count, limit: limit ?? current?.limit ?? MEMBER_QUOTA_DEFAULT, updatedAt: serverTimestamp() }, { merge: true });
      });
      if (limit !== undefined) setLimitDraft(null);
      toast.success("Cupos actualizados.");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (!quota) return null;
  const limitInput = limitDraft ?? String(quota.limit);
  const full = quota.count >= quota.limit;
  return (
    <div className="flex max-w-3xl flex-wrap items-end gap-4 rounded-xl border p-4">
      <div className="mr-auto">
        <p className="text-sm font-medium">Cupos de inscripción como Miembro ACHO</p>
        <p className="text-2xl font-semibold">
          {quota.count} <span className="text-base font-normal text-muted-foreground">de {quota.limit} usados</span>
        </p>
        <p className={full ? "text-sm font-medium text-destructive" : "text-sm text-muted-foreground"}>
          {full ? "Cupos agotados: la opción «Miembro ACHO» está bloqueada en el formulario." : `Quedan ${quota.limit - quota.count} cupos.`}
        </p>
      </div>
      {can.admin ? (
        <>
          <label className="flex flex-col gap-1 text-sm">
            Límite
            <Input className="w-24" type="number" min={0} value={limitInput} disabled={busy} onChange={(e) => setLimitDraft(e.target.value)} />
          </label>
          <Button
            variant="outline"
            disabled={busy || !/^\d+$/.test(limitInput) || Number(limitInput) === quota.limit}
            onClick={() => save(Number(limitInput))}
          >
            Guardar límite
          </Button>
          <Button
            variant="ghost"
            disabled={busy}
            title="Cuenta de nuevo las inscripciones con categoría Miembro ACHO"
            onClick={() => save()}
          >
            <RefreshCw /> Recalcular
          </Button>
        </>
      ) : null}
    </div>
  );
}
