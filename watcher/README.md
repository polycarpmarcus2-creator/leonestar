# Leonestar counter agent

Run this small Node process on the Windows counter computer that has the printers or scanner installed. It reads Windows PrintService completion events and periodically reports installed printers and WIA-visible scanners to the Leonestar dashboard.

## One-time setup

1. Run `backend/migrations/20261213_discovered_devices.sql`, `20261214_printer_status.sql`, `20261215_print_dispatches.sql`, `20261216_receipt_printer_defaults.sql`, `20261217_smart_printer_pools.sql`, `20261218_print_paper_size.sql`, and `20261219_print_sales_payment.sql` in that order against the Leonestar PostgreSQL database.
2. Run `npm install` in both `backend` and `watcher` to install PDF counting and Windows print support.
3. In `watcher/.env`, set:
   - `API_URL=https://leonestar-backend.onrender.com` for the current deployed backend, or `http://localhost:5000` when it runs on the counter computer.
   - `BRANCH_ID` to the ID of this counter's branch.
   - `WATCHER_API_KEY` to the same key configured on the backend.
   - `POLL_SECONDS=5` (optional; print event polling interval).
   - `DEVICE_SYNC_SECONDS=5` (optional; printer status and device inventory interval).
4. Install the printer/scanner drivers in Windows. A scanner is listed only if its driver exposes it through Windows Image Acquisition (WIA).
5. Enable the PrintService Operational log in an elevated PowerShell window: `wevtutil sl Microsoft-Windows-PrintService/Operational /e:true`.
6. From this folder, run `npm start`. Keep it running on the counter computer; it can be installed as a Windows startup task later.
7. In **Admin → Printers**, choose from the counter computer's discovered Windows queues. Printers connected by USB or available on the same Wi-Fi network appear once Windows has installed their driver. Choose **Black & white** or **Colour** and attach the matching page-rate service. Enter the same **Physical device group** for every queue that belongs to one actual printer (for example, `L3350-1` for its B&W and Colour queues). Queues in the same branch and print type must share the same rate service and price.
8. Use **Print** in Leonestar to choose B&W or Colour. The watcher checks Windows queue jobs and waiting pages, then routes each job to the least-loaded compatible physical printer. Set one receipt queue as the default in **Admin → Printers**. After checkout, Leonestar automatically sends the receipt to that printer; the sale is marked printed after Windows confirms the job.
9. Word files printed from the counter computer are billed from the Windows spooler event log.

Use HTTPS for a hosted backend. The agent intentionally allows plain HTTP only for localhost because its watcher key is sent with each request. A Word print from another PC is visible only when the watcher can read the event log on that print server or client.
