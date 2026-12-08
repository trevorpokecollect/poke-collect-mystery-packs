"""Cardbit Daily Spin sound kit (Trevor, Dec 7 2026: "the sound effect is bad"; overhaul to the site's standard).

Every sound is synthesized here (no samples), designed as layers the way game UI sound is built:
  tick       wheel clicker: bright peg transient + plastic flap modes + a little low body (played once per tile)
  air        seamless 2 s loop of filtered air/rush; the page opens its filter and gain with reel speed
  riser      2.6 s tension build timed to end exactly when the reel lands (noise sweep + gliding detuned saws)
  land       lock-in impact: sub thump, transient, metallic latch, short room
  win        Sparks/XP prize: bright bell arpeggio over a soft pad
  win-card   card prize: whoosh up into a wide major-chord swell, two-octave bell run, glitter and a sub drop
All share one stereo room (convolution with a synthetic hall), soft-clipped, normalised to a common loudness.
Usage: python3 scripts/audio/cardbit-spin-sfx.py OUT_DIR   (writes WAV; encode with ffmpeg -> .mp3, see bottom)
"""
import sys, os, subprocess
import numpy as np
from scipy.signal import butter, sosfilt, fftconvolve
from scipy.io import wavfile

SR = 44100
rng = np.random.default_rng(7)

def t_(dur): return np.arange(int(SR * dur)) / SR
def lp(x, f, o=2): return sosfilt(butter(o, f / (SR / 2), 'low', output='sos'), x)
def hp(x, f, o=2): return sosfilt(butter(o, f / (SR / 2), 'high', output='sos'), x)
def tv_lp(x, fc, blk=256):
    """Time-varying 2-pole low-pass (filter state carried across short blocks)."""
    from scipy.signal import sosfilt_zi
    y = np.zeros_like(x); zi = None
    for i in range(0, len(x), blk):
        sos = butter(2, min(.98, fc[i] / (SR / 2)), 'low', output='sos')
        if zi is None: zi = sosfilt_zi(sos) * x[0]
        y[i:i + blk], zi = sosfilt(sos, x[i:i + blk], zi=zi)
    return y
