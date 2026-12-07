// Entry point: the game, or the debug page with ?debug=1 (or ?battle=1, used by npm run replay:fps).
const params = new URLSearchParams(location.search);
const root = document.getElementById('app');
if (!root) throw new Error('Missing #app element');

if (params.get('debug') === '1' || params.get('battle') === '1') {
  void import('./debug-main');
} else {
  void import('./app/app').then((m) => m.startApp(root));
}
