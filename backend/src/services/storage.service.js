import { createLocalStorageProvider } from '../providers/adapters/storage.providers.js';
import { getProvider } from '../providers/index.js';

const localFallback = createLocalStorageProvider();

function shouldFallbackToLocal(provider) {
  return provider.selected !== 'local';
}

/**
 * Stores an object through the configured storage provider. When a live
 * provider (S3) is selected but temporarily unavailable, the object is kept on
 * local disk so driver onboarding still completes; callers record the fallback
 * flag in document metadata and reads retry the live provider before local.
 */
export async function storeObject({ key, body, contentType }) {
  const provider = getProvider('storage');

  try {
    const result = await provider.adapter.putObject({ key, body, contentType });
    return {
      ...result,
      provider: result.provider || provider.name,
      fallbackUsed: false,
    };
  } catch (error) {
    if (!shouldFallbackToLocal(provider)) throw error;

    console.warn(
      `[storage] ${provider.name} put failed, using local fallback: ${error?.message || error}`,
    );
    const result = await localFallback.putObject({ key, body, contentType });
    return {
      ...result,
      provider: 'local',
      fallbackUsed: true,
    };
  }
}

export async function readObject({ key }) {
  const provider = getProvider('storage');

  try {
    const result = await provider.adapter.getObject({ key });
    return { ...result, provider: provider.name, fallbackUsed: false };
  } catch (error) {
    if (!shouldFallbackToLocal(provider)) throw error;

    try {
      const result = await localFallback.getObject({ key });
      return { ...result, provider: 'local', fallbackUsed: true };
    } catch {
      throw error;
    }
  }
}

export async function deleteObject({ key }) {
  const provider = getProvider('storage');
  let primaryDeleted = false;

  try {
    await provider.adapter.deleteObject({ key });
    primaryDeleted = true;
  } catch (error) {
    if (!shouldFallbackToLocal(provider)) {
      console.warn(`[storage] delete failed for ${key}: ${error?.message || error}`);
    }
  }

  if (shouldFallbackToLocal(provider)) {
    try {
      await localFallback.deleteObject({ key });
    } catch (error) {
      console.warn(`[storage] local fallback delete failed for ${key}: ${error?.message || error}`);
    }
  }

  return { deleted: primaryDeleted };
}
