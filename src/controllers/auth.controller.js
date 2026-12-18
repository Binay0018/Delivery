import {
  loginUser,
  logoutSession,
  refreshSession,
  registerUser,
} from '../services/auth.service.js';
import { ApiError } from '../utils/ApiError.js';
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
