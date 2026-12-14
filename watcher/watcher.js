import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, writeFile, rename, appendFile, mkdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import pkg from 'pdf-to-printer'; const { print } = pkg;

const execFileAsync = promisify(execFile);

const here = path.dirname(fileURLToPath(import.meta.url));
const STATE_FILE = path.join(here, 'state.json');
const STATE_TEMP_FILE = path.join(here, 'state.json.tmp');
const REJECTED_FILE = path.join(here, 'rejected.log');

const API_URL = process.env.API_URL || 'http://localhost:5000';
const WATCHER_API_KEY = process.env.WATCHER_API_KEY;
const BRANCH_ID = Number(process.env.BRANCH_ID);
const POLL_SECONDS = Number(process.env.POLL_SECONDS) || 2;
const DEVICE_SYNC_SECONDS = Number(process.env.DEVICE_SYNC_SECONDS) || 5;

const LOG_NAME = 'Microsoft-Windows-PrintService/Operational';


const MESSAGE_PATTERN =
  /^Document (\d+), (.+?) owned by (.+?) on (.+?) was printed on (.+?) through port (.+?)\.\s+Size in bytes: (\d+)\.\s+Pages printed: (\d+)\./s;

function log(message) {
  console.log(`[${new Date().toLocaleString('en-GB')}] ${message}`);
}

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}



async function runPowerShell(script) {
  const fullScript = '$ProgressPreference = "SilentlyContinue"; [Console]::OutputEncoding = [System.Text.Encoding]::UTF8; ' + script;
  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(fullScript, 'utf16le').toString('base64')],
      { maxBuffer: 20 * 1024 * 1024, windowsHide: true }
    );
    return stdout.trim();
  } catch (error) {
    const details = String(error.stderr || '').trim();
    throw new Error(details || `PowerShell exited with code ${error.code ?? 'unknown'}`);
  }
}

async function getLatestRecordId() {
  const script = `
    try {
      Get-WinEvent -LogName '${LOG_NAME}' -FilterXPath '*[System[EventID=307]]' -MaxEvents 1 -ErrorAction SilentlyContinue |
        Select-Object -ExpandProperty RecordId
    } catch {
      if ($_.FullyQualifiedErrorId -notlike 'NoMatchingEventsFound*') {
        [Console]::Error.WriteLine($_.Exception.Message)
        exit 1
      }
    }
  `;

  const output = await runPowerShell(script);

  return Number(output) || 0;
}

async function readNewEvents(lastRecordId) {
  const script = `
    try {
      $events = @(
        Get-WinEvent -FilterHashtable @{ LogName='${LOG_NAME}'; Id=307 } -ErrorAction SilentlyContinue |
          Where-Object { $_.RecordId -gt ${lastRecordId} } |
          Sort-Object RecordId |
          Select-Object RecordId, @{Name='Time';Expression={$_.TimeCreated.ToString('yyyy-MM-ddTHH:mm:ss.fffzzz')}}, Message
      )
      if ($events.Count -gt 0) { ConvertTo-Json -InputObject $events -Compress }
    } catch {
      if ($_.FullyQualifiedErrorId -notlike 'NoMatchingEventsFound*') {
        [Console]::Error.WriteLine($_.Exception.Message)
        exit 1
      }
    }
  `;

  const output = await runPowerShell(script);

  if (!output) {
    return [];
  }

  const parsed = JSON.parse(output);


  return Array.isArray(parsed) ? parsed : [parsed];
}

async function discoverWindowsDevices() {
  const script = `
    $devices = @()
    try {
      Get-CimInstance -ClassName Win32_Printer -ErrorAction SilentlyContinue | ForEach-Object {
        $queue = Get-Printer -Name $_.Name -ErrorAction SilentlyContinue
        $reportedStatus = [string]$queue.PrinterStatus
        $normalizedStatus = switch ($reportedStatus) {
          'Normal' { 3; break }
          'Printing' { 4; break }
          'Warmup' { 5; break }
          'Offline' { 7; break }
          'Error' { 7; break }
          default { [int]$_.PrinterStatus }
        }
        $portName = [string]$_.PortName
        $port = Get-PrinterPort -Name $portName -ErrorAction SilentlyContinue
        $networkAddress = [string]$port.PrinterHostAddress
        $connectionType = if ($_.Network -or $networkAddress -or $portName -like 'WSD-*') { 'network' } else { 'local' }
        $queueJobs = @(Get-PrintJob -PrinterName $_.Name -ErrorAction SilentlyContinue)
        $queuedPages = 0
        foreach ($queueJob in $queueJobs) {
          $jobPages = 0
          if ($queueJob.PSObject.Properties['TotalPages']) {
            $jobPages = [int]$queueJob.TotalPages
          }
          if ($jobPages -lt 1) { $jobPages = 1 }
          $queuedPages += $jobPages
        }
        $devices += [pscustomobject]@{
          key = [string]$_.Name
          name = [string]$_.Name
          kind = 'printer'
          driverName = [string]$_.DriverName
          connectionType = [string]$connectionType
          networkAddress = [string]$networkAddress
          portName = [string]$portName
          isDefault = [bool]$_.Default
          printerStatus = [int]$normalizedStatus
          workOffline = [bool]$_.WorkOffline
          detectedErrorState = [int]$_.DetectedErrorState
          queuedJobCount = $queueJobs.Count
          queuedPageCount = $queuedPages
        }
      }
    } catch {}
    try {
      $manager = New-Object -ComObject WIA.DeviceManager -ErrorAction SilentlyContinue
      foreach ($info in $manager.DeviceInfos) {
        if ($info.Type -eq 1) {
          $name = [string]$info.Properties.Item('Name').Value
          $devices += [pscustomobject]@{
            key = [string]$info.DeviceID
            name = $name
            kind = 'scanner'
            driverName = 'Windows Image Acquisition (WIA)'
            isDefault = $false
          }
        }
      }
    } catch {}
    ConvertTo-Json -InputObject @($devices) -Compress -Depth 4
  `;
  const output = await runPowerShell(script);
  if (!output) return [];
  const parsed = JSON.parse(output);
  return Array.isArray(parsed) ? parsed : [parsed];
}

