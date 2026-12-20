import crypto from 'node:crypto';
import { IdempotencyKey } from '../models/idempotencyKey.model.js';
import { ApiError } from '../utils/ApiError.js';

function hashRequest(req) {
  const payload = JSON.stringify({ body: req.body ?? null, params: req.params ?? null, query: req.query ?? null });
  return crypto.createHash('sha256').update(payload).digest('hex');
}

export function idempotent(routeName) {
  return async function idempotencyMiddleware(req, res, next) {
    const key = req.header('Idempotency-Key');
    if (!key) return next();
    if (typeof key !== 'string' || key.length < 8 || key.length > 200) {
      return next(ApiError.badRequest('INVALID_IDEMPOTENCY_KEY', 'Idempotency-Key must be 8-200 characters'));
    }
    if (!req.user?._id) return next(ApiError.unauthorized('UNAUTHORIZED', 'Authentication required for idempotent requests'));

    const requestHash = hashRequest(req);
    const filter = { user: req.user._id, route: routeName, key };

    try {
      await IdempotencyKey.create({ ...filter, requestHash, state: 'in_progress' });
    } catch (err) {
      if (err?.code === 11000) {
        const existing = await IdempotencyKey.findOne(filter).lean();
        if (!existing) return next(ApiError.conflict('IDEMPOTENCY_IN_PROGRESS', 'Idempotent request is in progress'));
        if (existing.requestHash !== requestHash) {
          return next(new ApiError(422, 'IDEMPOTENCY_KEY_REUSED', 'Idempotency-Key was already used with a different payload'));
        }
        if (existing.state === 'completed' && existing.responseStatus != null) {
          res.set('Idempotency-Replayed', 'true');
          return res.status(existing.responseStatus).json(existing.responseBody);
        }
        return next(ApiError.conflict('IDEMPOTENCY_IN_PROGRESS', 'Idempotent request is in progress'));
      }
      return next(err);
    }

    const originalJson = res.json.bind(res);
<<<<<<< HEAD
    let persisted = false;
    res.json = async (body) => {
      res.locals._idempotencyBody = body;
      if (!persisted) {
        try {
          if (res.statusCode >= 500) {
            await IdempotencyKey.deleteOne(filter);
          } else {
            await IdempotencyKey.updateOne(filter, {
              $set: { state: 'completed', responseStatus: res.statusCode, responseBody: body ?? null },
            });
          }
          persisted = true;
        } catch (e) {
          console.error('[idempotency] failed to persist response', e);
        }
      }
=======
    res.json = (body) => {
      res.locals._idempotencyBody = body;
>>>>>>> 1bf60e8f963deb6dc21d818ab6c37f014c799147
      return originalJson(body);
    };

    res.on('finish', async () => {
<<<<<<< HEAD
      if (persisted) return;
=======
>>>>>>> 1bf60e8f963deb6dc21d818ab6c37f014c799147
      try {
        if (res.statusCode >= 500) {
          await IdempotencyKey.deleteOne(filter);
          return;
        }
        await IdempotencyKey.updateOne(filter, {
          $set: { state: 'completed', responseStatus: res.statusCode, responseBody: res.locals._idempotencyBody ?? null },
        });
      } catch (e) {
        console.error('[idempotency] failed to persist response', e);
      }
    });

    next();
  };
}
