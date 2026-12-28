import type { HmsRole } from "./auth";

/**
 * Patient chart visibility is intentionally narrower than the patient register.
 * It separates identity/contact, clinical, pharmacy, diagnostics and billing
 * data so a signed-in account does not automatically receive the whole chart.
 */
export const HMS_PATIENT_CHART_ROLES = {
  encounters: ["admin", "doctor", "nurse"],
  prescriptions: ["admin", "doctor", "pharmacist", "nurse"],
  labs: ["admin", "doctor", "nurse", "lab"],
  imaging: ["admin", "doctor", "nurse", "radiology"],
  admissions: ["admin", "doctor", "nurse"],
  invoices: ["admin", "nurse", "reception"],
  surgeries: ["admin", "doctor", "nurse"],
  contact: ["admin", "doctor", "nurse", "reception"],
  allergies: ["admin", "doctor", "nurse", "pharmacist", "radiology"],
  chronic: ["admin", "doctor", "nurse", "pharmacist"],
  insurance: ["admin", "nurse", "reception"],
  notes: ["admin", "doctor", "nurse"],
  bloodGroup: ["admin", "doctor", "nurse", "lab"],
} as const satisfies Record<string, readonly HmsRole[]>;

export type HmsPatientChartSection = keyof typeof HMS_PATIENT_CHART_ROLES;

export function canViewHmsPatientChartSection(
  role: HmsRole,
  section: HmsPatientChartSection,
): boolean {
  return HMS_PATIENT_CHART_ROLES[section].includes(role as never);
}


export const HMS_PATIENT_FIELD_WRITE_ROLES = {
  name: ["admin", "doctor", "nurse", "reception"],
  gender: ["admin", "doctor", "nurse", "reception"],
  dob: ["admin", "doctor", "nurse", "reception"],
  phone: ["admin", "doctor", "nurse", "reception"],
  email: ["admin", "doctor", "nurse", "reception"],
  address: ["admin", "doctor", "nurse", "reception"],
  emergency_contact: ["admin", "doctor", "nurse", "reception"],
  blood_group: ["admin", "doctor", "nurse"],
  allergies: ["admin", "doctor", "nurse"],
  chronic: ["admin", "doctor", "nurse"],
  notes: ["admin", "doctor", "nurse"],
  insurance: ["admin", "nurse", "reception"],
} as const satisfies Record<string, readonly HmsRole[]>;

export type HmsPatientEditableField = keyof typeof HMS_PATIENT_FIELD_WRITE_ROLES;

export function canEditHmsPatientField(role: HmsRole, field: HmsPatientEditableField): boolean {
  return HMS_PATIENT_FIELD_WRITE_ROLES[field].includes(role as never);
}
