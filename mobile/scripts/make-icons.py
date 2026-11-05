# Draws the InternSync app icon (a calendar with a check mark) and writes every
# size the app needs: the Expo source images in assets/ and the Android
# launcher/splash images in android/ (which is generated and not in git).
#
#   python scripts/make-icons.py      (run from the mobile/ folder; needs Pillow)
import os
from PIL import Image, ImageDraw, ImageFont

ADAPTIVE_SCALE = 0.56  # launchers crop adaptive icons to the middle; keep the calendar well inside
BLUE = (37, 99, 235, 255)  # theme primary #2563EB
BLUE_DARK = (29, 78, 216, 255)  # #1D4ED8
WHITE = (255, 255, 255, 255)
TEXT = (15, 23, 42, 255)  # #0F172A
CLEAR = (0, 0, 0, 0)
SS = 4  # draw 4x bigger, then shrink: smooth edges
RES = 'android/app/src/main/res'


def glyph(draw, box, mono=False):
    """The calendar + check mark inside box = (x, y, size). mono: one color only."""
    x, y, s = box
    p = lambda fx, fy: (x + fx * s, y + fy * s)
    r = 0.08 * s
    # Ring tabs on top, then the calendar body.
    for fx in (0.34, 0.60):
        draw.rounded_rectangle([p(fx, 0.17), p(fx + 0.06, 0.33)], radius=0.03 * s, fill=WHITE)
    draw.rounded_rectangle([p(0.2, 0.25), p(0.8, 0.82)], radius=r, fill=WHITE)
    # Header band (a cut line in the one-color version) and the check mark.
    band = CLEAR if mono else BLUE_DARK
    draw.rectangle([p(0.2, 0.36), p(0.8, 0.39)], fill=band)
    check = CLEAR if mono else BLUE
    draw.line([p(0.35, 0.60), p(0.46, 0.70), p(0.66, 0.49)], fill=check, width=int(0.07 * s), joint='curve')
    for pt in (p(0.35, 0.60), p(0.66, 0.49)):  # round line ends
        rr = 0.035 * s
        draw.ellipse([pt[0] - rr, pt[1] - rr, pt[0] + rr, pt[1] + rr], fill=check)


def render(size, background=None, shape='square', glyph_scale=1.0, mono=False):
    """background: color or None (transparent). shape: square | rounded | circle.
    glyph_scale=0: background only (the adaptive icon's back layer)."""
    big = size * SS
    img = Image.new('RGBA', (big, big), CLEAR)
    d = ImageDraw.Draw(img)
    if background:
        if shape == 'circle':
            d.ellipse([0, 0, big - 1, big - 1], fill=background)
        elif shape == 'rounded':
            d.rounded_rectangle([0, 0, big - 1, big - 1], radius=big * 0.22, fill=background)
        else:
            d.rectangle([0, 0, big, big], fill=background)
    if glyph_scale:
        gs = big * glyph_scale
        glyph(d, ((big - gs) / 2, (big - gs) / 2, gs), mono=mono)
    return img.resize((size, size), Image.LANCZOS)


def splash(size):
    """Blue rounded tile with the glyph, and the app name under it, on transparent."""
    big = size * SS
    img = Image.new('RGBA', (big, big), CLEAR)
    d = ImageDraw.Draw(img)
    tile = big * 0.42
    tx, ty = (big - tile) / 2, big * 0.22
    d.rounded_rectangle([tx, ty, tx + tile, ty + tile], radius=tile * 0.22, fill=BLUE)
    glyph(d, (tx, ty, tile))
    font = ImageFont.truetype('C:/Windows/Fonts/segoeuib.ttf', int(big * 0.085))
    d.text((big / 2, ty + tile + big * 0.06), 'InternSync', font=font, fill=TEXT, anchor='mt')
    return img.resize((size, size), Image.LANCZOS)


def save(img, path, rgb=False):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    if rgb:  # the iOS icon must not have transparency
        img = img.convert('RGB')
    img.save(path)
    print('wrote', path, img.size)


# Expo source images (used by "expo prebuild" if android/ is ever regenerated).
save(render(1024, BLUE), 'assets/icon.png', rgb=True)
save(render(512, glyph_scale=ADAPTIVE_SCALE), 'assets/android-icon-foreground.png')
save(render(512, BLUE, glyph_scale=0), 'assets/android-icon-background.png')
save(render(432, glyph_scale=ADAPTIVE_SCALE, mono=True), 'assets/android-icon-monochrome.png')
save(splash(1024), 'assets/splash-icon.png')
save(render(48, BLUE, 'rounded'), 'assets/favicon.png')

# Android resources, per screen density.
DENSITIES = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}
if os.path.isdir(RES):
    for name, k in DENSITIES.items():
        legacy, layer, logo = int(48 * k), int(108 * k), int(288 * k)
        folder = f'{RES}/mipmap-{name}'
        save(render(legacy, BLUE, 'rounded'), f'{folder}/ic_launcher.webp')
        save(render(legacy, BLUE, 'circle'), f'{folder}/ic_launcher_round.webp')
        save(render(layer, glyph_scale=ADAPTIVE_SCALE), f'{folder}/ic_launcher_foreground.webp')
        save(render(layer, BLUE, glyph_scale=0), f'{folder}/ic_launcher_background.webp')
        save(render(layer, glyph_scale=ADAPTIVE_SCALE, mono=True), f'{folder}/ic_launcher_monochrome.webp')
        save(splash(logo), f'{RES}/drawable-{name}/splashscreen_logo.png')
