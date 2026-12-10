// 音声パイプライン。音声を主役にする設計。
// - OpenAI(Realtime API)と Gemini(Live API)は音声→音声をネイティブで扱える。
// - Anthropic は音声 API を公式に出していないため、音声認識(STT)→ モデル → 音声合成(TTS)を組み合わせる。
// どの構成でも、各ターンは文字起こしとしてセッションに保存し、フォークや閲覧はテキストで行えるようにする。

export const VOICE_MODES = {
  openai: "native",     // WebRTC(ブラウザ)/ WebSocket(サーバー)。ブラウザには短命のキーだけ渡す
  gemini: "native",     // Live API(WebSocket)
  anthropic: "pipeline", // STT → Claude → TTS
  openrouter: "pipeline",
};

export function voiceModeFor(provider) {
  const m = VOICE_MODES[provider];
  if (!m) throw new Error(`unknown provider: ${provider}`);
  return m;
}

// パイプライン方式の 1 ターン。stt / llm / tts は差し替え可能な関数。
export async function pipelineTurn({ audio, history, stt, llm, tts }) {
  const userText = await stt(audio);
  if (!userText || !userText.trim()) return { userText: "", replyText: "", replyAudio: null, skipped: true };
  const replyText = await llm([...history, { role: "user", content: userText }]);
  const replyAudio = await tts(replyText);
  return { userText, replyText, replyAudio, skipped: false };
}

// セッションに積むターンの形に変換する(音声そのものではなく文字起こしを保存)
export function toTurn(result, { mode }) {
  return { input: result.userText, output: result.replyText, meta: { modality: "voice", mode } };
}
