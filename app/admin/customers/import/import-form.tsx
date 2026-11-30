"use client";

import { useState } from "react";
import { FileUp, CheckCircle2, AlertTriangle } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { inputClass, Label, Select } from "@/components/ui/field";
import { Alert } from "@/components/ui/primitives";
import { cn, parseCsv } from "@/lib/utils";
import { IMPORT_FIELDS, type ImportField } from "@/components/crm/types";
import { importCustomers } from "../actions";

const FIELD_LABELS: Record<ImportField, string> = {
  first_name: "First name",
  last_name: "Last name",
  company: "Company",
  email: "Email",
  phone: "Phone",
  type: "Customer type",
  tags: "Tags",
  lead_source: "Lead source",
};

const SYNONYMS: Record<ImportField, string[]> = {
  first_name: ["firstname", "first", "givenname", "fname", "forename"],
  last_name: ["lastname", "last", "surname", "familyname", "lname"],
  company: ["company", "companyname", "business", "businessname", "organization", "organisation", "account"],
  email: ["email", "emailaddress", "mail"],
  phone: ["phone", "phonenumber", "mobile", "cell", "cellphone", "telephone", "tel"],
  type: ["type", "customertype", "category"],
  tags: ["tags", "labels", "tag"],
  lead_source: ["leadsource", "source", "referralsource", "channel"],
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

function guess(headers: string[]) {
  const out = {} as Record<ImportField, string>;
  for (const f of IMPORT_FIELDS) out[f] = headers.find((h) => SYNONYMS[f].includes(norm(h))) ?? "";
  return out;
}

type Result = { total: number; ok: number; skipped: number; failed: number; flagged: number; errors: string[] };

export function ImportForm({ locations }: { locations: { id: string; name: string }[] }) {
  const [csv, setCsv] = useState("");
  const [filename, setFilename] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<Record<string, string>[]>([]);
  const [mapping, setMapping] = useState<Record<ImportField, string>>(guess([]));
  const [readError, setReadError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  const onFile = async (file: File | undefined) => {
    setResult(null);
    setReadError(null);
    if (!file) return;
    if (file.size > 3_000_000) return setReadError("That file is larger than 3 MB. Split it into smaller files.");
    const text = await file.text();
    const parsed = parseCsv(text);
    if (!parsed.length) {
      setReadError("No data rows found. The first row must be column headers.");
      setRows([]);
      setHeaders([]);
      setCsv("");
      return;
    }
    const hs = Object.keys(parsed[0]).filter(Boolean);
    setCsv(text);
    setFilename(file.name);
    setHeaders(hs);
    setRows(parsed);
    setMapping(guess(hs));
  };

  const mapped = IMPORT_FIELDS.filter((f) => mapping[f]);

  return (
    <div className="space-y-6">
      <div>
        <Label htmlFor="csv-file">CSV file</Label>
        <label htmlFor="csv-file" className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border-strong bg-surface-2 px-6 py-8 text-center hover:border-brand">
          <FileUp className="size-6 text-faint" aria-hidden />
          <span className="text-sm font-medium">{filename || "Choose a .csv file"}</span>
          <span className="text-xs text-muted">{rows.length ? `${rows.length} rows · ${headers.length} columns` : "UTF-8, first row = headers, up to 5,000 rows"}</span>
        </label>
        <input id="csv-file" type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => onFile(e.target.files?.[0])} />
        {readError ? <p className="mt-2 text-sm text-danger" role="alert">{readError}</p> : null}
      </div>

      {rows.length ? (
        <ActionForm
          action={importCustomers}
          onSuccess={(s) => setResult((s.data as unknown as Result) ?? null)}
          className="space-y-6"
        >
          <input type="hidden" name="csv" value={csv} />
          <input type="hidden" name="filename" value={filename} />
          <section>
            <h3 className="mb-2 text-sm font-semibold">Column mapping</h3>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {IMPORT_FIELDS.map((f) => (
                <div key={f}>
                  <label htmlFor={`map_${f}`} className="mb-1 block text-xs font-medium text-muted">
                    {FIELD_LABELS[f]}
                  </label>
                  <select id={`map_${f}`} name={`map_${f}`} value={mapping[f]} onChange={(e) => setMapping((m) => ({ ...m, [f]: e.target.value }))} className={cn(inputClass, "h-9 py-1")}>
                    <option value="">— Don&apos;t import —</option>
                    {headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
            {!mapping.email && !mapping.phone ? <p className="mt-2 text-xs text-warning">Map an email or phone column so duplicates can be detected.</p> : null}
          </section>

          <section>
            <h3 className="mb-2 text-sm font-semibold">Preview (first {Math.min(20, rows.length)} of {rows.length} rows)</h3>
            {mapped.length === 0 ? (
              <p className="text-sm text-muted">Map at least one column to preview.</p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-border scroll-thin">
                <table className="w-full min-w-[720px] text-left text-xs">
                  <thead className="bg-surface-2 uppercase tracking-wide text-muted">
                    <tr>
                      <th className="px-3 py-2 font-medium">Row</th>
                      {mapped.map((f) => (
                        <th key={f} className="px-3 py-2 font-medium">
                          {FIELD_LABELS[f]}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {rows.slice(0, 20).map((r, i) => (
                      <tr key={i}>
                        <td className="px-3 py-1.5 text-faint">{i + 2}</td>
                        {mapped.map((f) => (
                          <td key={f} className="max-w-[220px] truncate px-3 py-1.5">
                            {r[mapping[f]] || <span className="text-faint">—</span>}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="grid gap-4 sm:grid-cols-2">
            <fieldset>
              <legend className="mb-2 text-sm font-medium">When a row matches an existing customer</legend>
              <label className="mb-1 flex items-center gap-2 text-sm">
                <input type="radio" name="duplicateMode" value="skip" defaultChecked className="accent-[var(--brand)]" /> Skip it (recommended)
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="radio" name="duplicateMode" value="flag" className="accent-[var(--brand)]" /> Import and tag “possible-duplicate”
              </label>
            </fieldset>
            <Select label="Assign to location" name="locationId" placeholder="No home location" options={locations.map((l) => ({ value: l.id, label: l.name }))} />
          </section>

          <SubmitButton pendingLabel="Importing…">Import {rows.length} rows</SubmitButton>
        </ActionForm>
      ) : null}

      {result ? (
        <div className="space-y-3">
          <Alert tone={result.failed || result.skipped ? "warning" : "success"} title="Import report">
            <span className="flex flex-wrap gap-x-5 gap-y-1">
              <span className="inline-flex items-center gap-1">
                <CheckCircle2 className="size-4" aria-hidden /> {result.ok} added
              </span>
              <span>{result.skipped} duplicates skipped</span>
              <span>{result.flagged} flagged as possible duplicates</span>
              <span>{result.failed} failed</span>
              <span>of {result.total} rows</span>
            </span>
          </Alert>
          {result.errors.length ? (
            <div className="rounded-xl border border-border bg-surface">
              <p className="flex items-center gap-2 border-b border-border px-4 py-2 text-sm font-semibold">
                <AlertTriangle className="size-4 text-warning" aria-hidden /> Row notes ({result.errors.length})
              </p>
              <ul className="max-h-72 divide-y divide-border overflow-y-auto text-sm scroll-thin">
                {result.errors.map((e, i) => (
                  <li key={i} className="px-4 py-1.5 text-muted">
                    {e}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
