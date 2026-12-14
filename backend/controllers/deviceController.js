import { asyncHandler } from '../utils/asyncHandler.js';
import { AppError } from '../utils/AppError.js';
import { parseId } from '../utils/validators.js';
import { listDiscoveredDevices, syncDiscoveredDevices } from '../models/deviceModel.js';

const MAX_DEVICES = 100;

export const syncDevices = asyncHandler(async (req, res) => {
  const branchId = parseId(req.body.branchId, 'branchId');
  const devices = req.body.devices;
  if (!Array.isArray(devices) || devices.length > MAX_DEVICES) {
    throw new AppError(`devices must be an array with at most ${MAX_DEVICES} entries`, 400);
  }
  const clean = devices.map((device) => {
    const kind = String(device?.kind || '');
    const name = String(device?.name || '').trim().slice(0, 255);
    const key = String(device?.key || name).trim().slice(0, 255);
    if (!name || !key || !['printer', 'scanner'].includes(kind)) {
      throw new AppError('Each device needs a name, key, and printer/scanner kind', 400);
    }
    return {
      kind, name, key,
      driverName: String(device.driverName || '').trim().slice(0, 255),
      connectionType: ['network', 'local'].includes(device.connectionType) ? device.connectionType : null,
      networkAddress: String(device.networkAddress || '').trim().slice(0, 255),
      portName: String(device.portName || '').trim().slice(0, 255),
      isDefault: Boolean(device.isDefault),
      printerStatus: kind === 'printer' && Number.isInteger(device.printerStatus)
        ? Math.max(0, Math.min(7, device.printerStatus))
        : null,
      workOffline: kind === 'printer' && typeof device.workOffline === 'boolean' ? device.workOffline : null,
      detectedErrorState: kind === 'printer' && Number.isInteger(device.detectedErrorState)
        ? Math.max(0, Math.min(20, device.detectedErrorState))
        : null,
      queuedJobCount: kind === 'printer' && Number.isInteger(device.queuedJobCount)
        ? Math.max(0, Math.min(10000, device.queuedJobCount))
        : 0,
      queuedPageCount: kind === 'printer' && Number.isInteger(device.queuedPageCount)
        ? Math.max(0, Math.min(1000000, device.queuedPageCount))
        : 0,
    };
  });
  await syncDiscoveredDevices({ branchId, computerName: String(req.body.computerName || '').slice(0, 255), devices: clean });
  res.json({ success: true, discovered: clean.length, devices: clean });
});

export const getDevices = asyncHandler(async (req, res) => {
  const branchId = req.user.role === 'admin'
    ? (req.query.branchId ? parseId(req.query.branchId, 'branchId') : null)
    : req.user.branchId;
  const devices = await listDiscoveredDevices({ branchId });
  res.json({ success: true, devices });
});
