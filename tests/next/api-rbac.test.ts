import assert from "node:assert/strict";
import test from "node:test";
import { canViewHmsPatientChartSection, HMS_PATIENT_CHART_ROLES, canEditHmsPatientField, HMS_PATIENT_FIELD_WRITE_ROLES } from "../../lib/hms/rbac";
import {
  HMS_API_RESOURCE_ROLES,
  canAccessHmsAiAction,
  canAccessHmsApiResource,
  type HmsApiResource,
  type HmsRole,
  ROLE_HOME,
} from "../../lib/hms/auth";

const allRoles: readonly HmsRole[] = [
  "admin",
  "doctor",
  "pharmacist",
  "lab",
  "radiology",
  "nurse",
  "reception",
];

const expected: Record<HmsApiResource, readonly HmsRole[]> = {
  patients: ["admin", "doctor", "pharmacist", "lab", "radiology", "nurse", "reception"],
  alerts: ["admin", "doctor", "pharmacist", "lab", "radiology", "nurse", "reception"],
  appointments: ["admin", "doctor", "nurse", "reception"],
  encounters: ["admin", "doctor", "nurse", "reception"],
  prescriptions: ["admin", "doctor", "pharmacist", "nurse"],
  lab: ["admin", "lab", "doctor"],
  imaging: ["admin", "radiology", "doctor"],
  beds: ["admin", "nurse", "doctor"],
  surgery: ["admin", "doctor", "nurse"],
  invoices: ["admin", "reception", "nurse"],
  medicines: ["admin", "pharmacist", "nurse"],
  analytics: ["admin", "doctor"],
  settings: ["admin"],
  license: ["admin"],
};

test("the API resource matrix matches the explicitly approved workspace role groups", () => {
  assert.deepEqual(HMS_API_RESOURCE_ROLES, expected);
});

test("each API resource allows only the roles assigned to its workspace", () => {
  for (const resource of Object.keys(expected) as HmsApiResource[]) {
    for (const role of allRoles) {
      assert.equal(
        canAccessHmsApiResource(role, resource),
        expected[resource].includes(role),
        `${role} access to ${resource} must match the workspace access policy`,
      );
    }
  }
});

test("administrative configuration and licensing endpoints are admin-only", () => {
  for (const role of allRoles) {
    assert.equal(canAccessHmsApiResource(role, "settings"), role === "admin");
    assert.equal(canAccessHmsApiResource(role, "license"), role === "admin");
  }
});

test("clinical and diagnostic reads are denied outside their assigned teams", () => {
  assert.equal(canAccessHmsApiResource("reception", "lab"), false);
  assert.equal(canAccessHmsApiResource("pharmacist", "lab"), false);
  assert.equal(canAccessHmsApiResource("nurse", "imaging"), false);
  assert.equal(canAccessHmsApiResource("lab", "imaging"), false);
  assert.equal(canAccessHmsApiResource("radiology", "beds"), false);
  assert.equal(canAccessHmsApiResource("reception", "surgery"), false);
});

test("non-administrative roles land on their own workspaces, not the aggregate command centre", () => {
  assert.deepEqual(ROLE_HOME, {
    admin: "/hms",
    doctor: "/hms/opd",
    pharmacist: "/hms/pharmacy",
    lab: "/hms/lab",
    radiology: "/hms/radiology",
    nurse: "/hms/inpatients",
    reception: "/hms/patients",
  });
});

test("AI endpoint actions follow clinical, pharmacy, laboratory and analytics role boundaries", () => {
  assert.equal(canAccessHmsAiAction("doctor", "triage"), true);
  assert.equal(canAccessHmsAiAction("nurse", "triage"), true);
  assert.equal(canAccessHmsAiAction("reception", "triage"), false);

  assert.equal(canAccessHmsAiAction("pharmacist", "screen"), true);
  assert.equal(canAccessHmsAiAction("pharmacist", "triage"), false);
  assert.equal(canAccessHmsAiAction("lab", "lab"), true);
  assert.equal(canAccessHmsAiAction("reception", "lab"), false);

  assert.equal(canAccessHmsAiAction("doctor", "insights"), true);
  assert.equal(canAccessHmsAiAction("nurse", "insights"), false);
  assert.equal(canAccessHmsAiAction("reception", "forecast"), false);
});

test("patient chart sections are restricted to the teams that need each data class", () => {
  assert.deepEqual(HMS_PATIENT_CHART_ROLES, {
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
  });
  assert.equal(canViewHmsPatientChartSection("reception", "encounters"), false);
  assert.equal(canViewHmsPatientChartSection("reception", "invoices"), true);
  assert.equal(canViewHmsPatientChartSection("pharmacist", "prescriptions"), true);
  assert.equal(canViewHmsPatientChartSection("pharmacist", "surgeries"), false);
  assert.equal(canViewHmsPatientChartSection("lab", "labs"), true);
  assert.equal(canViewHmsPatientChartSection("lab", "imaging"), false);
  assert.equal(canViewHmsPatientChartSection("radiology", "imaging"), true);
  assert.equal(canViewHmsPatientChartSection("radiology", "labs"), false);
});

test("patient field writes follow least-privilege role boundaries", () => {
  assert.deepEqual(HMS_PATIENT_FIELD_WRITE_ROLES, {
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
  });
  assert.equal(canEditHmsPatientField("reception", "phone"), true);
  assert.equal(canEditHmsPatientField("reception", "allergies"), false);
  assert.equal(canEditHmsPatientField("reception", "insurance"), true);
  assert.equal(canEditHmsPatientField("pharmacist", "allergies"), false);
  assert.equal(canEditHmsPatientField("lab", "blood_group"), false);
  assert.equal(canEditHmsPatientField("doctor", "notes"), true);
  assert.equal(canEditHmsPatientField("nurse", "chronic"), true);
});
