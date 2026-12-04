// Runs the engine search off the main thread, so the board stays responsive while Gambit thinks.
importScripts("/static/engine.js");
const E = self.GambitEngine;
onmessage = ({ data }) => {
  const { id, fen, moves, ms, depth, noise } = data;
  const pos = new E.Position(fen);
  for (const u of moves) pos.make(pos.fromUci(u));
  const res = E.search(pos, { ms, depth, noise, onInfo: info => postMessage({ id, info }) });
  postMessage({ id, done: res });
};
