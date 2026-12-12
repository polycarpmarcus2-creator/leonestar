import express from 'express';
import { getDevices, syncDevices } from '../controllers/deviceController.js';
import { authenticate } from '../middleware/authenticate.js';
import { authenticateWatcher } from '../middleware/authenticateWatcher.js';

const router = express.Router();
router.post('/sync', authenticateWatcher, syncDevices);
router.get('/', authenticate, getDevices);
export default router;
