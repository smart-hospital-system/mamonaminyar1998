# Offline deployment — secure hospital installation

This guide applies to the prebuilt offline disc created by the current
`npm run release:iso` workflow. The disc contains the standalone application and
a secure first-run helper. It does **not** contain a hospital database, demo
accounts, synthetic patient records, or a private licence signing key.

## Prepare the offline computer

1. Ensure Node.js 22.13 or newer is installed. If no internet is available, place
   the trusted Node.js x64 installer in the disc's `TOOLS\` folder before making
   the ISO.
2. Copy the disc's `HOSPITAL` folder to a fixed local drive, for example
   `C:\AybekHMS`.
3. Double-click `START-HOSPITAL.bat`.
4. On a new empty database, enter the first administrator's name and email.
5. The helper creates one administrator with a unique random password and shows
   it once. Store it securely; it is not saved to a file.
6. Open <http://127.0.0.1:3000/hms/login> on that computer.

The disc does not seed synthetic patients or staff.

## Existing installations

The installer excludes database files during program-file copy. Existing patient
records are preserved. If the existing database has legacy built-in demo
accounts, the helper requests the exact confirmation `DEACTIVATE-DEMO` before
disabling only those known demo users and revoking their sessions. Other staff
and clinical/financial records remain intact. If the database cannot be safely
inspected or recovered, startup stops rather than replacing it.

## Network access

Direct LAN binding is disabled. LAN access requires a separately reviewed TLS
reverse proxy with a trusted certificate and firewall rules blocking direct
access to the Next.js port. The disc does not configure or validate that network
topology.

## Backups

Use consistent SQLite snapshots, encrypt them, and store copies away from the
server. Do not copy the live database, WAL and SHM as separate files. Verify a
restore into a new isolated database before any cutover.

## Clinical validation

A successful installation does not certify clinical workflows. Independent
clinical, security, regulatory, backup/restore, printer and diagnostic-device
validation is required before real patient use.
