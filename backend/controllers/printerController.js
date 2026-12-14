import { asyncHandler } from '../utils/asyncHandler.js';
import { AppError } from '../utils/AppError.js';
import { parseId } from '../utils/validators.js';
import {
  getPrinters,
  findPrinterById,
  createPrinter as insertPrinter,
  updatePrinter as changePrinter,
  setDefaultReceiptPrinter,
} from '../models/printerModel.js';
import { logAction } from '../models/auditModel.js';

const PRINTER_TYPES = ['bw', 'color', 'receipt'];

export const listPrinters = asyncHandler(async (req, res) => {
  let branchId = null;

  if (req.user.role === 'attendant') {
    
    branchId = req.user.branchId;
  } else if (req.query.branchId) {
    branchId = parseId(req.query.branchId, 'branchId');
  }

  const includeInactive = req.user.role === 'admin' && req.query.all === 'true';

  const printers = await getPrinters({ branchId, includeInactive });

  res.json({ success: true, printers });
});

export const createPrinter = asyncHandler(async (req, res) => {
  const { branchId, name, windowsPrinterName, physicalDeviceKey, printerType, serviceId } = req.body;

  if (!name || !String(name).trim()) {
    throw new AppError('name is required', 400);
  }

  if (windowsPrinterName !== undefined && !String(windowsPrinterName).trim()) {
    throw new AppError('Windows printer name cannot be empty', 400);
  }
  if (physicalDeviceKey !== undefined && !String(physicalDeviceKey).trim()) {
    throw new AppError('Physical device group is required', 400);
  }

  if (!PRINTER_TYPES.includes(printerType)) {
    throw new AppError('printerType must be bw, color, or receipt', 400);
  }
  const parsedServiceId = printerType === 'receipt' ? null : parseId(serviceId, 'serviceId');

  const printer = await insertPrinter({
    branchId: parseId(branchId, 'branchId'),
    name: String(name).trim(),
    windowsPrinterName: windowsPrinterName ? String(windowsPrinterName).trim() : String(name).trim(),
    physicalDeviceKey: physicalDeviceKey ? String(physicalDeviceKey).trim() : (windowsPrinterName || name).trim(),
    printerType,
    serviceId: parsedServiceId,
  });

  await logAction({
    userId: req.user.id,
    actionType: 'CREATE_PRINTER',
    targetTable: 'printers',
    targetId: printer.printer_id,
    details: `${printer.name} (${printer.printer_type}) on branch ${printer.branch_id}`,
  });

  res.status(201).json({ success: true, printer });
});

export const updatePrinter = asyncHandler(async (req, res) => {
  const printerId = parseId(req.params.id, 'printer id');

  const existing = await findPrinterById(printerId);

  if (!existing) {
    throw new AppError('Printer not found', 404);
  }

  const { name, printerType, serviceId, isActive, physicalDeviceKey } = req.body;

  if (name !== undefined && !String(name).trim()) {
    throw new AppError('name cannot be empty', 400);
  }

  if (printerType !== undefined && !PRINTER_TYPES.includes(printerType)) {
    throw new AppError('printerType must be bw, color, or receipt', 400);
  }

  if (isActive !== undefined && typeof isActive !== 'boolean') {
    throw new AppError('isActive must be true or false', 400);
  }
  if (physicalDeviceKey !== undefined && !String(physicalDeviceKey).trim()) {
    throw new AppError('Physical device group cannot be empty', 400);
  }

  const updated = await changePrinter(printerId, {
    name: name !== undefined ? String(name).trim() : null,
    printerType: printerType !== undefined ? printerType : null,
    serviceId: printerType === 'receipt' ? null : serviceId !== undefined ? parseId(serviceId, 'serviceId') : null,
    isActive: isActive !== undefined ? isActive : null,
    physicalDeviceKey: physicalDeviceKey !== undefined ? String(physicalDeviceKey).trim() : null,
  });

  await logAction({
    userId: req.user.id,
    actionType: 'UPDATE_PRINTER',
    targetTable: 'printers',
    targetId: printerId,
    details: `Updated printer ${existing.name}`,
  });

  res.json({ success: true, printer: updated });
});

export const makeDefaultReceiptPrinter = asyncHandler(async (req, res) => {
  const printerId = parseId(req.params.id, 'printer id');
  const printer = await setDefaultReceiptPrinter(printerId);
  if (!printer) throw new AppError('Select an active receipt printer first', 400);
  await logAction({
    userId: req.user.id,
    actionType: 'SET_DEFAULT_RECEIPT_PRINTER',
    targetTable: 'printers',
    targetId: printerId,
    details: `${printer.name} is the automatic receipt printer for branch ${printer.branch_id}`,
  });
  res.json({ success: true, printer });
});
