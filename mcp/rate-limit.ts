export interface RateLimitResult {
	allowed: boolean;
	remaining: number;
	retryAfterSeconds: number;
}

interface TokenBucket {
	tokens: number;
	lastRefillMs: number;
}

/**
 * Lightweight in-memory token-bucket rate limiter keyed by tokenId / client identity.
 * Setting `requestsPerMinute <= 0` disables rate limiting cleanly (e.g. for local eval harness).
 */
export class TokenBucketRateLimiter {
	private readonly buckets = new Map<string, TokenBucket>();
	private readonly capacity: number;
	private readonly refillPerMs: number;
	private readonly maxBuckets: number;

	constructor(requestsPerMinute: number, maxBuckets = 2000) {
		this.capacity = Math.max(0, requestsPerMinute);
		this.refillPerMs = this.capacity / 60_000;
		this.maxBuckets = maxBuckets;
	}

	isEnabled(): boolean {
		return this.capacity > 0;
	}

	consume(key: string, nowMs = Date.now()): RateLimitResult {
		if (this.capacity <= 0) {
			return { allowed: true, remaining: Number.POSITIVE_INFINITY, retryAfterSeconds: 0 };
		}

		let bucket = this.buckets.get(key);
		if (!bucket) {
			if (this.buckets.size >= this.maxBuckets) {
				this.pruneStale(nowMs);
			}
			bucket = { tokens: this.capacity, lastRefillMs: nowMs };
			this.buckets.set(key, bucket);
		} else {
			const elapsed = Math.max(0, nowMs - bucket.lastRefillMs);
			bucket.tokens = Math.min(this.capacity, bucket.tokens + elapsed * this.refillPerMs);
			bucket.lastRefillMs = nowMs;
		}

		if (bucket.tokens >= 1) {
			bucket.tokens -= 1;
			return {
				allowed: true,
				remaining: Math.floor(bucket.tokens),
				retryAfterSeconds: 0
			};
		}

		const needed = 1 - bucket.tokens;
		const retryAfterSeconds = Math.max(1, Math.ceil(needed / this.refillPerMs / 1000));
		return {
			allowed: false,
			remaining: 0,
			retryAfterSeconds
		};
	}

	reset(): void {
		this.buckets.clear();
	}

	private pruneStale(nowMs: number): void {
		const staleCutoffMs = 10 * 60_000;
		for (const [key, bucket] of this.buckets.entries()) {
			if (nowMs - bucket.lastRefillMs > staleCutoffMs) {
				this.buckets.delete(key);
			}
		}
		if (this.buckets.size >= this.maxBuckets) {
			const oldestKey = this.buckets.keys().next().value;
			if (oldestKey !== undefined) this.buckets.delete(oldestKey);
		}
	}
}
