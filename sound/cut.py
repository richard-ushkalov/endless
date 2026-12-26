# Записи для игры: качает исходники CC0, режет, выравнивает громкость и жмёт в mp3 в assets/snd.
# python3 -m venv .venv && .venv/bin/pip install numpy lameenc && .venv/bin/python sound/cut.py [имя …]
# Исходники остаются в sound/src (в git не идут). Для чтения mp3 и ogg нужен afconvert (есть в macOS) или ffmpeg.
import os
import shutil
import subprocess
import sys
import urllib.parse
import urllib.request
import wave
from concurrent.futures import ThreadPoolExecutor

import lameenc
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
SRC, OUT = f'{HERE}/src', f'{HERE}/../assets/snd'
SR = 44100
BSB = 'https://bigsoundbank.com/UPLOAD/mp3/{}.mp3'
OGA = 'https://opengameart.org/sites/default/files/{}'

# имя: (номер записи, с, по, вид, кбит/с). once — разовый звук, loop — фон по кругу, вид влияет на громкость и края
FOLEY = {
    'doorOut': ('1526', 0.05, 1.25, 'once', 64),  # дверь снаружи: ручка, замок, петли
    'doorIn': ('0655', 3.62, 4.25, 'once', 64),  # захлопнули изнутри
    'doorShut': ('1524', 2.40, 2.90, 'once', 64),  # хлопнула снаружи
    'lock': ('0190', 0.00, 0.33, 'once', 64),  # центральный замок
    'step0': ('0514', 2.44, 2.74, 'once', 56),
    'step1': ('0514', 6.73, 7.03, 'once', 56),
    'step2': ('0514', 7.46, 7.76, 'once', 56),
    'step3': ('0514', 8.17, 8.47, 'once', 56),
    'wipe0': ('3111', 1.44, 2.30, 'once', 48),  # дворник туда
    'wipe1': ('3111', 2.28, 3.16, 'once', 48),  # и обратно
    'relayOn': ('3110', 0.44, 0.54, 'once', 64),
    'relayOff': ('3110', 0.04, 0.12, 'once', 64),
    'handbrake': ('3100', 0.42, 0.72, 'once', 64),
    'glass0': ('0771', 0.17, 0.66, 'once', 64),
    'glass1': ('0771', 1.96, 2.52, 'once', 64),
    'glass2': ('0771', 3.87, 4.36, 'once', 64),
    'shatter': ('0148', 0.00, 1.10, 'once', 64),
    'metal0': ('1771', 0.00, 0.60, 'once', 64),
    'metal1': ('1773', 0.00, 0.75, 'once', 64),
    'metal2': ('1775', 0.00, 1.00, 'once', 64),
    'metal3': ('1777', 0.00, 0.90, 'once', 64),
    'plastic': ('0775', 0.00, 1.30, 'once', 56),
    'thunder0': ('3115', 0.40, 8.60, 'tail', 40),  # близкий раскат
    'thunder1': ('3113', 0.95, 5.05, 'tail', 40),  # сухой треск
    'thunder2': ('3181', 0.30, 9.80, 'tail', 40),  # далёкий гул
    'whoosh': ('1258', 3.90, 5.40, 'pass', 48),  # прошли мимо легковой
    'whooshBig': ('0574', 6.70, 8.50, 'pass', 48),  # мимо фуры по мокрому
    'airbrake': ('1490', 0.00, 0.90, 'once', 56),
    'hornBig': ('2721', 0.00, 1.40, 'once', 56),
    'horn0': ('0850', 4.50, 5.60, 'loop', 56),
    'horn1': ('0969', 5.04, 5.44, 'loop', 64),
    'horn2': ('0258', 0.30, 1.30, 'loop', 56),
    'rainRoof': ('1294', 45.0, 51.5, 'loop', 48),  # ливень по крыше изнутри
    'rainGlass': ('1297', 5.00, 11.0, 'loop', 48),  # по лобовому
    'road': ('0505', 5.00, 13.5, 'loop', 48),  # гул дороги в салоне
    'wind': ('1714', 20.0, 26.5, 'loop', 48),
    'skid': ('2368', 0.20, 1.90, 'loop', 56),
    'heli': ('0861', 26.0, 31.0, 'loop', 48),
    'truck': ('1442', 2.00, 5.50, 'loop', 48),
    'cafe': ('2561', 60.0, 68.0, 'loop', 40),  # голоса и посуда
    'night': ('0621', 20.0, 27.0, 'loop', 40),  # город после дождя
    'neon': ('2118', 1.00, 2.20, 'loop', 48),
}
# музыка встроенной станции: файл, с, по
MUSIC = {
    'air0': ('midnight_drive.ogg', 0, 165),
    'air1': ('Cyberpunk%20Moonlight%20Sonata%20v2.mp3', 0, 117),
    'air2': ('2010_June_HypnoticChill_17.mp3', 45, 165),
    'air3': ('S31-Night%20Prowler.ogg', 0, 152),
}


