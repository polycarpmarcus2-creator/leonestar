import express from 'express';
import { getBranding, updateBranding } from '../controllers/brandingController.js';
import { authenticate } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/requireRole.js';
const router = express.Router();
router.get('/', getBranding);
router.put('/', authenticate, requireRole('admin'), updateBranding);
export default router;
