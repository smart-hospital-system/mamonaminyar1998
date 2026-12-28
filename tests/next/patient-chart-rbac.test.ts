import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { hmsReady, hRun, hNow } from "../../lib/hms/db";
import { patientChart, listPatients } from "../../lib/hms/queries";

const dir = mkdtempSync(path.join(tmpdir(), "ash-patient-chart-rbac-"));
process.env.SLOTLY_DB_PATH = path.join(dir, "synthetic-chart.sqlite3");
const db = hmsReady();
const patientId = "synthetic-chart-patient";
const now = hNow();

hRun(
  "INSERT INTO hms_patients (id,mrn,name,gender,dob,phone,email,address,blood_group,allergies,chronic,emergency_contact,insurance,notes,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  [patientId,"SYN-CHART-001","Synthetic Patient","female","1990-01-01","+10000000000","synthetic@example.invalid","Synthetic Street","O+","Synthetic allergy","Synthetic chronic history","Synthetic emergency contact","Synthetic Insurance","Synthetic clinical note",now],
);
hRun("INSERT INTO hms_encounters (id,patient_id,doctor_id,department,diagnosis,created_at) VALUES (?,?,?,?,?,?)",
  ["synthetic-encounter",patientId,"synthetic-doctor","opd","Synthetic diagnosis",now]);
hRun("INSERT INTO hms_prescriptions (id,rx_no,patient_id,doctor_id,status,created_at) VALUES (?,?,?,?,?,?)",
  ["synthetic-rx","SYN-RX-001",patientId,"synthetic-doctor","pending",now]);
hRun("INSERT INTO hms_lab_orders (id,patient_id,panel,test_name,created_at) VALUES (?,?,?,?,?)",
  ["synthetic-lab",patientId,"Synthetic panel","Synthetic lab test",now]);
hRun("INSERT INTO hms_imaging_orders (id,patient_id,modality,body_part,created_at) VALUES (?,?,?,?,?)",
  ["synthetic-imaging",patientId,"X-ray","Synthetic body part",now]);
hRun("INSERT INTO hms_admissions (id,patient_id,admitted_at,created_at) VALUES (?,?,?,?)",
  ["synthetic-admission",patientId,now,now]);
hRun("INSERT INTO hms_invoices (id,invoice_no,patient_id,items,created_at) VALUES (?,?,?,?,?)",
  ["synthetic-invoice","SYN-INV-001",patientId,"[]",now]);
hRun("INSERT INTO hms_surgeries (id,patient_id,surgeon,procedure_name,theatre,scheduled_at,created_at) VALUES (?,?,?,?,?,?,?)",
  ["synthetic-surgery",patientId,"Synthetic surgeon","Synthetic procedure","Synthetic theatre",now,now]);

after(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
  delete process.env.SLOTLY_DB_PATH;
});

test("reception sees contact and billing data, not clinical or departmental chart content", () => {
  const chart = patientChart(patientId, "reception");
  assert.equal(chart.patient?.phone, "+10000000000");
  assert.equal(chart.patient?.insurance, "Synthetic Insurance");
  assert.equal(chart.patient?.allergies, null);
  assert.equal(chart.patient?.chronic, null);
  assert.equal(chart.patient?.notes, null);
  assert.equal(chart.patient?.blood_group, null);
  assert.equal(chart.encounters.length, 0);
  assert.equal(chart.prescriptions.length, 0);
  assert.equal(chart.labs.length, 0);
  assert.equal(chart.imaging.length, 0);
  assert.equal(chart.admissions.length, 0);
  assert.equal(chart.invoices.length, 1);
  assert.equal(chart.surgeries.length, 0);
});

test("pharmacy sees prescriptions and medication-relevant history without contact or billing details", () => {
  const chart = patientChart(patientId, "pharmacist");
  assert.equal(chart.patient?.phone, null);
  assert.equal(chart.patient?.address, null);
  assert.equal(chart.patient?.allergies, "Synthetic allergy");
  assert.equal(chart.patient?.chronic, "Synthetic chronic history");
  assert.equal(chart.patient?.insurance, null);
  assert.equal(chart.prescriptions.length, 1);
  assert.equal(chart.encounters.length, 0);
  assert.equal(chart.labs.length, 0);
  assert.equal(chart.imaging.length, 0);
  assert.equal(chart.invoices.length, 0);
  assert.equal(chart.surgeries.length, 0);
});

test("laboratory and radiology see only their diagnostic section plus the identifiers they need", () => {
  const lab = patientChart(patientId, "lab");
  assert.equal(lab.patient?.blood_group, "O+");
  assert.equal(lab.patient?.phone, null);
  assert.equal(lab.patient?.allergies, null);
  assert.equal(lab.labs.length, 1);
  assert.equal(lab.imaging.length, 0);
  assert.equal(lab.prescriptions.length, 0);
  assert.equal(lab.invoices.length, 0);

  const radiology = patientChart(patientId, "radiology");
  assert.equal(radiology.patient?.phone, null);
  assert.equal(radiology.patient?.allergies, "Synthetic allergy");
  assert.equal(radiology.imaging.length, 1);
  assert.equal(radiology.labs.length, 0);
  assert.equal(radiology.prescriptions.length, 0);
  assert.equal(radiology.invoices.length, 0);
});

test("the clinical team retains the full chart while every result remains synthetic", () => {
  const chart = patientChart(patientId, "doctor");
  assert.equal(chart.patient?.phone, "+10000000000");
  assert.equal(chart.patient?.notes, "Synthetic clinical note");
  assert.equal(chart.encounters.length, 1);
  assert.equal(chart.prescriptions.length, 1);
  assert.equal(chart.labs.length, 1);
  assert.equal(chart.imaging.length, 1);
  assert.equal(chart.admissions.length, 1);
  assert.equal(chart.invoices.length, 0); // Billing remains restricted to its assigned roles.
  assert.equal(chart.surgeries.length, 1);
});

test("the patient register returns only identity and section data allowed to each role", () => {
  const receptionist = listPatients({ limit: 10 }, "reception").items.find((row) => row.id === patientId)!;
  assert.ok(receptionist);
  assert.equal(receptionist.name, "Synthetic Patient");
  assert.equal(receptionist.mrn, "SYN-CHART-001");
  assert.equal(receptionist.phone, "+10000000000");
  assert.equal(receptionist.blood_group, null);
  assert.equal(receptionist.allergies, null);
  assert.equal(receptionist.visits, 0);
  assert.equal(receptionist.last_visit, null);
  assert.equal(receptionist.open_rx, 0);

  const pharmacist = listPatients({ limit: 10 }, "pharmacist").items.find((row) => row.id === patientId)!;
  assert.equal(pharmacist.phone, null);
  assert.equal(pharmacist.allergies, "Synthetic allergy");
  assert.equal(pharmacist.blood_group, null);
  assert.equal(pharmacist.open_rx, 0);

  const lab = listPatients({ limit: 10 }, "lab").items.find((row) => row.id === patientId)!;
  assert.equal(lab.phone, null);
  assert.equal(lab.blood_group, "O+");
  assert.equal(lab.allergies, null);
  assert.equal(lab.visits, 0);

  const doctor = listPatients({ limit: 10 }, "doctor").items.find((row) => row.id === patientId)!;
  assert.equal(doctor.phone, "+10000000000");
  assert.equal(doctor.blood_group, "O+");
  assert.equal(doctor.allergies, "Synthetic allergy");
  assert.equal(doctor.visits, 1);
  assert.ok(doctor.last_visit);
  assert.equal(doctor.open_rx, 1);
});
