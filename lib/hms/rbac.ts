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