async function syncDevices() {
  const devices = await discoverWindowsDevices();
  const response = await fetch(`${API_URL}/api/devices/sync`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-watcher-key': WATCHER_API_KEY,
    },
    body: JSON.stringify({
      branchId: BRANCH_ID,
      computerName: process.env.COMPUTERNAME || 'Counter computer',
      devices,
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.message || `Device sync failed (${response.status})`);
  }
  const printers = devices.filter((device) => device.kind === 'printer');
  const online = printers.filter((device) => device.workOffline === false && [3, 4, 5].includes(device.printerStatus)).length;
  log(`Device status updated: ${online}/${printers.length} printer(s) reporting ready; ${devices.filter((device) => device.kind === 'scanner').length} WIA scanner(s) found`);
}

async function processQueuedPrint() {
  const response = await fetch(`${API_URL}/api/print-jobs/dispatch/next`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-watcher-key': WATCHER_API_KEY },
    body: JSON.stringify({ branchId: BRANCH_ID }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`Print queue poll failed (${response.status})`);
  const { job } = await response.json();
  if (!job) return;

  const workingDir = path.join(here, 'print-jobs');
  const prefix = job.dispatch_type === 'receipt' ? 'POSRECEIPT' : 'POSDISPATCH';
  const filePath = path.join(workingDir, `${prefix}-${job.dispatch_id}.pdf`);
  await mkdir(workingDir, { recursive: true });
  try {
    await writeFile(filePath, Buffer.from(job.document_data, 'base64'));
    const requestedPaperSize = job.paper_size || 'A4';
    const paperSize = ({ Letter: 'letter', Legal: 'legal' })[requestedPaperSize] || requestedPaperSize;
    log(`Printing dispatch ${job.dispatch_id} on ${job.printer_name} with paper size ${paperSize}`);
    await print(filePath, {
      printer: job.printer_name,
      pages: job.page_range || undefined,
      copies: job.copies,
      paperSize,
      monochrome: job.printer_type === 'bw',
      silent: true,
      printDialog: false,
    });
    await reportDispatch(job.dispatch_id, true);
    log(`Submitted POS dispatch ${job.dispatch_id} to ${job.printer_name}; waiting for spooler confirmation`);
  } catch (error) {
    await reportDispatch(job.dispatch_id, false, error.message).catch(() => {});
    log(`Print dispatch ${job.dispatch_id} failed: ${error.message}`);
  } finally {
    await rm(filePath, { force: true }).catch(() => {});
  }
}

async function reportDispatch(dispatchId, success, reason = '') {
  const response = await fetch(`${API_URL}/api/print-jobs/dispatch/${dispatchId}/result`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-watcher-key': WATCHER_API_KEY },
    body: JSON.stringify({ success, reason }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`Print result report failed (${response.status})`);
}

function parseEvent(event) {
  const match = MESSAGE_PATTERN.exec(event.Message);

  if (!match) {
    return null;
  }

  return {
    windowsJobId: Number(match[1]),
    documentName: match[2],
    clientPc: match[4].replace(/^\\+/, ''),
    printerName: match[5],
    pageCount: Number(match[8]),
    printedAt: event.Time,
  };
}



async function loadState() {
  try {
    const text = await readFile(STATE_FILE, 'utf8');
    const state = JSON.parse(text);

    return {
      lastRecordId: Number(state.lastRecordId) || 0,
      pending: Array.isArray(state.pending) ? state.pending : [],
    };
  } catch (error) {
    return null;
  }
}

async function saveState(state) {
  await writeFile(STATE_TEMP_FILE, JSON.stringify(state, null, 2));
  await rename(STATE_TEMP_FILE, STATE_FILE);
}

async function sendJob(job) {
  let response;

  try {
    response = await fetch(`${API_URL}/api/print-jobs/ingest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-watcher-key': WATCHER_API_KEY,
      },
      body: JSON.stringify({
        branchId: BRANCH_ID,
        printerName: job.printerName,
        windowsJobId: job.windowsJobId,
        documentName: job.documentName,
        clientPc: job.clientPc,
        pageCount: job.pageCount,
        printedAt: job.printedAt,
      }),
      signal: AbortSignal.timeout(10000),
    });
  } catch (error) {
    log(`Backend not reachable (${error.message}). Will try again.`);
    return 'retry';
  }

  if (response.ok) {
    const body = await response.json();

    if (body.duplicate) {
      log(`Already recorded: ${job.printerName}, job ${job.windowsJobId}`);
    } else {
      log(`Sent: ${job.printerName}, ${job.pageCount} page(s), "${job.documentName}"`);
    }

    return 'sent';
  }

  if (response.status === 401) {
    log('The backend refused the watcher key. Check WATCHER_API_KEY in watcher/.env.');
    return 'retry';
  }

  if (response.status === 408 || response.status === 429 || response.status >= 500) {
    log(`Backend problem (status ${response.status}). Will try again.`);
    return 'retry';
  }

  let reason = `status ${response.status}`;

  try {
    const body = await response.json();
    reason = body.message || reason;
  } catch (error) {
    
  }

  log(`Rejected by the backend: ${reason} (${job.printerName}, job ${job.windowsJobId})`);

  await appendFile(
    REJECTED_FILE,
    JSON.stringify({ rejectedAt: new Date().toISOString(), reason, job }) + '\n'
  );

  return 'rejected';
}

async function deliverPending(state) {
  if (state.pending.length === 0) {
    return;
  }

  const remaining = [...state.pending];

  while (remaining.length > 0) {
    const result = await sendJob(remaining[0]);

    if (result === 'retry') {
      break;
    }

    remaining.shift();
  }

  if (remaining.length !== state.pending.length) {
    state.pending = remaining;
    await saveState(state);
  }

  if (state.pending.length > 0) {
    log(`${state.pending.length} job(s) waiting to be sent`);
  }
}



async function tick(state) {
  const events = await readNewEvents(state.lastRecordId);

  events.sort((a, b) => a.RecordId - b.RecordId);

  for (const event of events) {
    const job = parseEvent(event);

    if (!job) {
      log(`Could not read this print event, skipped: ${event.Message}`);
    } else if (job.pageCount < 1) {
      log(`Skipped a job with 0 pages on ${job.printerName}`);
    } else {
      state.pending.push(job);
      log(`Found: ${job.printerName}, ${job.pageCount} page(s), "${job.documentName}"`);
    }

    state.lastRecordId = event.RecordId;
  }

  if (events.length > 0) {
    await saveState(state);
  }

  await deliverPending(state);
}

async function start() {
  if (!WATCHER_API_KEY || !Number.isInteger(BRANCH_ID) || BRANCH_ID <= 0) {
    console.error('Set WATCHER_API_KEY and BRANCH_ID in watcher/.env');
    process.exit(1);
  }

  const apiUrl = new URL(API_URL);
  const localHosts = new Set(['localhost', '127.0.0.1', '::1']);
  if (apiUrl.protocol !== 'https:' && !(apiUrl.protocol === 'http:' && localHosts.has(apiUrl.hostname))) {
    console.error('Use HTTPS for a hosted API_URL. HTTP is allowed only for localhost.');
    process.exit(1);
  }

  let state = await loadState();

  if (!state) {
    try {
      const latest = await getLatestRecordId();

      state = { lastRecordId: latest, pending: [] };
      await saveState(state);

      log(`First run: starting after event ${latest}. Older print jobs are ignored.`);
    } catch (error) {
      console.error(`Could not read the Windows print log: ${error.message}`);
      process.exit(1);
    }
  }

  log(`Watcher running for branch ${BRANCH_ID}, checking every ${POLL_SECONDS}s, sending to ${API_URL}`);
  let lastDeviceSync = 0;
  void pollPrintQueue();

  while (true) {
    try {
      await tick(state);
    } catch (error) {
      log(`Print log polling failed: ${error.message}`);
    }

    if (Date.now() - lastDeviceSync >= DEVICE_SYNC_SECONDS * 1000) {
      try {
        await syncDevices();
        lastDeviceSync = Date.now();
      } catch (error) {
        log(`Device discovery could not sync: ${error.message}`);
        lastDeviceSync = Date.now();
      }
    }

    await sleep(POLL_SECONDS * 1000);
  }
}

async function pollPrintQueue() {
  while (true) {
    try {
      await processQueuedPrint();
    } catch (error) {
      log(`Print queue processing failed: ${error.message}`);
    }
    await sleep(POLL_SECONDS * 1000);
  }
}

start();
