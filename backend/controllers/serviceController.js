import { asyncHandler } from '../utils/asyncHandler.js';
import { AppError } from '../utils/AppError.js';
import { parseId, parsePrice } from '../utils/validators.js';
import {
  getServices,
  findServiceById,
  createService as insertService,
  updateService as changeService,
  deleteService as removeService,
} from '../models/serviceModel.js';
import { logAction } from '../models/auditModel.js';

export const listServices = asyncHandler(async (req, res) => {
  const includeInactive = req.user.role === 'admin' && req.query.all === 'true';

  const services = await getServices(includeInactive);

  res.json({ success: true, services });
});

export const createService = asyncHandler(async (req, res) => {
  const { name, category, unitPrice, priceByPrinter } = req.body;

  if (!name || !String(name).trim() || !category || !String(category).trim()) {
    throw new AppError('name and category are required', 400);
  }

  if (priceByPrinter !== undefined && typeof priceByPrinter !== 'boolean') {
    throw new AppError('priceByPrinter must be true or false', 400);
  }

  const byPrinter = priceByPrinter === true;

  // A service priced by printer does not need a price of its own
  const price = byPrinter && (unitPrice === undefined || unitPrice === '')
    ? 0
    : parsePrice(unitPrice);

  const service = await insertService({
    name: String(name).trim(),
    category: String(category).trim().toLowerCase(),
    unitPrice: price,
    priceByPrinter: byPrinter,
  });

  await logAction({
    userId: req.user.id,
    actionType: 'CREATE_SERVICE',
    targetTable: 'services',
    targetId: service.service_id,
    details: byPrinter
      ? `${service.name}, priced by printer`
      : `${service.name} at ${service.unit_price}`,
  });

  res.status(201).json({ success: true, service });
});

export const updateService = asyncHandler(async (req, res) => {
  const serviceId = parseId(req.params.id, 'service id');

  const existing = await findServiceById(serviceId);

  if (!existing) {
    throw new AppError('Service not found', 404);
  }

  const { name, category, unitPrice, isActive, priceByPrinter } = req.body;

  if (name !== undefined && !String(name).trim()) {
    throw new AppError('name cannot be empty', 400);
  }

  if (category !== undefined && !String(category).trim()) {
    throw new AppError('category cannot be empty', 400);
  }

  if (isActive !== undefined && typeof isActive !== 'boolean') {
    throw new AppError('isActive must be true or false', 400);
  }

  if (priceByPrinter !== undefined && typeof priceByPrinter !== 'boolean') {
    throw new AppError('priceByPrinter must be true or false', 400);
  }

  const price = unitPrice !== undefined ? parsePrice(unitPrice) : null;

  const updated = await changeService(serviceId, {
    name: name !== undefined ? String(name).trim() : null,
    category: category !== undefined ? String(category).trim().toLowerCase() : null,
    unitPrice: price,
    isActive: isActive !== undefined ? isActive : null,
    priceByPrinter: priceByPrinter !== undefined ? priceByPrinter : null,
  });

  if (price !== null && Number(existing.unit_price) !== price) {
    await logAction({
      userId: req.user.id,
      actionType: 'UPDATE_PRICE',
      targetTable: 'services',
      targetId: serviceId,
      details: `${existing.name}: ${existing.unit_price} to ${price}`,
    });
  }

  if (priceByPrinter !== undefined && priceByPrinter !== existing.price_by_printer) {
    await logAction({
      userId: req.user.id,
      actionType: 'UPDATE_SERVICE',
      targetTable: 'services',
      targetId: serviceId,
      details: `${existing.name}: priced by printer ${priceByPrinter ? 'on' : 'off'}`,
    });
  }

  res.json({ success: true, service: updated });
});

export const deleteService = asyncHandler(async (req, res) => {
  const serviceId = parseId(req.params.id, 'service id');
  const existing = await findServiceById(serviceId);
  if (!existing) throw new AppError('Service not found', 404);

  const removed = await removeService(serviceId);
  if (!removed) {
    throw new AppError('This service is used by a printer, sale, or print request. Pause it to remove it from checkout while keeping its history.', 409);
  }

  await logAction({
    userId: req.user.id,
    actionType: 'DELETE_SERVICE',
    targetTable: 'services',
    targetId: serviceId,
    details: `Removed ${existing.name}`,
  });
  res.json({ success: true, serviceId });
});
