// Unpacks the flights away from the page itself, so scrolling stays smooth while they arrive.
import { load, unpackDay } from './Data.js';
onmessage = async (e) => {
  try {
    const d = unpackDay(await load(e.data, (n) => postMessage({ name: e.data, got: n })));
    postMessage({ name: e.data, d }, [d.buf.buffer, d.start.buffer, d.index.buffer, d.ball.buffer, d.from.buffer, d.to.buffer, d.airline.buffer, d.t0.buffer, d.t1.buffer]);
  } catch (err) { postMessage({ name: e.data, error: String(err) }); }
};
