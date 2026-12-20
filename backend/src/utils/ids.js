/**
 * Extracts a comparable string id from any of:
 * - a string id
 * - a BSON/Mongoose ObjectId
 * - a populated Mongoose document (has _id)
 * - a serialized API object (has id, because toJSON maps _id -> id)
 */
export function idOf(value) {
  if (!value) return null;
  if (typeof value === 'string') return value;

  if (typeof value === 'object') {
    if (value._id) return value._id.toString();
    // ObjectId instances have toHexString; check before any generic `id` field
    // because newer BSON versions expose `id` as a Buffer.
    if (typeof value.toHexString === 'function') return value.toString();
    if (typeof value.id === 'string') return value.id;
  }

  return value.toString();
}

export function sameId(a, b) {
  const left = idOf(a);
  const right = idOf(b);
  return left !== null && right !== null && left.toLowerCase() === right.toLowerCase();
}
