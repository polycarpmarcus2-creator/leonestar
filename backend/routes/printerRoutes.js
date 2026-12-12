import express from 'express';
import {
  listPrinters,
  createPrinter,
  updatePrinter,
} from '../controllers/printerController.js';
import { authenticate } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/requireRole.js';

const router = express.Router();

router.use(authenticate);

router.get('/', listPrinters);
router.post('/', requireRole('admin'), createPrinter);
router.patch('/:id', requireRole('admin'), updatePrinter);

export default router;