# Makes every app icon size from the InternSync logo (assets/logo-source.png,
# 1024x1024: an ID badge on a lanyard with a check, on a blue rounded square)
# and writes them to assets/ (Expo's source images) and to android/ (the
# generated native project, which is not in git).
#
#   python scripts/make-icons.py      (run from the mobile/ folder; needs Pillow)
import os
import sys
from PIL import Image, ImageDraw, ImageFont

SOURCE = 'assets/logo-source.png'
RES = 'android/app/src/main/res'
ADAPTIVE_SCALE = 0.70  # logo size inside an adaptive icon layer: the check badge stays inside a round mask
TOP_LEFT, BOTTOM_RIGHT = (71, 102, 208), (24, 47, 135)  # the logo's own background gradient
TEXT = (15, 23, 42, 255)  # #0F172A
CLEAR = (0, 0, 0, 0)
SS = 4  # draw 4x bigger, then shrink: smooth edges


def load_logo():
    """The logo with the white corners outside its rounded square made transparent."""
    src = Image.open(SOURCE).convert('RGBA')
    size = src.width
    # Corner radius: walk the diagonal from the top-left until the blue starts.
    t = next(i for i in range(size // 2) if min(src.getpixel((i, i))[:3]) < 230)
    radius = t / (1 - 2 ** -0.5)
    mask = Image.new('L', (size * SS, size * SS), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, size * SS - 1, size * SS - 1], radius=radius * SS, fill=255)
    src.putalpha(mask.resize((size, size), Image.LANCZOS))
    return src


def gradient(size):
    """The logo's diagonal blue gradient, edge to edge."""
    img = Image.new('RGBA', (size, size))
    px = img.load()
    for y in range(size):
        for x in range(size):
            t = (x + y) / (2 * (size - 1))
            px[x, y] = tuple(round(a + (b - a) * t) for a, b in zip(TOP_LEFT, BOTTOM_RIGHT)) + (255,)
    return img


def silhouette(logo):
    """One-color version: the light parts (badge, check ring and tick) in white."""
    alpha = Image.new('L', logo.size, 0)
    src, out = logo.load(), alpha.load()
    for y in range(logo.height):
        for x in range(logo.width):
            r, g, b, a = src[x, y]
            light = min(r, g, b)
            # Solid from light gray-blue up; ignore the blue background gradient.
            out[x, y] = 0 if a < 128 else max(0, min(255, (light - 175) * 8))
    white = Image.new('RGBA', logo.size, (255, 255, 255, 255))
    white.putalpha(alpha)
    return white


def centered(img, size, scale):
    """img scaled to `scale` of a transparent size x size canvas, centered."""
    canvas = Image.new('RGBA', (size, size), CLEAR)
    s = round(size * scale)
    canvas.alpha_composite(img.resize((s, s), Image.LANCZOS), ((size - s) // 2, (size - s) // 2))
    return canvas


def adaptive(logo, size):
    """Background + foreground layers of an adaptive icon, flattened (for round legacy icons)."""
    full = gradient(size)
    full.alpha_composite(centered(logo, size, ADAPTIVE_SCALE))
    return full


def round_icon(logo, size):
    """Legacy round icon: the middle 2/3 of the adaptive icon, in a circle."""
    big = adaptive(logo, size * 3 // 2 * SS)
    crop = big.crop((size * SS // 4, size * SS // 4, size * SS // 4 + size * SS, size * SS // 4 + size * SS))
    mask = Image.new('L', crop.size, 0)
    ImageDraw.Draw(mask).ellipse([0, 0, crop.width - 1, crop.height - 1], fill=255)
    crop.putalpha(mask)
    return crop.resize((size, size), Image.LANCZOS)


def notification_icon(mono, size):
    """Android status-bar icon: white app-logo silhouette on transparent, trimmed and padded."""
    bbox = mono.getchannel('A').point(lambda a: 255 if a >= 128 else 0).getbbox()
    trimmed = mono.crop(bbox)
    side = max(trimmed.size)
    square = Image.new('RGBA', (side, side), CLEAR)
    square.alpha_composite(trimmed, ((side - trimmed.width) // 2, (side - trimmed.height) // 2))
    # Android masks small icons into a launcher-like tile on some devices.
    # Keep clear, even breathing room so the badge reads centered at 24 dp.
    return centered(square, size, 0.72)


def splash(logo, size):
    """The logo with the app name under it, on transparent (the splash background is white)."""
    big = size * SS
    img = Image.new('RGBA', (big, big), CLEAR)
    tile = round(big * 0.42)
    tx, ty = (big - tile) // 2, round(big * 0.22)
    img.alpha_composite(logo.resize((tile, tile), Image.LANCZOS), (tx, ty))
    font = ImageFont.truetype('C:/Windows/Fonts/segoeuib.ttf', int(big * 0.085))
    ImageDraw.Draw(img).text((big / 2, ty + tile + big * 0.06), 'InternSync', font=font, fill=TEXT, anchor='mt')
    return img.resize((size, size), Image.LANCZOS)


def save(img, path, rgb=False):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    if rgb:  # the iOS icon must not have transparency
        img = img.convert('RGB')
    img.save(path)
    print('wrote', path, img.size)


logo = load_logo()
mono = silhouette(logo)

DENSITIES = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}
save(notification_icon(mono, 96), 'assets/notification-icon.png')
if os.path.isdir(RES):
    for name, k in DENSITIES.items():
        save(notification_icon(mono, int(24 * k)), f'{RES}/drawable-{name}/notification_icon.png')
if '--notification-only' in sys.argv:
    sys.exit()

# Expo source images (used by "expo prebuild" if android/ is ever regenerated).
icon = gradient(1024)
icon.alpha_composite(logo)  # full-bleed square: iOS rounds the corners itself
save(icon, 'assets/icon.png', rgb=True)
save(centered(logo, 512, ADAPTIVE_SCALE), 'assets/android-icon-foreground.png')
save(gradient(512), 'assets/android-icon-background.png')
save(centered(mono, 432, ADAPTIVE_SCALE), 'assets/android-icon-monochrome.png')
save(splash(logo, 1024), 'assets/splash-icon.png')
save(centered(logo, 48, 1.0), 'assets/favicon.png')

# Admin console (web): browser tab icon, home-screen icon, and the logo in the sidebar/login page.
ADMIN = '../admin/public'
if os.path.isdir(ADMIN):
    save(centered(logo, 32, 1.0), f'{ADMIN}/favicon-32.png')
    save(icon.resize((180, 180), Image.LANCZOS), f'{ADMIN}/apple-touch-icon.png', rgb=True)
    save(centered(logo, 128, 1.0), f'{ADMIN}/logo.png')

# Android resources, per screen density.
if os.path.isdir(RES):
    for name, k in DENSITIES.items():
        legacy, layer, splash_size = int(48 * k), int(108 * k), int(288 * k)
        folder = f'{RES}/mipmap-{name}'
        save(centered(logo, legacy, 0.92), f'{folder}/ic_launcher.webp')
        save(round_icon(logo, legacy), f'{folder}/ic_launcher_round.webp')
        save(centered(logo, layer, ADAPTIVE_SCALE), f'{folder}/ic_launcher_foreground.webp')
        save(gradient(layer), f'{folder}/ic_launcher_background.webp')
        save(centered(mono, layer, ADAPTIVE_SCALE), f'{folder}/ic_launcher_monochrome.webp')
        save(splash(logo, splash_size), f'{RES}/drawable-{name}/splashscreen_logo.png')
