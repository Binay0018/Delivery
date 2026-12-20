export const ROLES = Object.freeze({
  CUSTOMER: 'customer',
  DRIVER: 'driver',
  ADMIN: 'admin',
});

export const ALL_ROLES = Object.freeze(Object.values(ROLES));

// Public registration can never create an admin.
// Admins are created by the seed script or promoted by an existing admin.
export const SELF_REGISTER_ROLES = Object.freeze([ROLES.CUSTOMER, ROLES.DRIVER]);
