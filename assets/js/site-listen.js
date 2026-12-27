// ================================================================
// assets/js/site-listen.js — «استمع»: the browser reads the story aloud.
// The button is shown only where the device has an Arabic voice.
// ================================================================

const synth = window.speechSynthesis, btn = document.getElementById('listen-btn');
const _voice = () => synth?.getVoices().find(v => /^ar\b/i.test(v.lang));
let _on = false;

const _sync = () => {
  btn.hidden = !_voice();
  btn.textContent = _on ? 'إيقاف الاستماع' : 'استمع';
  btn.setAttribute('aria-pressed', String(_on));
};
export function stopListening() {
  if (_on) { _on = false; synth.cancel(); }
  _sync();
}
export function toggleListen() {
  if (_on) return stopListening();
  const text = id => document.getElementById(id);
  // The sources and pictures' notes are not read. Short pieces, because long ones stop half-way in some browsers.
  const parts = [text('article-title'), text('article-summary'), ...text('article-body').querySelectorAll(':scope > :not(.article-sources)')]
    .flatMap(el => (el?.textContent || '').match(/[^.!؟\n]+[.!؟]*/g) || []).map(s => s.trim()).filter(Boolean);
  if (!parts.length) return;
  _on = true; synth.cancel();
  parts.forEach((part, i) => {
    const u = new SpeechSynthesisUtterance(part);
    u.voice = _voice(); u.lang = u.voice?.lang || 'ar';
    if (i === parts.length - 1) u.onend = stopListening;
    synth.speak(u);
  });
  _sync();
}
if (synth) { synth.addEventListener?.('voiceschanged', _sync); addEventListener('pagehide', stopListening); }
_sync();
