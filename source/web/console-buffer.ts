// Collects printed text so that a loop of print() calls cannot flood the page.

type Options = {
  interval?: number; // at least this many milliseconds between automatic sends
  keep?: number; // only this many of the newest characters are kept
  now?: () => number;
};

export class ConsoleBuffer {
  private pending = "";
  private sentAt = -Infinity;

  constructor(
    private send: (text: string) => void,
    private limit = 4096,
    private options: Options = {},
  ) {}

  write(text: string): void {
    const { interval = 0, keep = 100_000, now = Date.now } = this.options;
    this.pending += text;
    if (this.pending.length > keep) this.pending = this.pending.slice(-keep);
    if (this.pending.length >= this.limit && now() - this.sentAt >= interval) this.flush();
  }

  flush(): void {
    if (!this.pending) return;
    this.sentAt = (this.options.now ?? Date.now)();
    this.send(this.pending);
    this.pending = "";
  }
}
