function classify(a: Uint32Array, out: Uint32Array, t: number) {
  const n = out.length;
  for (let i = 0; i < n; i++)
    out[i] = a[i] < t ? 0 : 1 + Number(a[n + i] >= 200);
}
export async function compare() {
  const now = () => performance.now();
  const start = now();
  const bytes = await (await fetch("/local.wasm")).arrayBuffer();
  const download = now() - start;
  const init = now();
  const { instance } = await WebAssembly.instantiate(bytes);
  const api = instance.exports as unknown as {
    base: () => number;
    memory: WebAssembly.Memory;
    classify: (n: number, t: number) => void;
  };
  const setup = now() - init;
  const rows = [];
  for (const [nodes, n] of [
    [100, 500],
    [1000, 5000],
    [5000, 25000],
    [10000, 100000],
  ]) {
    const a = Uint32Array.from({ length: 2 * n }, (_, i) =>
      i < n ? 1 + ((17 * i) % 8) : (i * 93) % 512,
    );
    const allocation = now();
    const js = new Uint32Array(n);
    const w = new Uint32Array(api.memory.buffer, api.base(), 3 * n);
    const output = w.subarray(2 * n);
    const copy = new Uint32Array(n);
    const alloc = now() - allocation;
    const loops = Math.max(8, Math.ceil(500000 / n));
    for (let i = -5; i < 60; i++) {
      const t = (i + 10) % 7;
      const measure = (fn: () => void) => {
        const s = now();
        for (let j = 0; j < loops; j++) fn();
        return (now() - s) / loops;
      };
      const runJS = () => measure(() => classify(a, js, t));
      const runW = () =>
        measure(() => {
          w.set(a);
          api.classify(n, t);
          copy.set(output);
        });
      const values = i % 2 ? [runJS(), runW()] : [runW(), runJS()].reverse();
      if (!copy.every((v, k) => v === js[k])) throw Error("class mismatch");
      const resident = measure(() => api.classify(n, t));
      if (i >= 0)
        rows.push({
          nodes,
          n,
          i,
          loops,
          alloc,
          js: values[0],
          wasm: values[1],
          resident,
        });
    }
  }
  return { download, setup, bytes: bytes.byteLength, rows };
}
