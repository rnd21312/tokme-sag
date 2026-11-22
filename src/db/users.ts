import { eq } from 'drizzle-orm';
import { db } from './index.ts';
import { users } from './schema.ts';
import { bootstrapUserInitialData } from './seed.ts';

export async function getOrCreateUser(
  uid: string,
  email: string,
  displayName: string | null = null
) {
  try {
    const result = await db
      .insert(users)
      .values({
        uid,
        email,
        displayName,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          ...(displayName ? { displayName } : {}),
        },
      })
      .returning();

    const user = result[0];
    if (user && !user.bootstrapped) {
      await bootstrapUserInitialData(user.id);
      const updated = await db
        .select()
        .from(users)
        .where(eq(users.id, user.id));
      return updated[0] || user;
    }

    return user;
  } catch (error) {
    console.error('Database error in getOrCreateUser:', error);
    throw new Error('خطا در بازیابی یا ثبت اطلاعات کاربر.', { cause: error });
  }
}

export async function deleteUserAccount(userId: number) {
  try {
    await db.delete(users).where(eq(users.id, userId));
  } catch (error) {
    console.error('Database error in deleteUserAccount:', error);
    throw new Error('خطا در حذف حساب کاربری.', { cause: error });
  }
}
