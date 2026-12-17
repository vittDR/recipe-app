// The web build's page-wide CSS. react-native-web renders a TextInput as a real
// <input>, which the browser rings in blue while it has focus; on iOS and
// Android a focused field shows only its caret, and so does it here.
// Also: photos are never dragged out of the app (public/index.html's
// -webkit-user-drag: none, here for browsers without it, Firefox): the
// browser's own image drag would take over a swipe that starts on a photo.
// Here rather than an inline <script>, which the Content-Security-Policy forbids (public/_headers).
if (typeof document !== 'undefined' && !document.getElementById('app-web-styles')) {
  const style = document.createElement('style');
  style.id = 'app-web-styles';
  style.textContent = 'input, textarea { outline: none; }';
  document.head.appendChild(style);
  document.addEventListener('dragstart', (e) => {
    if (e.target instanceof HTMLImageElement) e.preventDefault();
  });
}
export {};
