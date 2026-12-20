import { Router } from 'express';
import { getServices } from '../controllers/catalog.controller.js';

const router = Router();

// Service catalog is public read-only pricing information; quotes and orders
// still require authentication.
router.get('/services', getServices);

export default router;
