# Windows source installation — secure first-run

This guide applies to the source checkout. It requires Windows 10/11 and Node.js
22.13 or newer. The first-install path creates a unique administrator; it does not
create a public demo login or patient seed.

## Install

1. Copy the complete source folder to a local NTFS directory with a private ACL.
2. Open PowerShell in the project root.
3. Run:
   ```powershell
   .\aybek-hms\scripts\install\01-setup.ps1
   .\aybek-hms\scripts\install\02-install.ps1
   .\aybek-hms\scripts\install\03-seed.ps1
   .\aybek-hms\scripts\install\04-start.ps1
   ```
4. During step 3, enter the first administrator name and email. A cryptographically
   random one-time password is displayed; store it securely.
5. Open <http://127.0.0.1:3000/hms/login> on the same computer.

The first-admin helper refuses a database with existing records. It will not
overwrite, seed, reset or migrate an existing hospital database. A database with
records but no usable administrator requires a reviewed recovery procedure and
a verified backup.

## Network access

The application binds to loopback only. Direct non-loopback binding is rejected.
For LAN access, use a separately reviewed TLS reverse proxy, trusted certificate,
and firewall rules that block direct access to the Next.js port. This repository
does not provision or validate that topology.

## Backup and validation

Use the SQLite snapshot utility, not a raw copy of the active database/WAL/SHM.
Encrypt off-device backups and verify restoration to a separate database before
any cutover. This guide is not clinical/production approval.
