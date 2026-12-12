import express from 'express';
import {
  login,
  me,
  createStaff,
  changePassword,
} from '../controllers/authController.js';
import { authenticate } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/requireRole.js';

const router = express.Router();

router.post('/login', login);
router.get('/me', authenticate, me);
router.post('/change-password', authenticate, changePassword);
router.post('/staff', authenticate, requireRole('admin'), createStaff);

export default router;