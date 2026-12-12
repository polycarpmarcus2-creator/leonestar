import express from 'express';
import { listAuditLogs } from '../controllers/auditController.js';
import { authenticate } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/requireRole.js';

const router = express.Router();

router.use(authenticate);
router.use(requireRole('admin'));

router.get('/', listAuditLogs);

export default router;