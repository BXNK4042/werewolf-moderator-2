interface RngState {
  seed: string;
  state: number;
}

function mulberry32(a: number): () => number {
  return function() {
    let t = a += 0x6D2B79F5;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class Rng {
  private state: RngState;
  private nextFn: () => number;

  constructor(seed: string) {
    let hash = 0;
    for (let i = 0; i < seed.length; i++) {
      hash = Math.imul(31, hash) + seed.charCodeAt(i) | 0;
    }
    this.state = { seed, state: hash };
    this.nextFn = mulberry32(hash);
  }

  next(): number {
    return this.nextFn();
  }

  int(max: number): number {
    return Math.floor(this.next() * max);
  }

  pick<T>(arr: T[]): T {
    return arr[this.int(arr.length)];
  }

  shuffle<T>(arr: T[]): T[] {
    const result = [...arr];
    for (let i = result.length - 1; i > 0; i--) {
      const j = this.int(i + 1);
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  getState(): RngState {
    return { ...this.state };
  }

  restoreState(state: RngState): void {
    this.state = { ...state };
    this.nextFn = mulberry32(state.state);
  }
}

export type { RngState };
export { Rng };