import { eq, sql } from 'drizzle-orm';
import { db } from './index.ts';
import { userProfiles, users } from './schema.ts';

export async function getOrCreateUser(
  uid: string,
  email: string,
  displayName: string | null = null
) {
  try {
    return await db.transaction(async (tx) => {
      const [user] = await tx
        .insert(users)
        .values({ uid, email, displayName })
        .onConflictDoUpdate({
          target: users.uid,
          set: { email, ...(displayName ? { displayName } : {}) },
        })
        .returning();

      await tx
        .insert(userProfiles)
        .values({ userId: user.id })
        .onConflictDoNothing({ target: userProfiles.userId });

      return user;
    });
  } catch (error) {
    console.error('Database error in getOrCreateUser:', error);
    throw new Error('خطا در بازیابی یا ثبت اطلاعات کاربر.', { cause: error });
  }
}

export async function deleteUserAccount(userId: number, passwordUserId?: string) {
  try {
    await db.transaction(async (tx) => {
      if (passwordUserId) {
        await tx.execute(sql`delete from app_auth_user where id = ${passwordUserId}`);
      }
      await tx.delete(users).where(eq(users.id, userId));
    });
  } catch (error) {
    console.error('Database error in deleteUserAccount:', error);
    throw new Error('خطا در حذف حساب کاربری.', { cause: error });
  }
}
