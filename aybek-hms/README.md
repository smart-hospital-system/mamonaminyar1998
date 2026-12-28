# Aybek Hospital — local installation notes

This folder contains installation scripts and operational notes for the hospital
application. Use Node.js **22.13 or newer**.

## Secure first installation

Run the four installation scripts in order from the project root:

```powershell
.\aybek-hms\scripts\install\01-setup.ps1
.\aybek-hms\scripts\install\02-install.ps1
.\aybek-hms\scripts\install\03-seed.ps1
.\aybek-hms\scripts\install\04-start.ps1
```

Step 03 creates one administrator on a new, empty database and displays a unique
random password once. Save it securely. It does not create public demo accounts
or synthetic patient records. If a database already contains records, the helper
does not replace or seed it; use a reviewed access-recovery process if needed.

Open <http://127.0.0.1:3000/hms/login> on the same computer.

## Staff accounts

After initial login, create an independent account for each staff member, using
the approved role matrix and least privilege. Never share credentials.

## Network access

The application is local-only and binds to loopback. Direct LAN binding is
disabled. Multi-computer access requires a separately reviewed TLS reverse
proxy, trusted certificate, and firewall rules that block direct application-port
access. This repository does not yet provision or validate that topology.

## Data protection

Keep the SQLite database and backups in a private location with restricted
Windows ACLs. Use consistent SQLite snapshots; do not raw-copy a live database,
WAL, and SHM separately. Encrypt off-device backups and verify restore in an
isolated environment before any cutover.

This package is not clinically certified or approved for production use.
