import Redis from 'ioredis'

// Create a robust Redis client that fails safely if no URL is provided (for local dev)
const REDIS_URL = process.env.REDIS_URL

export const redis = REDIS_URL 
  ? new Redis(REDIS_URL, { maxRetriesPerRequest: 1, retryStrategy: () => null }) 
  : null

/**
 * Helper to GET data from Redis, or fetch from DB and SET if missing.
 */
export async function getOrSetCache<T>(
  key: string,
  fetchFn: () => Promise<T>,
  ttlSeconds: number = 3600 // 1 hour default TTL
): Promise<T> {
  if (!redis) return fetchFn() // Safe fallback if Redis is down/missing

  try {
    const cached = await redis.get(key)
    if (cached) {
      return JSON.parse(cached) as T
    }
    
    // Not in cache, fetch from DB
    const freshData = await fetchFn()
    if (freshData) {
      // Background async set, don't block request
      redis.set(key, JSON.stringify(freshData), 'EX', ttlSeconds).catch(console.error)
    }
    return freshData
  } catch (error) {
    console.error('Redis Error:', error)
    return fetchFn()
  }
}

/**
 * Helper to aggressively invalidate a specific cache key.
 * This is "Tareeqa A" (Event-Trigger Invalidation).
 */
export async function invalidateCache(key: string): Promise<void> {
  if (!redis) return
  
  try {
    await redis.del(key)
  } catch (error) {
    console.error('Redis Invalidation Error:', error)
  }
}
