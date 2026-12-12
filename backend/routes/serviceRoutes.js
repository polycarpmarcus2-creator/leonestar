import express from 'express';
import {
  listServices,
  createService,
  updateService,
} from '../controllers/serviceController.js';
import { authenticate } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/requireRole.js';

const router = express.Router();

router.use(authenticate);

router.get('/', listServices);
router.post('/', requireRole('admin'), createService);
router.patch('/:id', requireRole('admin'), updateService);

export default router;