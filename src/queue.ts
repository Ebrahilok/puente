/**
 * Collects caption lines and sends them one message at a time. Lines that
 * arrive while a message is in flight are joined into the next message, so a
 * busy call never hits Discord's rate limit (about 5 messages / 5 s per channel).
 */
export class LineSink {
  private pending: string[] = [];
  private sending = false;

  constructor(
    private readonly send: (content: string) => Promise<unknown>,
    private readonly onError: (err: unknown) => void = () => {},
    private readonly limit = 2000,
  ) {}

  push(line: string): void {
    this.pending.push(line.length > this.limit ? line.slice(0, this.limit - 1) + "…" : line);
    void this.flush();
  }

  private async flush(): Promise<void> {
    if (this.sending) return;
    this.sending = true;
    try {
      while (this.pending.length) {
        let msg = this.pending.shift()!;
        while (this.pending.length && msg.length + 1 + this.pending[0].length <= this.limit) {
          msg += "\n" + this.pending.shift()!;
        }
        try {
          await this.send(msg);
        } catch (err) {
          this.onError(err);
        }
      }
    } finally {
      this.sending = false;
    }
  }
}

/**
 * Runs jobs concurrently but delivers their results in the order the jobs
 * were started, so captions keep the order people spoke in.
 */
export class Ordered<T> {
  private tail: Promise<void> = Promise.resolve();

  constructor(private readonly deliver: (value: T) => void, private readonly onError: (err: unknown) => void = () => {}) {}

  run(job: () => Promise<T | undefined>): Promise<void> {
    const result = job().then(
      (v) => ({ ok: true as const, v }),
      (e: unknown) => ({ ok: false as const, e }),
    );
    this.tail = this.tail.then(async () => {
      const r = await result;
      if (!r.ok) this.onError(r.e);
      else if (r.v !== undefined) this.deliver(r.v);
    });
    return this.tail;
  }
}

/** Runs async jobs one at a time (whisper-server handles one request at a time). */
export class Serial {
  private tail: Promise<unknown> = Promise.resolve();
  run<T>(job: () => Promise<T>): Promise<T> {
    const p = this.tail.then(job, job);
    this.tail = p.catch(() => {});
    return p;
  }
}
