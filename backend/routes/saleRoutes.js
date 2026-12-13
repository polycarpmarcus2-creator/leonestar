import express from 'express';
import {
  createSale,
  listSales,
  getSale,
  voidSale,
} from '../controllers/saleController.js';
import { getReceipt, markReceiptPrinted, queueReceiptPrint } from '../controllers/receiptController.js';
import { authenticate } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/requireRole.js';

const router = express.Router();

router.use(authenticate);

router.post('/', createSale);
router.get('/', listSales);
router.get('/:id', getSale);
router.get('/:id/receipt', getReceipt);
router.post('/:id/receipt/print', queueReceiptPrint);
router.post('/:id/receipt/printed', markReceiptPrinted);
router.patch('/:id/void', requireRole('admin'), voidSale);

export default router;
