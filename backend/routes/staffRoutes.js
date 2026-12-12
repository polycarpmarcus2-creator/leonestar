import express from 'express';
import {
  listStaff,
  updateStaff,
  resetStaffPassword,
} from '../controllers/staffController.js';
import { authenticate } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/requireRole.js';

const router = express.Router();

router.use(authenticate);
router.use(requireRole('admin'));

router.get('/', listStaff);
router.patch('/:id', updateStaff);
router.patch('/:id/password', resetStaffPassword);

export default router;