import { body, json, qp, route } from "@/lib/api";
import { requireHmsApi } from "@/lib/hms/auth";
import { hAudit, hNow, hRun, hUid, hmsReady, hGet } from "@/lib/hms/db";
import { listPatients } from "@/lib/hms/queries";
import { canEditHmsPatientField, type HmsPatientEditableField } from "@/lib/hms/rbac";

export const GET = route(async (req) => {
  const user = await requireHmsApi();
  hmsReady();
  const p = qp(req);
  return json(listPatients({ q: p.get("q") ?? undefined, sort: p.get("sort") ?? undefined, limit: p.get("limit") ? Number(p.get("limit")) : undefined }, user.role));
});

export const POST = route(async (req) => {
  const user = await requireHmsApi(["admin", "doctor", "nurse", "reception"]);
  const p = await body<Record<string, string>>(req);
  const editableFields: HmsPatientEditableField[] = [
    "name", "gender", "dob", "phone", "email", "address", "blood_group",
    "allergies", "chronic", "emergency_contact", "insurance", "notes",
  ];
  const supplied = Object.keys(p);
  const unsupported = supplied.filter((field) =>
    !editableFields.includes(field as HmsPatientEditableField) ||
    !canEditHmsPatientField(user.role, field as HmsPatientEditableField)
  );
  if (unsupported.length) {
    return json({ error: "Your role cannot set one or more supplied patient fields." }, 403);
  }
  for (const field of supplied) {
    if (typeof p[field] !== "string" || p[field].length > 4000) {
      return json({ error: "Patient field values must be valid strings within the allowed length." }, 422);
    }
  }
  if (typeof p.name !== "string" || !p.name.trim()) return json({ error: "A patient name is required." }, 422);
  if (p.name.trim().length > 160) return json({ error: "Patient name is too long." }, 422);
  if (p.gender && !["Female", "Male", "Other", "Unknown"].includes(p.gender)) {
    return json({ error: "Invalid patient gender value." }, 422);
  }
  if (p.dob && !/^\\d{4}-\\d{2}-\\d{2}$/.test(p.dob)) {
    return json({ error: "Date of birth must use YYYY-MM-DD." }, 422);
  }
  if (p.blood_group && !["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].includes(p.blood_group)) {
    return json({ error: "Invalid blood group value." }, 422);
  }
  const value = (field: HmsPatientEditableField) => {
    const raw = p[field]?.trim();
    return raw ? raw : null;
  };
  const next = hGet<{ c: number }>("SELECT COUNT(*) AS c FROM hms_patients");
  const seq = 1001 + Number(next?.c ?? 0);
  let mrn = `MRN-${seq}`;
  while (hGet("SELECT id FROM hms_patients WHERE mrn = ?", [mrn])) mrn = `MRN-${seq + Math.floor(Math.random() * 900) + 1}`;
  const id = hUid("pat");
  hRun(
    `INSERT INTO hms_patients (id, mrn, name, gender, dob, phone, email, address, blood_group, allergies, chronic,
      emergency_contact, insurance, notes, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      id, mrn, p.name.trim(), p.gender ?? "Unknown", value("dob"), value("phone"), value("email"),
      value("address"), value("blood_group"), value("allergies"), value("chronic"),
      value("emergency_contact"), value("insurance"), value("notes"), hNow(),
    ]
  );
  hAudit(user, "created", "patient", id, `Registered patient ${mrn}; fields: ${supplied.sort().join(", ")}`);
  return json({ ok: true, id, mrn }, 201);
});

export const dynamic = "force-dynamic";
