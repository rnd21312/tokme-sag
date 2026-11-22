import { and, desc, eq } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { db } from '../db/index.ts';
import { assistantMemories } from '../db/schema.ts';
import type * as schema from '../db/schema.ts';

type MemoryDatabase = Pick<PgDatabase<PgQueryResultHKT, typeof schema>, 'select' | 'update' | 'delete'>;
const ignoredWords = new Set(['برای', 'میخوام', 'میخواهم', 'باشه', 'هستم', 'درباره', 'میشه', 'بگو', 'برام', 'کنم', 'من', 'یاد']);

function terms(text: string) {
  const normalized = text.normalize('NFKC').replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/\u200c/g, '');
  return new Set((normalized.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])
    .filter((term) => !ignoredWords.has(term)));
}

export function relevantMemories<T extends { topic: string; content: string }>(message: string, memories: T[]) {
  const query = terms(message);
  return memories.map((memory) => {
    const topic = terms(memory.topic);
    const content = terms(memory.content);
    let score = 0;
    for (const term of query) {
      if (topic.has(term)) score += 2;
      else if (content.has(term)) score++;
    }
    return { memory, score };
  }).filter(({ score }) => score > 0).sort((a, b) => b.score - a.score).slice(0, 3)
    .map(({ memory }) => ({ topic: memory.topic, content: memory.content }));
}

export async function listMemories(userId: number, database: MemoryDatabase = db) {
  return database.select().from(assistantMemories).where(eq(assistantMemories.userId, userId))
    .orderBy(desc(assistantMemories.updatedAt), desc(assistantMemories.id));
}

export async function readRelevantMemories(userId: number, message: string) {
  const recent = await db.select({ topic: assistantMemories.topic, content: assistantMemories.content })
    .from(assistantMemories).where(eq(assistantMemories.userId, userId))
    .orderBy(desc(assistantMemories.updatedAt), desc(assistantMemories.id)).limit(100);
  return relevantMemories(message, recent);
}

export function memoryInput(topic: unknown, content: unknown) {
  if (typeof topic !== 'string' || typeof content !== 'string') return null;
  const cleaned = { topic: topic.trim(), content: content.trim() };
  return cleaned.topic && cleaned.topic.length <= 80 && cleaned.content && cleaned.content.length <= 500
    ? cleaned : null;
}

export async function editMemory(
  userId: number, id: number, value: NonNullable<ReturnType<typeof memoryInput>>, database: MemoryDatabase = db,
) {
  const [row] = await database.update(assistantMemories).set({ ...value, updatedAt: new Date() })
    .where(and(eq(assistantMemories.id, id), eq(assistantMemories.userId, userId))).returning();
  return row;
}

export async function deleteMemory(userId: number, id: number, database: MemoryDatabase = db) {
  const [row] = await database.delete(assistantMemories)
    .where(and(eq(assistantMemories.id, id), eq(assistantMemories.userId, userId)))
    .returning({ id: assistantMemories.id });
  return Boolean(row);
}