def bp(x, lo, hi, o=2): return sosfilt(butter(o, [lo / (SR / 2), hi / (SR / 2)], 'band', output='sos'), x)
def env_exp(n, tau, attack=0.002):
    t = np.arange(n) / SR
    a = np.clip(t / max(attack, 1e-5), 0, 1)
    e = a * np.exp(-t / tau)
    k = min(n // 3, int(SR * 0.04))  # every layer ends on a short fade, so nothing truncates with a click
    if k > 1: e[-k:] *= 0.5 + 0.5 * np.cos(np.linspace(0, np.pi, k))
    return e
def pad(x, n): return np.concatenate([x, np.zeros(max(0, n - len(x)))])[:n]
def at(buf, x, sec, gain=1.0):
    i = int(sec * SR); j = min(len(buf), i + len(x)); buf[i:j] += x[: j - i] * gain
def stereo(m, width=0.0, delay_ms=0.0):
    d = int(SR * delay_ms / 1000)
    l = m.copy(); r = np.concatenate([np.zeros(d), m])[: len(m)] if d else m.copy()
    return np.stack([l * (1 - width * .5), r * (1 + width * .5)], 1)

def make_ir(rt=1.4, pre=0.012, bright=6500, seed=3):
    r = np.random.default_rng(seed); n = int(SR * rt * 1.2); t = np.arange(n) / SR
    out = np.zeros((n, 2))
    for c in range(2):
        nz = r.standard_normal(n) * np.exp(-6.9 * t / rt)
        nz = lp(nz, bright) ; nz[: int(SR * pre)] = 0
        for k in range(10):  # a few early reflections
            i = int(SR * (pre + r.uniform(0.003, 0.05))); nz[i] += r.uniform(.3, .8) * (1 if r.random() > .5 else -1)
        out[:, c] = nz
    return out / np.abs(out).sum(0).max() * 40
IR_SHORT, IR_HALL = make_ir(0.55, 0.006, 7000, 1), make_ir(1.8, 0.018, 6000, 2)

def room(st, ir, wet):
    n = len(st) + len(ir) - 1
    w = np.stack([fftconvolve(st[:, c], ir[:, c])[:n] for c in range(2)], 1)
    d = np.zeros((n, 2)); d[: len(st)] = st
    return d * (1 - wet * .35) + w * wet

def finish(st, peak_db=-2.0, tail_fade=0.08):
    st = np.tanh(st * 1.1) / np.tanh(1.1)  # gentle soft clip glues layers
    st /= max(1e-9, np.abs(st).max()); st *= 10 ** (peak_db / 20)
    n = int(SR * tail_fade); st[-n:] *= np.linspace(1, 0, n)[:, None] ** 2
    # trim trailing near-silence
    a = np.abs(st).max(1); k = len(a) - 1
    while k > SR // 10 and a[k] < 10 ** (-70 / 20): k -= 1
    return st[: k + 1]

def sine(f, dur, phase=0.0):
    t = t_(dur)
    if callable(f): ph = 2 * np.pi * np.cumsum(f(t)) / SR
    else: ph = 2 * np.pi * f * t
    return np.sin(ph + phase)

def saw(f, dur):
    """PolyBLEP saw, f may be an array (glide)."""
    n = int(SR * dur); f = np.broadcast_to(np.asarray(f, float), (n,)) if np.ndim(f) else np.full(n, f)
    dt = f / SR; ph = np.cumsum(dt) % 1.0; y = 2 * ph - 1
    m1 = ph < dt; tt = ph[m1] / dt[m1]; y[m1] -= tt + tt - tt * tt - 1
    m2 = ph > 1 - dt; tt = (ph[m2] - 1) / dt[m2]; y[m2] -= tt * tt + tt + tt + 1
    return y

def bell(f, dur, bright=1.0, tau=0.9):
    """FM bell (inharmonic 1:3.5 ratio), index decays so the strike is bright and the tail pure."""
    t = t_(dur); idx = bright * 2.2 * np.exp(-t / 0.18)
    y = np.sin(2 * np.pi * f * t + idx * np.sin(2 * np.pi * f * 3.5 * t))
    y += 0.35 * np.sin(2 * np.pi * f * 2.0 * t) * np.exp(-t / (tau * .45))
    return y * env_exp(len(t), tau, 0.001)

def note(m): return 440 * 2 ** ((m - 69) / 12)

# ---------------------------------------------------------------------------------------------------------------
def tick():
    n = int(SR * 0.09); x = np.zeros(n)
    imp = np.zeros(n); imp[0] = 1.0
    click = hp(rng.standard_normal(n) * env_exp(n, 0.0012, 0.0002), 2500, 2) * 0.9
    modes = [(2350, .012, .55), (3720, .008, .4), (5600, .005, .3), (1180, .018, .35)]
    for f, tau, g in modes: x += np.sin(2 * np.pi * f * np.arange(n) / SR) * env_exp(n, tau, 0.0003) * g
    body = np.sin(2 * np.pi * 410 * np.arange(n) / SR) * env_exp(n, 0.022, 0.001) * 0.45
    y = click + x * .55 + body
    st = room(stereo(y, 0, 0.0), IR_SHORT, 0.10)
    return finish(st, -3.0, 0.01)

def air():
    L = 2.0; n = int(SR * L); xf = int(SR * 0.25)
    raw = rng.standard_normal(n + xf)
    pink = np.cumsum(raw); pink = hp(pink - np.convolve(pink, np.ones(400) / 400, 'same'), 60)
    y = bp(raw * .6 + pink / np.abs(pink).max() * 2, 250, 4200, 2)
    y += lp(rng.standard_normal(n + xf), 180, 2) * 3.0  # low rumble bed
    # seamless loop: crossfade the extra tail into the head
    k = np.linspace(0, 1, xf); y[:xf] = y[:xf] * k + y[n:n + xf] * (1 - k); y = y[:n]
    st = np.stack([y, np.roll(y, int(SR * 0.37))], 1)
    st /= np.abs(st).max(); return st * 10 ** (-8 / 20)

def riser():
    D = 2.6; n = int(SR * D); t = np.arange(n) / SR; u = t / D
    nz = rng.standard_normal(n); out = np.zeros(n)
    # swept noise: process in short blocks with rising band
    blk = 512
    for i in range(0, n, blk):
        c = 500 * (14 ** (u[i] ** 1.4)); seg = nz[i:i + blk + 256]
        out[i:i + blk] = bp(seg, c * .6, min(c * 1.6, 18000), 2)[: len(out[i:i + blk])]
    out *= (u ** 2.2) * 0.9
    f = note(45) * 2 ** (u ** 1.6)  # A2 -> A3
    sw = sum(saw(f * (1 + d), D) for d in (-.006, 0, .007)) / 3
    sw2 = saw(f * 1.5 * 1.003, D) * .5
    tone_ = tv_lp(sw + sw2, 900 + 5000 * u ** 2) * (u ** 1.8) * 0.55
    trem = 0.75 + 0.25 * np.sin(2 * np.pi * np.cumsum(4 + 18 * u ** 2) / SR)
    y = (out + tone_) * trem
    y[-int(SR * .03):] *= np.linspace(1, 0, int(SR * .03))
    st = room(np.stack([y, np.roll(y, 90)], 1), IR_SHORT, 0.25)[:n + int(SR * .05)]
    return finish(st, -4.0, 0.02)

def land():
    D = 1.6; n = int(SR * D); t = np.arange(n) / SR
    sub = sine(lambda tt: 38 + 52 * np.exp(-tt / 0.06), D) * env_exp(n, 0.32, 0.002) * 1.0
    thump = lp(rng.standard_normal(n), 260, 2) * env_exp(n, 0.07, 0.001) * 2.2
    crack = hp(rng.standard_normal(n), 1800, 2) * env_exp(n, 0.006, 0.0002) * .8
    latch = (np.sin(2 * np.pi * 1240 * t) + .7 * np.sin(2 * np.pi * 1913 * t) + .4 * np.sin(2 * np.pi * 3110 * t)) * env_exp(n, 0.16, 0.0005) * .22
    y = sub + thump + crack + latch
    st = room(stereo(y), IR_HALL, 0.18)
    return finish(st, -2.0, 0.2)

def win(card=False):
    D = 4.2 if card else 2.6; n = int(SR * D)
    L = np.zeros(n); R = np.zeros(n)
    root = 72  # C5
    if card:
        # whoosh up (0..0.35 s) into the swell
        w = int(SR * .38); nz = rng.standard_normal(w); ww = np.zeros(w)
        for i in range(0, w, 256):
            c = 300 * (25 ** (i / w)); ww[i:i + 256] = bp(nz[i:i + 512], c * .7, min(c * 1.4, 16000), 2)[: len(ww[i:i + 256])]
        ww *= np.linspace(0, 1, w) ** 2 * .9
        at(L, ww, 0); at(R, ww, 0.004)
        # sub drop on the hit
        s = sine(lambda tt: 30 + 70 * np.exp(-tt / .08), 1.2) * env_exp(int(SR * 1.2), .5, .003) * .9
        at(L, s, .36); at(R, s, .36)
        # wide major chord swell (C maj9-ish), detuned saws through an opening filter
        chord = [48, 55, 60, 64, 67, 71, 74]; sd = 3.6
        tt = t_(sd); f_open = 600 + 4800 * (1 - np.exp(-tt / .35))
        for k, m in enumerate(chord):
            for side, buf, dt in ((-1, L, -.004), (1, R, .005)):
                v = saw(note(m) * (1 + dt * (1 + k * .15)), sd)
                v = lp(v, 5200, 2) * env_exp(len(v), 0.95, .06) * (.16 if m < 60 else .11)
                at(buf, v, .36)
        L[int(SR * .36):] = lp(L[int(SR * .36):], 5200); R[int(SR * .36):] = lp(R[int(SR * .36):], 5200)
        run = [72, 76, 79, 84, 88, 91, 96, 100]; t0 = .36; step = .055
    else:
        pad_ = sum(sine(note(m), D) for m in (60, 64, 67, 72)) * env_exp(n, .7, .05) * .07
        L += pad_; R += pad_
        run = [72, 76, 79, 84, 88]; t0 = .0; step = .06
    for i, m in enumerate(run):
        b = bell(note(m), 1.8, 1.0 if i < len(run) - 1 else 1.3, 1.1 if i == len(run) - 1 else .6) * (.34 if card else .4)
        pan = (i / max(1, len(run) - 1)) * 2 - 1
        at(L, b * (1 - pan * .45), t0 + i * step); at(R, b * (1 + pan * .45), t0 + i * step)
    if card:  # glitter: random high pings over the tail
        for k in range(26):
            f = note(rng.integers(96, 108)); tk = .5 + rng.random() * 1.9
            g = bell(f, .5, .6, .18) * .06 * (1 - (tk - .5) / 2.2)
            (L if rng.random() < .5 else R)[int(SR * tk):int(SR * tk) + len(g)] += g[: max(0, min(len(g), n - int(SR * tk)))]
    st = room(np.stack([L, R], 1), IR_HALL, .32 if card else .26)
    return finish(st, -2.5, .3)

if __name__ == '__main__':
    out = sys.argv[1]; os.makedirs(out, exist_ok=True)
    sounds = {'tick': tick(), 'air': air(), 'riser': riser(), 'land': land(), 'win': win(False), 'win-card': win(True)}
    for name, st in sounds.items():
        wav = os.path.join(out, name + '.wav')
        wavfile.write(wav, SR, (np.clip(st, -1, 1) * 32767).astype(np.int16))
        # mp3 for the site (every browser); the loop stays gapless because the page plays it from a decoded AudioBuffer
        # trimmed to its exact length (see cardbit-site-spin.js).
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', wav, '-codec:a', 'libmp3lame', '-b:a', '160k', os.path.join(out, name + '.mp3')], check=True)
        os.remove(wav)
        print(name, f'{len(st) / SR:.2f}s')
