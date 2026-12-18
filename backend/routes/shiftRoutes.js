import express from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { currentShift, openShift, getShift, finishShift } from '../controllers/shiftController.js';

const router = express.Router();
router.use(authenticate);
router.get('/current', currentShift);
router.post('/', openShift);
router.get('/:id', getShift);
router.post('/:id/close', finishShift);

export default router;
