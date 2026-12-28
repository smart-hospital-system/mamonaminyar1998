import { body, json, route } from "@/lib/api";
import { requireHmsApi } from "@/lib/hms/auth";
import { hAudit, hGet, hRun } from "@/lib/hms/db";
import { patientChart } from "@/lib/hms/queries";
import { canEditHmsPatientField, type HmsPatientEditableField } from "@/lib/hms/rbac";

export const GET = route<{ id: string }>(async (_req, { params }) => {
  const user = await requireHmsApi();
  const { id } = await params;
  const chart = patientChart(id, user.role);
  if (!chart.patient) return json({ error: "Patient not found" }, 404);
  hAudit(user, "viewed", "patient_chart", id, "Viewed role-filtered patient chart via API");
  return json(chart);
});

export const PATCH = route<{ id: string }>(async (req, { params }) => {
  const user = await requireHmsApi(["admin", "doctor", "nurse", "reception"]);
  const { id } = await params;
  const p = await body<Record<string, string>>(req);
  const fields: HmsPatientEditableField[] = [
    "name", "gender", "dob", "phone", "email", "address", "blood_group",
    "allergies", "chronic", "emergency_contact", "insurance", "notes",
  ];
  const supplied = Object.keys(p);
  const unsupported = supplied.filter((field) =>
    !fields.includes(field as HmsPatientEditableField) ||
    !canEditHmsPatientField(user.role, field as HmsPatientEditableField)
  );
  if (unsupported.length) {
    return json({ error: "Your role cannot update one or more supplied patient fields." }, 403);
  }
  if (!supplied.length) return json({ error: "Nothing to update" }, 422);
  if (!hGet("SELECT id FROM hms_patients WHERE id = ?", [id])) {
    return json({ error: "Patient not found." }, 404);
  }
  for (const field of supplied) {
    if (typeof p[field] !== "string" || p[field].length > 4000) {
      return json({ error: "Patient field values must be valid strings within the allowed length." }, 422);
    }
  }
  if (p.name !== undefined && !p.name.trim()) return json({ error: "Patient name cannot be empty." }, 422);
  if (p.gender !== undefined && !["Female", "Male", "Other", "Unknown"].includes(p.gender)) {
    return json({ error: "Invalid patient gender value." }, 422);
  }
  if (p.dob !== undefined && p.dob !== "" && !/^\\d{4}-\\d{2}-\\d{2}$/.test(p.dob)) {
    return json({ error: "Date of birth must use YYYY-MM-DD." }, 422);
  }
  const sets: string[] = [];
  const values: unknown[] = [];
  for (const field of supplied as HmsPatientEditableField[]) {
    sets.push(`${field} = ?`);
    values.push(p[field].trim() || null);
  }
  hRun(`UPDATE hms_patients SET ${sets.join(", ")} WHERE id = ?`, [...values, id]);
  hAudit(user, "updated", "patient", id, `Updated patient fields: ${supplied.sort().join(", ")}`);
  return json({ ok: true });
});

export const dynamic = "force-dynamic";
