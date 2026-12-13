# Leonestar counter agent

Run this small Node process on the Windows counter computer that has the printers or scanner installed. It reads Windows PrintService completion events and periodically reports installed printers and WIA-visible scanners to the Leonestar dashboard.

## One-time setup

1. Run `backend/migrations/20261213_discovered_devices.sql` against the Leonestar PostgreSQL database.
2. Run `backend/migrations/20261214_printer_status.sql` to add Windows-reported status fields.
3. In `watcher/.env`, set:
   - `API_URL` to the backend origin only, such as `http://localhost:5000` when the backend runs on this same computer, or the deployed backend HTTPS origin such as `https://your-backend.example.com`.
   - `BRANCH_ID` to the ID of this counter's branch.
   - `WATCHER_API_KEY` to the same key configured on the backend.
   - `POLL_SECONDS=5` (optional; print event polling interval).
   - `DEVICE_SYNC_SECONDS=5` (optional; printer status and device inventory interval).
4. Install the printer/scanner drivers in Windows. A scanner is listed only if its driver exposes it through Windows Image Acquisition (WIA).
5. From this folder, run `npm start`. Keep it running on the counter computer; it can be installed as a Windows startup task later.
6. Open the Leonestar dashboard. Printer status refreshes every five seconds. A driver that does not report its state appears as **Unknown**, not falsely online.

Use HTTPS for a hosted backend. The agent intentionally allows plain HTTP only for localhost because its watcher key is sent with each request.
