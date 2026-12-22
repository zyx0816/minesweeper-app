/**
 * 极简音效模块：用 Web Audio API 现场合成短音，不加载任何音频文件。
 * 用户关闭音效或浏览器不支持时静默跳过，绝不影响游戏逻辑。
 */

let audioContext = null;

function getContext() {
  if (typeof window === 'undefined') return null;
  try {
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return null;
    if (!audioContext) audioContext = new Ctor();
    if (audioContext.state === 'suspended') {
      audioContext.resume().catch(() => {});
    }
    return audioContext;
  } catch {
    return null;
  }
}

function tone(context, { freq, startAt = 0, duration = 0.08, type = 'sine', gain = 0.04, endFreq = null }) {
  const t0 = context.currentTime + startAt;
  const osc = context.createOscillator();
  const amp = context.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  const toFreq = endFreq == null ? freq : endFreq;
  if (toFreq !== freq) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, toFreq), t0 + duration);
  }
  amp.gain.setValueAtTime(0.0001, t0);
  amp.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
  osc.connect(amp).connect(context.destination);
  osc.start(t0);
  osc.stop(t0 + duration + 0.03);
}

/**
 * 播放音效。
 * @param {'reveal'|'revealMany'|'flag'|'unflag'|'win'|'explode'} name
 * @param {boolean} enabled 音效开关
 */
export function playSound(name, enabled = true) {
  if (!enabled) return;
  const context = getContext();
  if (!context) return;
  try {
    switch (name) {
      case 'reveal':
        tone(context, { freq: 520, duration: 0.05, type: 'triangle', gain: 0.035 });
        break;
      case 'revealMany':
        tone(context, { freq: 640, duration: 0.09, type: 'triangle', gain: 0.04 });
        break;
      case 'flag':
        tone(context, { freq: 820, duration: 0.06, type: 'square', gain: 0.022 });
        break;
      case 'unflag':
        tone(context, { freq: 440, duration: 0.05, type: 'square', gain: 0.02 });
        break;
      case 'win':
        [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
          tone(context, { freq, startAt: i * 0.1, duration: 0.16, type: 'triangle', gain: 0.045 });
        });
        break;
      case 'explode':
        tone(context, { freq: 220, endFreq: 55, duration: 0.38, type: 'sawtooth', gain: 0.06 });
        break;
      default:
        break;
    }
  } catch {
    // 音效失败完全忽略
  }
}
