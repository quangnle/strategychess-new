"""Makes the sharp unit pictures in public/imgs/hd from the 55px originals.

Still pictures become 220px, animation frames 165px. Run it again after changing
anything in public/imgs/heroes, public/imgs/*_blue.png, *_red.png or public/imgs/anim.

    pip install opencv-python numpy
    python3 tools/upscale-sprites.py
"""
import glob
import os

import cv2
import numpy as np

IMGS = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'imgs')
SCALE = 6  # work at 330px, then shrink


def sharpen(path):
    pixels = cv2.imread(path, cv2.IMREAD_UNCHANGED).astype(np.float32)
    alpha = pixels[:, :, 3:] / 255
    size = (pixels.shape[1] * SCALE, pixels.shape[0] * SCALE)
    # Scale the colours multiplied by alpha, so the edges do not pick up a dark halo
    color = np.clip(cv2.resize(pixels[:, :, :3] * alpha, size, interpolation=cv2.INTER_CUBIC), 0, 255)
    alpha = np.clip(cv2.resize(alpha, size, interpolation=cv2.INTER_CUBIC), 0, 1)
    color = (color / np.maximum(alpha, 1e-3)[:, :, None]).clip(0, 255).astype(np.float32)
    color = cv2.bilateralFilter(color, 9, 38, 5)
    for sigma, amount in ((5, 1.3), (2.5, .8)):
        color = np.clip(color + amount * (color - cv2.GaussianBlur(color, (0, 0), sigma)), 0, 255).astype(np.float32)
    color = cv2.bilateralFilter(color, 9, 30, 4)
    alpha = np.clip((alpha - .5) * 2.6 + .5, 0, 1)
    return np.dstack([color, alpha * 255])


def save(path, target, size):
    image = sharpen(path)
    alpha = image[:, :, 3:] / 255
    small = cv2.resize(np.dstack([image[:, :, :3] * alpha, alpha * 255]), (size, size), interpolation=cv2.INTER_AREA)
    small[:, :, :3] = np.clip(small[:, :, :3] / np.maximum(small[:, :, 3:] / 255, 1e-3), 0, 255)
    os.makedirs(os.path.dirname(target), exist_ok=True)
    cv2.imwrite(target, small.astype(np.uint8), [cv2.IMWRITE_WEBP_QUALITY, 82])


def name(path):
    return os.path.splitext(os.path.basename(path))[0] + '.webp'


for picture in glob.glob(f'{IMGS}/*_*.png') + glob.glob(f'{IMGS}/heroes/*.png'):
    save(picture, f'{IMGS}/hd/{name(picture)}', 220)
for frame in glob.glob(f'{IMGS}/anim/*/*.png'):
    save(frame, f'{IMGS}/hd/anim/{os.path.basename(os.path.dirname(frame))}/{name(frame)}', 165)
