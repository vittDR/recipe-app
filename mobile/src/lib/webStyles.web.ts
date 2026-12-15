// The web build's page-wide CSS. react-native-web renders a TextInput as a real
// <input>, which the browser rings in blue while it has focus; on iOS and
// Android a focused field shows only its caret, and so does it here.
if (typeof document !== 'undefined' && !document.getElementById('app-web-styles')) {
  const style = document.createElement('style');
  style.id = 'app-web-styles';
  style.textContent = 'input, textarea { outline: none; }';
  document.head.appendChild(style);
}
export {};
