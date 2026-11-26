"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { collection, doc, getDocs, limit, orderBy, query, runTransaction } from "firebase/firestore";
import { toast } from "sonner";
import { Download, Loader2, Search, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/admin/AdminShell";
import { useAuth } from "@/components/admin/auth";
import { errorMessage, formatDate, useConfirm } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { categoryLabel, MEMBER_QUOTA_DOC, QUOTA_COLLECTION, REGISTRATION_DOCUMENTS_COLLECTION, REGISTRATION_PHONES_COLLECTION, REGISTRATIONS_COLLECTION, type MemberQuota } from "@/builder/blocks/client/Registration";
import { db } from "@/lib/firebase/client";

type Registration = {
  id: string;
  categoria?: string;
  documento?: string;
  nombres?: string;
  apellidos?: string;
  /** Inscripciones anteriores al formato 2027 guardaban el nombre completo en un solo campo. */
  nombre?: string;
  email: string;
  telefono: string;
  pais?: string;
  departamento?: string;
  ciudad?: string;
  perfil?: string;
  universidad?: string;
  perfilOtro?: string;
  /** Formato anterior. */
  profesion?: string;
  source?: string;
  createdAt?: unknown;
};

const fullName = (r: Registration) => [r.nombres, r.apellidos].filter(Boolean).join(" ") || r.nombre || "";
const profile = (r: Registration) => (r.perfil === "Fellow" && r.universidad ? `Fellow (${r.universidad})` : r.perfil === "Otro" && r.perfilOtro ? `Otro: ${r.perfilOtro}` : r.perfil || r.profesion || "");
const place = (r: Registration) => [r.ciudad, r.departamento, r.pais].filter(Boolean).join(", ");

export default function RegistrationsPage() {
  const { can } = useAuth();
  const confirm = useConfirm();
  const [rows, setRows] = useState<Registration[] | null>(null);
  const [search, setSearch] = useState("");

  const load = useCallback(async () => {
    try {
      const snap = await getDocs(query(collection(db, REGISTRATIONS_COLLECTION), orderBy("createdAt", "desc"), limit(5000)));
      setRows(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Registration, "id">) })));
    } catch (e) {
      toast.error(errorMessage(e));
      setRows([]);
    }
  }, []);
  useEffect(() => void load(), [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (rows ?? []).filter((r) => !q || [r.email, r.telefono, r.documento, fullName(r), r.pais, r.ciudad, profile(r), categoryLabel(r.categoria)].some((v) => v?.toLowerCase().includes(q)));
  }, [rows, search]);

  function exportCsv() {
    const toDate = (ts: unknown) => {
      const s = (ts as { seconds?: number })?.seconds;
      return s ? new Date(s * 1000).toISOString() : "";
    };
    const csv = [
      "categoria,documento,nombres,apellidos,correo,telefono,pais,departamento,ciudad,perfil,universidad,perfil_otro,origen,fecha",
      ...filtered.map((r) => [categoryLabel(r.categoria), r.documento ?? "", r.nombres ?? r.nombre ?? "", r.apellidos ?? "", r.email, r.telefono, r.pais ?? "", r.departamento ?? "", r.ciudad ?? "", r.perfil ?? r.profesion ?? "", r.universidad ?? "", r.perfilOtro ?? "", r.source ?? "", toDate(r.createdAt)].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")),
    ].join("\n");
    const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `inscritos-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <PageHeader
        title="Inscritos"
        description={`Personas inscritas desde el bloque «Inscripción al evento» (colección «${REGISTRATIONS_COLLECTION}» en Firestore).`}
        actions={
          <Button variant="outline" onClick={exportCsv} disabled={!filtered.length}>
            <Download /> Exportar CSV
          </Button>
        }
      />
      <div className="space-y-4 p-8">
        <div className="flex items-center gap-3">
          <div className="relative w-80">
            <Search className="absolute top-2 left-2 size-4 text-muted-foreground" />
            <Input className="pl-8" placeholder="Buscar nombre, documento, correo o teléfono…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          {rows ? <span className="text-sm text-muted-foreground">{filtered.length} de {rows.length}</span> : null}
        </div>
        {rows === null ? (
          <Loader2 className="animate-spin text-muted-foreground" />
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">Todavía no hay inscritos.</p>
        ) : (
          <div className="rounded-xl border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nombre</TableHead>
                  <TableHead>Documento</TableHead>
                  <TableHead>Categoría</TableHead>
                  <TableHead>Correo</TableHead>
                  <TableHead>Teléfono</TableHead>
                  <TableHead>Ubicación</TableHead>
                  <TableHead>Perfil</TableHead>
                  <TableHead>Fecha</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="font-medium">{fullName(r)}</TableCell>
                    <TableCell className="font-mono text-xs">{r.documento || "—"}</TableCell>
                    <TableCell className="max-w-48 whitespace-normal">{categoryLabel(r.categoria) || "—"}</TableCell>
                    <TableCell>{r.email}</TableCell>
                    <TableCell className="font-mono text-xs">{r.telefono}</TableCell>
                    <TableCell className="max-w-48 whitespace-normal">{place(r) || "—"}</TableCell>
                    <TableCell className="max-w-48 whitespace-normal">{profile(r) || "—"}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{formatDate(r.createdAt)}</TableCell>
                    <TableCell className="text-right">
                      {can.admin ? (
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`Eliminar ${r.email}`}
                          onClick={async () => {
                            if (!(await confirm({ title: `¿Eliminar a ${fullName(r)}?`, description: "Se borra la inscripción. El documento, el correo y el teléfono podrán volver a inscribirse.", destructive: true, confirmLabel: "Eliminar" }))) return;
                            try {
                              await runTransaction(db, async (tx) => {
                                // Una inscripción de miembro libera su cupo.
                                const quotaRef = doc(db, QUOTA_COLLECTION, MEMBER_QUOTA_DOC);
                                const quota = r.categoria === "miembro" ? ((await tx.get(quotaRef)).data() as MemberQuota | undefined) : undefined;
                                tx.delete(doc(db, REGISTRATIONS_COLLECTION, r.id));
                                tx.delete(doc(db, REGISTRATION_PHONES_COLLECTION, r.telefono));
                                if (r.documento) tx.delete(doc(db, REGISTRATION_DOCUMENTS_COLLECTION, r.documento));
                                if (quota && quota.count > 0) tx.update(quotaRef, { count: quota.count - 1 });
                              });
                                                            setRows((prev) => prev?.filter((x) => x.id !== r.id) ?? null);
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
          </div>
        )}
      </div>
    </>
  );
}
