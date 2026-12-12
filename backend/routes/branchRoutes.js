import express from 'express';
import {
  getBranches,
  createBranch,
  updateBranch,
} from '../controllers/branchController.js';
import { authenticate } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/requireRole.js';

const router = express.Router();

router.use(authenticate);

router.get('/', getBranches);
router.post('/', requireRole('admin'), createBranch);
router.patch('/:id', requireRole('admin'), updateBranch);

export default router;