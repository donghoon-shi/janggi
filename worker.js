/* AI 계산 전용 워커: 화면이 멈추지 않도록 따로 생각합니다 */
importScripts('engine.js');
const J = self.Janggi;
const engine = new J.Engine();
self.onmessage = (e) => {
  const q = e.data;
  J.RULES.bikjangScoring = q.bik;
  const { pos } = J.replay(q.cho, q.han, q.moves);
  const r = q.timeMs ? engine.search(pos.copy(), q.timeMs, 64, 0) : engine.think(pos, q.level);
  self.postMessage({ id: q.id, result: r });
};
