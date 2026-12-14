import express from 'express';
import {
  ingestPrintJob,
  listPrintJobs,
  spoilPrintJob,
} from '../controllers/printJobController.js';
import { authenticate } from '../middleware/authenticate.js';
import { authenticateWatcher } from '../middleware/authenticateWatcher.js';
import { queuePrint, nextPrintDispatch, reportPrintDispatch, enqueuePrintDispatch, payAndQueuePrintDispatch, getPrintDispatchStatus } from '../controllers/printDispatchController.js';

const router = express.Router();


router.post('/ingest', authenticateWatcher, ingestPrintJob);
router.post('/dispatch/next', authenticateWatcher, nextPrintDispatch);
router.post('/dispatch/:id/result', authenticateWatcher, reportPrintDispatch);

router.post('/dispatch/:id/pay-and-queue', authenticate, payAndQueuePrintDispatch);
router.get('/dispatch/:id/status', authenticate, getPrintDispatchStatus);
router.post('/dispatch/:id/queue', authenticate, enqueuePrintDispatch);
router.post('/dispatch', authenticate, express.raw({
  type: ['application/pdf', 'image/jpeg', 'image/png'],
  limit: '12mb',
}), queuePrint);


router.use(authenticate);

router.get('/', listPrintJobs);
router.patch('/:id/spoil', spoilPrintJob);

export default router;
