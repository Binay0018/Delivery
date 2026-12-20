import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { branding } from '../src/config/branding.js';
import { connectDb, disconnectDb } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { ROLES } from '../src/constants/roles.js';
import { User } from '../src/models/user.model.js';
import { registerSchema } from '../src/validators/auth.validator.js';

async function seedAdmin() {
  // Reuse the registration rules for name, email, and password.
  const parsed = registerSchema.safeParse({
    name: env.ADMIN_NAME?.trim() || branding.adminDefaultName,
    email: env.ADMIN_EMAIL,
    password: env.ADMIN_PASSWORD,
    role: ROLES.CUSTOMER,
  });

  if (!parsed.success) {
    throw new Error(
      `ADMIN_NAME / ADMIN_EMAIL / ADMIN_PASSWORD are missing or invalid:\n${z.prettifyError(parsed.error)}`,
    );
  }

  const { name, email, password } = parsed.data;

  await connectDb(env.MONGO_URI);

  try {
    const existing = await User.findOne({ email });

    if (existing) {
      if (existing.role !== ROLES.ADMIN) {
        await User.updateOne({ _id: existing._id }, { $set: { role: ROLES.ADMIN } });
        console.log(`[seed] Promoted existing user ${email} to admin (password unchanged).`);
      } else {
        console.log(`[seed] Admin ${email} already exists. Nothing to do.`);
      }
      return;
    }

    const passwordHash = await bcrypt.hash(password, env.BCRYPT_ROUNDS);
    await User.create({ name, email, passwordHash, role: ROLES.ADMIN });
    console.log(`[seed] Admin created: ${email}`);
  } finally {
    await disconnectDb();
  }
}

seedAdmin().catch((error) => {
  console.error(`[seed] Failed: ${error.message}`);
  process.exitCode = 1;
});
