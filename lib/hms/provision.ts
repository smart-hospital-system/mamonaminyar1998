import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import bcrypt from "bcryptjs";
import { scoreCode } from "./passwords";
import { DEFAULT_SETTINGS } from "./db";

export type InitialOwnerInput = {
  name: string;
  email: string;
  password: string;
};

export type InitialOwner = {
  id: string;
  name: string;
  email: string;
  role: "admin";
};

function buildProductionSettings(ownerName: string) {
  return {
    ...DEFAULT_SETTINGS,
    identity: {
      ...DEFAULT_SETTINGS.identity,
      name: "Aybak Smart Hospital",
      name_short: "Aybak Hospital",
      name_local: "شفاخانه اختصاصی جراحی عمومی ایبک",
      license_no: "",
      tax_id: "",
      phone: "",
      emergency: "",
      email: "",
      website: "",
      address: "Aybak, Samangan, Afghanistan",
      city: "Aybak",
      country: "Afghanistan",
      timezone: "Asia/Kabul",
      currency: "AFN",
    },
    billing: {
      ...DEFAULT_SETTINGS.billing,
      currency: "AFN",
      accepted_currencies: ["AFN", "USD"],
    },
    license: {
      ...DEFAULT_SETTINGS.license,
      owner: ownerName,
    },
  };
}

/**
 * Create the first hospital administrator in a brand-new, empty Hms database.
 * This intentionally creates no synthetic patients, appointments, prescriptions,
 * inventory, admissions or demo staff.
 */
export function provisionHmsOwner(db: DatabaseSync, input: InitialOwnerInput): InitialOwner {
  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();
  const password = input.password;

  if (name.length < 2 || name.length > 160) {
    throw new Error("Administrator name must contain 2 to 160 characters.");
  }
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Enter a valid administrator email address.");
  }
  if (typeof password !== "string" || !scoreCode(password).acceptable) {
    throw new Error("Administrator password does not meet the hospital password-strength policy.");
  }

  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name GLOB 'hms_*'")
    .all() as { name: string }[];
  for (const { name: table } of tables) {
    if (!/^hms_[a-z0-9_]+$/.test(table)) {
      throw new Error("Unrecognized hospital table; manual review required.");
    }
    if (db.prepare(`SELECT 1 FROM "${table}" LIMIT 1`).get()) {
      throw new Error("Provisioning requires a new, empty hospital database. Existing records were preserved.");
    }
  }

  const id = `usr_${randomUUID()}`;
  const createdAt = new Date().toISOString();
  const passwordHash = bcrypt.hashSync(password, 12);
  const settings = buildProductionSettings(name);

  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare(
      "INSERT INTO hms_users (id, name, email, password_hash, role, department, title, active, created_at) VALUES (?,?,?,?,?,?,?,?,?)"
    ).run(id, name, email, passwordHash, "admin", "Administration", "Initial Hospital Administrator", 1, createdAt);

    const insertSetting = db.prepare(
      "INSERT INTO hms_settings (section, value, updated_at) VALUES (?,?,?)"
    );
    for (const [section, value] of Object.entries(settings)) {
      insertSetting.run(section, JSON.stringify(value), createdAt);
    }
    insertSetting.run(
      "deployment",
      JSON.stringify({
        mode: "production",
        provisioned_at: createdAt,
        provisioned_by: "initial-owner-provisioning",
        demo_seed_enabled: false,
      }),
      createdAt,
    );

    db.prepare(
      "INSERT INTO hms_audit (id, user_id, user_name, action, entity, entity_id, detail, created_at) VALUES (?,?,?,?,?,?,?,?)"
    ).run(
      `aud_${randomUUID()}`,
      id,
      name,
      "initial_owner_provisioned",
      "user",
      id,
      "Initial hospital administrator created through explicit first-run provisioning.",
      createdAt,
    );

    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }

  return { id, name, email, role: "admin" };
}
