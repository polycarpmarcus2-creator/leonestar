import { asyncHandler } from '../utils/asyncHandler.js';
import { AppError } from '../utils/AppError.js';
import { parseId } from '../utils/validators.js';
import { toCents, toMoney } from '../utils/money.js';
import { withTransaction } from '../utils/transaction.js';
import {
  getServicesByIds,
  getPrintersByIds,
  lockPrintJobs,
  insertSale,
  insertSaleItem,
  insertPayment,
  markJobsBilled,
  getSales,
  getSaleDetails,
  markSaleVoided,
  releasePrintJobs,
} from '../models/saleModel.js';
import { logAction } from '../models/auditModel.js';
import { findOpenShift } from '../models/shiftModel.js';

const MAX_ITEMS = 50;
const MAX_JOBS = 100;
const MAX_PAYMENTS = 5;
const MAX_QUANTITY = 1000;
const PAYMENT_METHODS = ['cash', 'mpesa'];
const MPESA_CODE_FORMAT = /^[A-Z0-9]{10}$/;
const DATE_FORMAT = /^\d{4}-\d{2}-\d{2}$/;

function resolveBranchId(req) {
  if (req.user.role === 'attendant') {
    if (!req.user.branchId) {
      throw new AppError('Your account has no branch', 403);
    }
    return req.user.branchId;
  }

  return parseId(req.body.branchId, 'branchId');
}

function readItems(value) {
  const list = value === undefined ? [] : value;

  if (!Array.isArray(list)) {
    throw new AppError('items must be a list', 400);
  }

  if (list.length > MAX_ITEMS) {
    throw new AppError(`A sale can have at most ${MAX_ITEMS} service lines`, 400);
  }

  return list.map((item) => {
    if (!item || typeof item !== 'object') {
      throw new AppError('Each item needs a serviceId and quantity', 400);
    }

    const quantity = parseId(item.quantity, 'quantity');

    if (quantity > MAX_QUANTITY) {
      throw new AppError(`quantity cannot be more than ${MAX_QUANTITY}`, 400);
    }

    const hasPrinter = item.printerId !== undefined && item.printerId !== null;

    return {
      serviceId: parseId(item.serviceId, 'serviceId'),
      printerId: hasPrinter ? parseId(item.printerId, 'printerId') : null,
      quantity,
    };
  });
}

function readJobIds(value) {
  const list = value === undefined ? [] : value;

  if (!Array.isArray(list)) {
    throw new AppError('printJobIds must be a list', 400);
  }

  if (list.length > MAX_JOBS) {
    throw new AppError(`A sale can have at most ${MAX_JOBS} print jobs`, 400);
  }

  const ids = list.map((id) => parseId(id, 'print job id'));

  if (new Set(ids).size !== ids.length) {
    throw new AppError('The same print job was added twice', 400);
  }

  return ids;
}

function readPayments(value) {
  if (!Array.isArray(value) || value.length === 0) {
    throw new AppError('At least one payment is required', 400);
  }

  if (value.length > MAX_PAYMENTS) {
    throw new AppError(`A sale can have at most ${MAX_PAYMENTS} payments`, 400);
  }

  const seenCodes = new Set();

  return value.map((payment) => {
    if (!payment || typeof payment !== 'object') {
      throw new AppError('Each payment needs a method and amount', 400);
    }

    if (!PAYMENT_METHODS.includes(payment.method)) {
      throw new AppError('Payment method must be cash or mpesa', 400);
    }

    const amountCents = toCents(payment.amount, 'payment amount');

    if (amountCents <= 0) {
      throw new AppError('Each payment amount must be above zero', 400);
    }

    let mpesaCode = null;

    if (payment.method === 'mpesa') {
      mpesaCode = String(payment.mpesaCode || '').trim().toUpperCase();

      if (!MPESA_CODE_FORMAT.test(mpesaCode)) {
        throw new AppError('A valid 10-character M-Pesa code is required', 400);
      }

      if (seenCodes.has(mpesaCode)) {
        throw new AppError('The same M-Pesa code was used twice', 400);
      }

      seenCodes.add(mpesaCode);
    }

    return { method: payment.method, amountCents, mpesaCode };
  });
}

