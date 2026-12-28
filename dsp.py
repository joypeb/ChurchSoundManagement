"""0.5초 단위로 표본을 소비한다. 원본은 분석 결과에 포함하지 않는다."""
import cmath
import math
from collections import deque
from functools import lru_cache

CENTERS = (20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630,
           800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000, 20000)
BAND_EDGES = (CENTERS[0] * 10**-.05, *(math.sqrt(a * b) for a, b in zip(CENTERS, CENTERS[1:])), CENTERS[-1] * 10**.05)


def db(power):
    return 10 * math.log10(power) if power > 0 else '−∞'


@lru_cache(maxsize=2)
def window(n):
    return [0.5 - 0.5 * math.cos(2 * math.pi * i / n) for i in range(n)]


@lru_cache(maxsize=2)
def roots(size):
    return [cmath.exp(-2j * math.pi * i / size) for i in range(size // 2)]


def spectrum(samples, rate):
    n = len(samples)
    size = 1 << (n - 1).bit_length()
    a = [x * w for x, w in zip(samples, window(n))] + [0.] * (size - n)
    j = 0
    for i in range(1, size):
        bit = size >> 1
        while j & bit:
            j ^= bit
            bit >>= 1
        j ^= bit
        if j > i:
            a[i], a[j] = a[j], a[i]
    twiddle = roots(size)
    half = 1
    while half < size:
        stride = size // (2 * half)
        for start in range(0, size, 2 * half):
            for k in range(half):
                i = start + k
                v = twiddle[k * stride] * a[i + half]
                a[i], a[i + half] = a[i] + v, a[i] - v
        half *= 2
    edges = [min(size // 2, math.ceil(f * size / rate)) for f in BAND_EDGES]
    return [sum(abs(z)**2 for z in a[lo:hi]) * 16 / (3 * size * n) for lo, hi in zip(edges, edges[1:])]


def biquad(rate, shelf):
    f, q = (1681.974450955533, .7071752369554196) if shelf else (38.13547087602444, .5003270373238773)
    k = math.tan(math.pi * f / rate)
    d = 1 + k / q + k*k
    a1, a2 = 2 * (k*k - 1) / d, (1 - k / q + k*k) / d
    if shelf:
        h = 10**(3.999843853973347 / 20)
        b = h**.4996667741545416 * k / q
        b0, b1, b2 = (h + b + k*k)/d, 2*(k*k - h)/d, (h - b + k*k)/d
    else:
        b0, b1, b2 = 1, -2, 1
    z1 = z2 = 0.
    def apply(samples):
        nonlocal z1, z2
        output = []
        for x in samples:
            y = b0*x + z1
            z1, z2 = b1*x - a1*y + z2, b2*x - a2*y
            output.append(y)
        return output
    return apply


class Loudness:
    def __init__(self, rate):
        self.filters = [(biquad(rate, True), biquad(rate, False)) for _ in range(2)]
        self.blocks = deque(maxlen=4)
        self.hist = {}
        self.step = rate // 10

    def add(self, channels):
        weighted = [hp(shelf(x)) for x, (shelf, hp) in zip(channels, self.filters)]
        for i in range(0, len(weighted[0]), self.step):
            self.blocks.append(sum(x*x for ch in weighted for x in ch[i:i+self.step]) / self.step)
            power = sum(self.blocks) / 4
            if len(self.blocks) < 4 or power <= 10**((-70 + .691)/10):
                continue
            key = min(3000, math.floor((db(power) - .691) * 100))
            count, total = self.hist.get(key, (0, 0))
            self.hist[key] = count + 1, total + power
        if not self.hist:
            return None
        gate = db(sum(s for _, s in self.hist.values()) / sum(n for n, _ in self.hist.values())) - 10.691
        accepted = [v for k, v in self.hist.items() if (k+.5)/100 > gate]
        return db(sum(s for _, s in accepted) / sum(n for n, _ in accepted)) - .691 if accepted else None


class Analyzer:
    def __init__(self, rate, stereo):
        self.rate = rate
        self.clips = [0, 0]
        self.clipped = [False, False]
        self.loudness = Loudness(rate) if stereo and rate in (44100, 48000) else None

    def measure(self, channels):
        readings, spectra = [], []
        for i, samples in enumerate(channels):
            peak = 0.
            for x in samples:
                if not math.isfinite(x):
                    raise ValueError
                peak = max(peak, abs(x))
                clipped = abs(x) >= .9999
                if clipped and not self.clipped[i]:
                    self.clips[i] += 1
                self.clipped[i] = clipped
            readings.append(dict(rms=db(sum(x*x for x in samples)/len(samples)), peak=db(peak*peak),
                                 clips=self.clips[i]))
            spectra.append(spectrum(samples, self.rate))
        bands = [db(sum(pair)/len(pair)) for pair in zip(*spectra)]
        result = dict(status='수신 중', rate=self.rate, readings=readings, bands=bands)
        if len(channels) == 2:
            result['lufs'] = self.loudness.add(channels) if self.loudness else None
            step = max(1, len(channels[0]) // 64)
            result['wave'] = [[[min(ch[i:i+step]), max(ch[i:i+step])] for i in range(0, len(ch), step)] for ch in channels]
        return result
