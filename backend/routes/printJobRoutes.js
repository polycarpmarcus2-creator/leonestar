import express from 'express';
import {
  ingestPrintJob,
  listPrintJobs,
  spoilPrintJob,
} from '../controllers/printJobController.js';
import { authenticate } from '../middleware/authenticate.js';
import { authenticateWatcher } from '../middleware/authenticateWatcher.js';

const router = express.Router();


router.post('/ingest', authenticateWatcher, ingestPrintJob);


router.use(authenticate);

router.get('/', listPrintJobs);
router.patch('/:id/spoil', spoilPrintJob);

export default router;