export const createSale = asyncHandler(async (req, res) => {
  const branchId = resolveBranchId(req);
  const items = readItems(req.body.items);
  const jobIds = readJobIds(req.body.printJobIds);
  const payments = readPayments(req.body.payments);

  if (items.length === 0 && jobIds.length === 0) {
    throw new AppError('Add at least one service or print job', 400);
  }

  const saleId = await withTransaction(async (client) => {
    const shift = await findOpenShift(client, req.user.id, branchId, { lock: true });
    if (!shift) throw new AppError('Open a shift for this branch before recording a sale', 409);

    const lines = [];

    const serviceIds = [...new Set(items.map((item) => item.serviceId))];

    if (serviceIds.length > 0) {
      const services = await getServicesByIds(client, serviceIds);
      const serviceById = new Map(services.map((service) => [service.service_id, service]));

      // Load every printer that was picked, once
      const printerIds = [
        ...new Set(items.filter((item) => item.printerId).map((item) => item.printerId)),
      ];

      const printers = printerIds.length > 0 ? await getPrintersByIds(client, printerIds) : [];
      const printerById = new Map(printers.map((printer) => [printer.printer_id, printer]));

      for (const item of items) {
        const service = serviceById.get(item.serviceId);

        if (!service) {
          throw new AppError(`Service ${item.serviceId} does not exist`, 400);
        }

        if (!service.is_active) {
          throw new AppError(`${service.name} is switched off`, 400);
        }

        let unitCents;
        let printerId = null;

        if (service.price_by_printer) {
          // The price per page comes from the chosen printer
          if (!item.printerId) {
            throw new AppError(`${service.name} needs a printer`, 400);
          }

          const printer = printerById.get(item.printerId);

          if (!printer) {
            throw new AppError(`Printer ${item.printerId} does not exist`, 400);
          }

          if (!printer.is_active) {
            throw new AppError(`${printer.name} is switched off`, 400);
          }

          if (printer.branch_id !== branchId) {
            throw new AppError(`${printer.name} belongs to another branch`, 400);
          }

          unitCents = toCents(printer.unit_price);
          printerId = printer.printer_id;
        } else {
          if (item.printerId) {
            throw new AppError(`${service.name} does not use a printer`, 400);
          }

          unitCents = toCents(service.unit_price);
        }

        lines.push({
          serviceId: service.service_id,
          printJobId: null,
          printerId,
          quantity: item.quantity,
          unitCents,
          subtotalCents: unitCents * item.quantity,
        });
      }
    }

    // Print job lines: pages times the page price of that printer
    if (jobIds.length > 0) {
      const jobs = await lockPrintJobs(client, jobIds);

      if (jobs.length !== jobIds.length) {
        throw new AppError('One or more print jobs do not exist', 400);
      }

      for (const job of jobs) {
        if (job.branch_id !== branchId) {
          throw new AppError(`Print job ${job.job_id} belongs to another branch`, 400);
        }

        if (job.status !== 'unbilled') {
          throw new AppError(`Print job ${job.job_id} is already ${job.status}`, 409);
        }

        const unitCents = toCents(job.unit_price);
        const quantity = Number(job.billable_pages) || job.page_count;
        const subtotalCents = toCents(job.total_amount);

        lines.push({
          serviceId: job.service_id,
          printJobId: job.job_id,
          printerId: job.printer_id,
          quantity,
          unitCents,
          subtotalCents,
        });
      }
    }

    const totalCents = lines.reduce((sum, line) => sum + line.subtotalCents, 0);

    if (totalCents <= 0) {
      throw new AppError('The sale total must be above zero', 400);
    }

    const paidCents = payments.reduce((sum, payment) => sum + payment.amountCents, 0);

    if (paidCents !== totalCents) {
      throw new AppError(
        `Payments add up to ${toMoney(paidCents)} but the total is ${toMoney(totalCents)}`,
        400
      );
    }

    const sale = await insertSale(client, {
      branchId,
      userId: req.user.id,
      shiftId: shift.shift_id,
      totalAmount: toMoney(totalCents),
    });

    for (const line of lines) {
      await insertSaleItem(client, {
        saleId: sale.sale_id,
        serviceId: line.serviceId,
        printJobId: line.printJobId,
        printerId: line.printerId,
        quantity: line.quantity,
        unitPrice: toMoney(line.unitCents),
        subtotal: toMoney(line.subtotalCents),
      });
    }

    for (const payment of payments) {
      await insertPayment(client, {
        saleId: sale.sale_id,
        method: payment.method,
        amount: toMoney(payment.amountCents),
        mpesaCode: payment.mpesaCode,
      });
    }

    if (jobIds.length > 0) {
      const billedCount = await markJobsBilled(client, jobIds);

      if (billedCount !== jobIds.length) {
        throw new AppError('A print job was changed by someone else, try again', 409);
      }
    }

    const methods = [...new Set(payments.map((payment) => payment.method))].join(', ');

    await logAction(
      {
        userId: req.user.id,
        actionType: 'CREATE_SALE',
        targetTable: 'sales',
        targetId: sale.sale_id,
        details: `Total ${toMoney(totalCents)} paid by ${methods}`,
      },
      client
    );

    return sale.sale_id;
  });

  const details = await getSaleDetails(saleId);

  res.status(201).json({ success: true, ...details });
});