def url(name):
    return BSB.format(FOLEY[name][0]) if name in FOLEY else OGA.format(MUSIC[name][0])


def fetch(link):
    path = f'{SRC}/{urllib.parse.unquote(link.split("/")[-1])}'
    if not os.path.exists(path):
        ask = urllib.request.Request(link, headers={'User-Agent': 'Mozilla/5.0'})
        with urllib.request.urlopen(ask, timeout=90) as r, open(path + '.part', 'wb') as f:
            shutil.copyfileobj(r, f)
        os.rename(path + '.part', path)
    return path


def read(path):
    tmp = f'{path}.wav'
    if not os.path.exists(tmp):
        if shutil.which('afconvert'):
            cmd = ['afconvert', '-f', 'WAVE', '-d', f'LEI16@{SR}', '-c', '1', path, tmp]
        else:
            cmd = ['ffmpeg', '-y', '-loglevel', 'error', '-i', path, '-ac', '1', '-ar', str(SR), '-sample_fmt', 's16', tmp]
        subprocess.run(cmd, check=True)
    with wave.open(tmp) as w:
        return np.frombuffer(w.readframes(w.getnframes()), '<i2').astype(np.float32) / 32768


def edges(x, a, b):
    n, m = int(a * SR), int(b * SR)
    if n:
        x[:n] *= np.linspace(0, 1, n) ** 2
    if m:
        x[-m:] *= np.linspace(1, 0, m) ** 2
    return x


def mp3(x, name, kbps, rate=32000):
    e = lameenc.Encoder()
    e.set_bit_rate(kbps)
    e.set_in_sample_rate(SR)
    e.set_out_sample_rate(rate)
    e.set_channels(1)
    e.set_quality(2)
    e.silence()
    data = e.encode((np.clip(x, -1, 1) * 32767).astype('<i2').tobytes()) + e.flush()
    with open(f'{OUT}/{name}.mp3', 'wb') as f:
        f.write(data)
    return len(data)


def foley(name):
    _, a, b, kind, kbps = FOLEY[name]
    x = read(fetch(url(name)))[int(a * SR) : int(b * SR)].copy()
    x -= x.mean()
    if kind == 'loop':
        # фон меряем по средней громкости: петлю без щелчка сшивает сама игра
        x *= 0.14 / np.sqrt(np.mean(x**2))
        x = np.tanh(x)
    else:
        x *= 0.92 / np.abs(x).max()
        edges(x, *{'once': (0.002, 0.05), 'tail': (0.01, 1.4), 'pass': (0.35, 0.6)}[kind])
    return name, mp3(x, name, kbps), len(x) / SR


def music(name):
    _, a, b = MUSIC[name]
    x = read(fetch(url(name)))[int(a * SR) : int(b * SR)].copy()
    x *= 0.17 / np.sqrt(np.mean(x**2))
    peak = np.abs(x) > 0.8
    x[peak] = np.sign(x[peak]) * (0.8 + 0.2 * np.tanh((np.abs(x[peak]) - 0.8) / 0.2))
    edges(x, 1.5 if a else 0.02, 4)
    return name, mp3(x, name, 48), len(x) / SR


if __name__ == '__main__':
    os.makedirs(SRC, exist_ok=True)
    os.makedirs(OUT, exist_ok=True)
    want = sys.argv[1:] or [*FOLEY, *MUSIC]
    with ThreadPoolExecutor(6) as pool:
        # из одной записи берутся несколько кусков: сначала готовим записи, потом режем
        list(pool.map(lambda u: read(fetch(u)), {url(n) for n in want}))
        done = list(pool.map(lambda n: foley(n) if n in FOLEY else music(n), want))
    for part in (FOLEY, MUSIC):
        got = [d for d in done if d[0] in part]
        print(f'{len(got)} файлов, {sum(d[2] for d in got):.0f} с, {sum(d[1] for d in got) / 1024:.0f} КБ')
