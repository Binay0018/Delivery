import {
  loginUser,
  logoutSession,
  refreshSession,
  registerUser,
} from '../services/auth.service.js';
import { ApiError } from '../utils/ApiError.js';
import { User } from '../models/user.model.js';
import { addressSchema } from '../validators/auth.validator.js';
import {
  REFRESH_COOKIE_NAME,
  clearRefreshCookie,
  setRefreshCookie,
} from '../utils/authCookies.js';

function sendAuthResponse(res, statusCode, result) {
  setRefreshCookie(res, result.refreshToken);

  return res.status(statusCode).json({
    success: true,
    data: {
      user: result.user,
      accessToken: result.accessToken,
    },
  });
}

export async function register(req, res) {
  const result = await registerUser(req.validated.body);
  return sendAuthResponse(res, 201, result);
}

export async function login(req, res) {
  const result = await loginUser(req.validated.body);
  return sendAuthResponse(res, 200, result);
}

export async function refresh(req, res) {
  try {
    const result = await refreshSession(req.cookies?.[REFRESH_COOKIE_NAME]);
    return sendAuthResponse(res, 200, result);
  } catch (error) {
    // Clear an invalid/stale cookie so the browser does not keep sending it.
    if (error instanceof ApiError) {
      clearRefreshCookie(res);
    }
    throw error;
  }
}

export async function logout(req, res) {
  await logoutSession(req.cookies?.[REFRESH_COOKIE_NAME]);
  clearRefreshCookie(res);
  return res.status(204).send();
}

export async function me(req, res) {
  return res.status(200).json({
    success: true,
    data: { user: req.user },
  });
}


export async function getSavedAddresses(req, res) {
  const user = await User.findById(req.user._id).select('savedAddresses');
  return res.status(200).json({ success: true, data: { addresses: user?.savedAddresses || [] } });
}

export async function saveAddress(req, res) {
  const result = addressSchema.safeParse(req.body);
  if (!result.success) {
    throw ApiError.badRequest(
      'VALIDATION_ERROR',
      result.error.issues.map((issue) => issue.message).join(', '),
    );
  }
  const { label, address, lat, lng } = result.data;
  const user = await User.findById(req.user._id).select('savedAddresses');
  if (!user) throw ApiError.notFound('USER_NOT_FOUND', 'User not found');
  const next = { label: label || '', address, lat, lng };
  const filtered = (user.savedAddresses || []).filter(
    (a) => a.address !== next.address || a.lat !== next.lat || a.lng !== next.lng,
  );
  user.savedAddresses = [next, ...filtered].slice(0, 10);
  await user.save();
  return res.status(200).json({ success: true, data: { addresses: user.savedAddresses } });
}
