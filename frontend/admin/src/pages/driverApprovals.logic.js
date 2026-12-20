export const REQUIRED_DOCS = ['driving_license', 'vehicle_rc', 'insurance'];

export function missingDriverDocs(driver) {
  const docs = driver?.documents || [];
  return REQUIRED_DOCS.filter((kind) => !docs.some((d) => d.kind === kind));
}

export function canApproveDriver(driver) {
  const missingDocs = missingDriverDocs(driver);
  const missingFields = driver?.missingFields || [];
  return missingDocs.length === 0 && missingFields.length === 0;
}

export function isRejectReasonValid(reason) {
  return String(reason || '').trim().length >= 5;
}

export function applyDriverUpdate(rows, updatedDriver) {
  const id = String(updatedDriver?.user?.id || updatedDriver?.user?._id || '');
  return rows.map((r) => (String(r.user?.id || r.user?._id) === id ? { ...r, ...updatedDriver } : r));
}