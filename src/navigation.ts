/** Session-only navigation. Entries contain UI state, never filesystem access grants. */
export class NavigationHistory<T> {
  private back: T[] = [];
  private forward: T[] = [];
  get canBack() {
    return this.back.length > 0;
  }
  get canForward() {
    return this.forward.length > 0;
  }
  push(current: T) {
    this.back.push(structuredClone(current));
    if (this.back.length > 60) this.back.shift();
    this.forward = [];
  }
  clear() {
    this.back = [];
    this.forward = [];
  }
  travel(
    direction: "back" | "forward",
    current: T,
    allowed: (value: T) => boolean = () => true,
  ) {
    const from = direction === "back" ? this.back : this.forward,
      to = direction === "back" ? this.forward : this.back;
    while (from.length) {
      const next = from.pop()!;
      if (!allowed(next)) continue;
      to.push(structuredClone(current));
      return next;
    }
    return undefined;
  }
}
