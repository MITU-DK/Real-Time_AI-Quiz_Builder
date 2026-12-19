import { Worker } from 'node:worker_threads';

// Reads a PDF in a separate thread. A PDF is compressed: a few kilobytes can unpack to hundreds of megabytes, and reading
// it here would stop every live game on this server. The thread is killed when it takes too much time or memory.
const TIME_LIMIT_MS = 15_000;
const HEAP_LIMIT_MB = 256;
const EXTRA_MEMORY_LIMIT = 400 * 1024 * 1024; // the whole process may grow by this much; buffers are not part of the heap limit
const WATCH_EVERY_MS = 100;

export class PdfProblem extends Error {
  constructor(readonly kind: 'unreadable' | 'too_heavy') { super(kind); }
}
type Pages = { total: number; text: string };

// Kept as a string so that it runs the same from dist/, ts-node and the tests, with no second build output to find.
const WORKER = `
  const { parentPort, workerData } = require('node:worker_threads');
  const { PDFParse } = require(workerData.library);
  (async () => {
    const parser = new PDFParse({ data: workerData.bytes });
    const { total } = await parser.getInfo();
    const text = total > workerData.maxPages ? '' : (await parser.getText()).pages.map(page => page.text).join('\\n\\n');
    parentPort.postMessage({ total, text });
  })().catch(() => parentPort.postMessage(null));
`;

function readOnce(buffer: Buffer, maxPages: number): Promise<Pages> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(WORKER, {
      eval: true, execArgv: [], env: {}, stdout: true, stderr: true,
      workerData: { library: require.resolve('pdf-parse'), bytes: new Uint8Array(buffer), maxPages },
      resourceLimits: { maxOldGenerationSizeMb: HEAP_LIMIT_MB },
    });
    const before = process.memoryUsage().rss;
    let settled = false;
    const finish = (settle: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearInterval(watch);
      // The next PDF waits for this thread to be gone, so its memory is never counted twice.
      void worker.terminate().catch(() => undefined).then(settle);
    };
    const timer = setTimeout(() => finish(() => reject(new PdfProblem('too_heavy'))), TIME_LIMIT_MS);
    const watch = setInterval(() => {
      if (process.memoryUsage().rss - before > EXTRA_MEMORY_LIMIT) finish(() => reject(new PdfProblem('too_heavy')));
    }, WATCH_EVERY_MS);
    worker.on('message', (pages: Pages | null) => finish(() => (pages ? resolve(pages) : reject(new PdfProblem('unreadable')))));
    worker.on('error', (error: NodeJS.ErrnoException) =>
      finish(() => reject(new PdfProblem(error.code === 'ERR_WORKER_OUT_OF_MEMORY' ? 'too_heavy' : 'unreadable'))));
    worker.on('exit', () => finish(() => reject(new PdfProblem('unreadable'))));
  });
}

// One at a time, so that several heavy files together cannot use up the memory either.
let last: Promise<unknown> = Promise.resolve();
export function readPdfPages(buffer: Buffer, maxPages: number): Promise<Pages> {
  const mine = last.then(() => readOnce(buffer, maxPages));
  last = mine.catch(() => undefined);
  return mine;
}
