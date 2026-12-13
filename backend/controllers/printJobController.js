import { asyncHandler } from '../utils/asyncHandler.js';
import { AppError } from '../utils/AppError.js';
import { parseId } from '../utils/validators.js';
import {
  findPrinterByBranchAndName,
  insertPrintJob,
  getPrintJobs,
  findPrintJobWithBranch,
  markSpoiled,
  findPrintJobByDispatch,
} from '../models/printJobModel.js';
import { logAction } from '../models/auditModel.js';
import { matchSpoolerDispatch, getDispatchForEvent, completeReceiptDispatch } from '../models/printDispatchModel.js';

const STATUS_FILTERS = ['unbilled', 'billed', 'spoiled', 'all'];


export const ingestPrintJob = asyncHandler(async (req, res) => {
  const {
    branchId,
    printerName,
    windowsJobId,
    documentName,
    clientPc,
    pageCount,
    printedAt,
  } = req.body;

  if (!printerName || !String(printerName).trim()) {
    throw new AppError('printerName is required', 400);
  }

  const branch = parseId(branchId, 'branchId');
  const jobNumber = parseId(windowsJobId, 'windowsJobId');
  const pages = parseId(pageCount, 'pageCount');

  const printedAtDate = new Date(printedAt);

  if (!printedAt || Number.isNaN(printedAtDate.getTime())) {
    throw new AppError('printedAt must be a valid date and time', 400);
  }

  const printer = await findPrinterByBranchAndName(branch, String(printerName).trim());

  if (!printer) {
    throw new AppError('Printer is not registered for this branch', 404);
  }

  if (!printer.is_active) {
    throw new AppError('Printer is switched off', 409);
  }

  const dispatchId = String(documentName || '').match(/^POSDISPATCH-(\d+)\.pdf$/i)?.[1] || null;
  const receiptDispatchId = String(documentName || '').match(/^POSRECEIPT-(\d+)\.pdf$/i)?.[1] || null;
  const dispatch = dispatchId ? await getDispatchForEvent(dispatchId) : receiptDispatchId ? await getDispatchForEvent(receiptDispatchId) : null;
  if (receiptDispatchId && dispatch?.dispatch_type === 'receipt') {
    const completed = await completeReceiptDispatch(receiptDispatchId, jobNumber, printer.printer_id);
    if (!completed) throw new AppError('Receipt print request is no longer active', 409);
    return res.json({ success: true, receiptPrinted: true });
  }
  const job = await insertPrintJob({
    printerId: printer.printer_id,
    windowsJobId: jobNumber,
    documentName: dispatch?.original_name || (documentName ? String(documentName).slice(0, 255) : null),
    clientPc: clientPc ? String(clientPc).slice(0, 100) : null,
    pageCount: pages,
    printedAt: printedAtDate.toISOString(),
    dispatchId,
  });

  
  if (dispatchId) {
    const matchedJob = job || await findPrintJobByDispatch(dispatchId);
    if (matchedJob) await matchSpoolerDispatch(dispatchId, matchedJob.job_id, jobNumber);
  }

  if (!job) {
    return res.json({ success: true, duplicate: true });
  }

  res.status(201).json({ success: true, duplicate: false, job });
});

export const listPrintJobs = asyncHandler(async (req, res) => {
  const status = req.query.status || 'unbilled';

  if (!STATUS_FILTERS.includes(status)) {
    throw new AppError('status must be unbilled, billed, spoiled or all', 400);
  }

  let branchId = null;

  if (req.user.role === 'attendant') {
    
    branchId = req.user.branchId;
  } else if (req.query.branchId) {
    branchId = parseId(req.query.branchId, 'branchId');
  }

  const jobs = await getPrintJobs({ branchId, status });

  res.json({ success: true, jobs });
});

export const spoilPrintJob = asyncHandler(async (req, res) => {
  const jobId = parseId(req.params.id, 'job id');
  const reason = req.body.reason ? String(req.body.reason).trim() : '';

  if (reason.length < 3) {
    throw new AppError('A reason of at least 3 characters is required', 400);
  }

  const job = await findPrintJobWithBranch(jobId);

  if (!job) {
    throw new AppError('Print job not found', 404);
  }

  if (req.user.role === 'attendant' && job.branch_id !== req.user.branchId) {
    throw new AppError('You are not allowed to change a job from another branch', 403);
  }

  if (job.status !== 'unbilled') {
    throw new AppError('Only unbilled jobs can be marked as spoiled', 409);
  }

  const spoiled = await markSpoiled(jobId);

  
  if (!spoiled) {
    throw new AppError('Only unbilled jobs can be marked as spoiled', 409);
  }

  await logAction({
    userId: req.user.id,
    actionType: 'SPOIL_PRINT_JOB',
    targetTable: 'print_jobs',
    targetId: jobId,
    details: `${job.document_name || 'Unnamed document'}: ${reason}`,
  });

  res.json({ success: true, job: spoiled });
});