export const listSales = asyncHandler(async (req, res) => {
  let branchId = null;
  let userId = null;

  if (req.user.role === 'attendant') {
    branchId = req.user.branchId;
    userId = req.user.id;
  } else if (req.query.branchId) {
    branchId = parseId(req.query.branchId, 'branchId');
  }

  let date = null;

  if (req.query.date) {
    if (!DATE_FORMAT.test(req.query.date) || Number.isNaN(Date.parse(req.query.date))) {
      throw new AppError('date must look like 2026-12-12', 400);
    }
    date = req.query.date;
  }

  const sales = await getSales({ branchId, date, userId });

  res.json({ success: true, sales });
});

export const getSale = asyncHandler(async (req, res) => {
  const saleId = parseId(req.params.id, 'sale id');

  const details = await getSaleDetails(saleId);

  if (!details) {
    throw new AppError('Sale not found', 404);
  }

  if (req.user.role === 'attendant' && details.sale.branch_id !== req.user.branchId) {
    throw new AppError('You are not allowed to see a sale from another branch', 403);
  }
  if (req.user.role === 'attendant' && Number(details.sale.user_id) !== Number(req.user.id)) {
    throw new AppError('You can only view your own sales', 403);
  }

  res.json({ success: true, ...details });
});

export const voidSale = asyncHandler(async (req, res) => {
  const saleId = parseId(req.params.id, 'sale id');
  const reason = req.body.reason ? String(req.body.reason).trim() : '';

  if (reason.length < 3) {
    throw new AppError('A reason of at least 3 characters is required', 400);
  }

  await withTransaction(async (client) => {
    const voided = await markSaleVoided(client, saleId);

    if (!voided) {
      throw new AppError('Sale not found or already voided', 409);
    }

    const releasedJobs = await releasePrintJobs(client, saleId);

    const jobsNote = releasedJobs.length > 0
      ? `; print jobs released: ${releasedJobs.join(', ')}`
      : '';

    await logAction(
      {
        userId: req.user.id,
        actionType: 'VOID_SALE',
        targetTable: 'sales',
        targetId: saleId,
        details: `Total ${voided.total_amount} voided: ${reason}${jobsNote}`,
      },
      client
    );
  });

  const details = await getSaleDetails(saleId);

  res.json({ success: true, ...details });
});
