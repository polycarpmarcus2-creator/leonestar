import express from 'express';
import { summary, myDay } from '../controllers/reportController.js';
import { authenticate } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/requireRole.js';

const router = express.Router();

router.use(authenticate);

router.get('/my-day', myDay);
router.get('/summary', requireRole('admin'), summary);

export default router;