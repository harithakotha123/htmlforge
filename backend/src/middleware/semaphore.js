"use strict";

// Counting semaphore. Caps concurrent conversions so a burst of requests
// doesn't OOM the box by launching N Puppeteer Chromes at once. Excess
// requests wait in FIFO order for a slot.
//
// Also exposes a middleware factory that ties acquire/release to a single
// Express request lifecycle (acquires before the handler runs, releases on
// res 'close'/'finish').
class Semaphore {
  constructor(max) {
    if (!Number.isFinite(max) || max < 1) throw new Error("Semaphore needs max >= 1");
    this.max = max;
    this.active = 0;
    this.queue = []; // resolvers waiting for a slot
  }

  acquire() {
    if (this.active < this.max) {
      this.active++;
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.queue.push(resolve);
    }).then(() => {
      // Slot was passed to us; account for it now.
      this.active++;
    });
  }

  release() {
    this.active--;
    const next = this.queue.shift();
    if (next) next();
  }

  // For tests / debugging.
  stats() {
    return { active: this.active, waiting: this.queue.length, max: this.max };
  }
}

function semaphoreMiddleware(sem) {
  return async function semaphoreMw(req, res, next) {
    await sem.acquire();
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      sem.release();
    };
    res.on("close", release);
    res.on("finish", release);
    next();
  };
}

module.exports = { Semaphore, semaphoreMiddleware };
