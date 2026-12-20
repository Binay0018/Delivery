import { Router } from 'express';
import adminRoutes from './admin.routes.js';
import authRoutes from './auth.routes.js';
import catalogRoutes from './catalog.routes.js';
import driverRoutes from './driver.routes.js';
import geoRoutes from './geo.routes.js';
import healthRoutes from './health.routes.js';
import notificationRoutes from './notification.routes.js';
import orderRoutes from './order.routes.js';
import pricingRoutes from './pricing.routes.js';
import phase3Routes from './phase3.routes.js';

const router = Router();

router.use('/health', healthRoutes);
router.use('/auth', authRoutes);
router.use('/catalog', catalogRoutes);
router.use('/geo', geoRoutes);
router.use('/pricing', pricingRoutes);
router.use('/fares', pricingRoutes);
router.use('/admin', adminRoutes);
router.use('/drivers', driverRoutes);
router.use('/orders', orderRoutes);
router.use('/notifications', notificationRoutes);
router.use('/', phase3Routes);

export default router;
