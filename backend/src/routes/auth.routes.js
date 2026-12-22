import { Router } from 'express';
import {
  login,
  logout,
  me,
  refresh,
  register,
  getSavedAddresses,
  saveAddress,
} from '../controllers/auth.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { authRateLimiter, refreshRateLimiter } from '../middleware/rateLimit.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { loginSchema, registerSchema } from '../validators/auth.validator.js';

const router = Router();

router.post('/register', authRateLimiter, validate({ body: registerSchema }), register);
router.post('/login', authRateLimiter, validate({ body: loginSchema }), login);
router.post('/refresh', refreshRateLimiter, refresh);
router.post('/logout', logout);
router.get('/me', authenticate, me);
router.get('/addresses', authenticate, getSavedAddresses);
router.post('/addresses', authenticate, saveAddress);

export default router;
