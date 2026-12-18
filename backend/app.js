import express from 'express';
import cors from 'cors';
import authRoutes from './routes/authRoutes.js';
import staffRoutes from './routes/staffRoutes.js';
import branchRoutes from './routes/branchRoutes.js';
import serviceRoutes from './routes/serviceRoutes.js';
import printerRoutes from './routes/printerRoutes.js';
import printJobRoutes from './routes/printJobRoutes.js';
import saleRoutes from './routes/saleRoutes.js';
import auditRoutes from './routes/auditRoutes.js';
import reportRoutes from './routes/reportRoutes.js';
import brandingRoutes from './routes/brandingRoutes.js';
import deviceRoutes from './routes/deviceRoutes.js';
import assistantRoutes from './routes/assistantRoutes.js';
import shiftRoutes from './routes/shiftRoutes.js';
import { notFound, errorHandler } from './middleware/errorHandler.js';

const app = express();

app.use(cors());
app.use('/api/assistant', express.json({ limit: '12mb' }), assistantRoutes);
app.use(express.json({ limit: "1mb" }));
app.use('/api/shifts', shiftRoutes);

app.get('/api/health', (req, res) => {
  res.json({ success: true, message: 'API is running' });
});

app.use('/api/auth', authRoutes);
app.use('/api/staff', staffRoutes);
app.use('/api/branches', branchRoutes);
app.use('/api/services', serviceRoutes);
app.use('/api/printers', printerRoutes);
app.use('/api/print-jobs', printJobRoutes);
app.use('/api/sales', saleRoutes);
app.use('/api/audit-logs', auditRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/branding', brandingRoutes);
app.use('/api/devices', deviceRoutes);

app.use(notFound);
app.use(errorHandler);

export default app;
