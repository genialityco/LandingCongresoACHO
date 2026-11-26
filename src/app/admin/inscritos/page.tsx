"use client";

import { useEffect, useMemo, useState } from "react";
import { collection, onSnapshot, Timestamp } from "firebase/firestore";
import { toast } from "sonner";
import { Download, Loader2, Search, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/admin/AdminShell";
import { useAuth } from "@/components/admin/auth";
import { errorMessage, formatDate, useConfirm } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { categoryLabel } from "@/builder/blocks/client/Registration";
import { db } from "@/lib/firebase/client";
import { deleteRegistration, REGISTRATIONS_COLLECTION } from "@/lib/services/registrations";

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
const registrationTime = (r: Registration) => r.createdAt instanceof Timestamp ? r.createdAt.toMillis() : 0;

export default function RegistrationsPage() {
  const { can } = useAuth();
  const confirm = useConfirm();
  const [rows, setRows] = useState<Registration[] | null>(null);
  const [readError, setReadError] = useState("");
  const [search, setSearch] = useState("");

  useEffect(() => onSnapshot(collection(db, REGISTRATIONS_COLLECTION), { includeMetadataChanges: true }, (snap) => {
    if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
    // Ordenar en el panel incluye inscripciones antiguas que no tienen createdAt.
    setRows(snap.docs.map((d) => ({ ...(d.data() as Omit<Registration, "id">), id: d.id }))
      .sort((a, b) => registrationTime(b) - registrationTime(a)));
  }, (e) => setReadError(errorMessage(e))), []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (rows ?? []).filter((r) => !q || [r.email, r.telefono, r.documento, fullName(r), r.pais, r.ciudad, profile(r), categoryLabel(r.categoria)].some((v) => String(v ?? "").toLowerCase().includes(q)));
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
        {readError ? (
          <p className="text-sm text-destructive" role="alert">No se pudieron consultar los inscritos. {readError}</p>
        ) : rows === null ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status"><Loader2 className="size-4 animate-spin" /> Consultando inscritos en Firebase…</p>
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
                              await deleteRegistration(db, r.id);
                              toast.success("Inscripción eliminada.");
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
