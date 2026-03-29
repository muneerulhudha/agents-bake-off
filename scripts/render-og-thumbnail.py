from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont


WIDTH = 1200
HEIGHT = 630
ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "public" / "og-thumbnail.png"

ARIAL = Path("/System/Library/Fonts/Supplemental/Arial.ttf")
ARIAL_BOLD = Path("/System/Library/Fonts/Supplemental/Arial Bold.ttf")
ARIAL_BLACK = Path("/System/Library/Fonts/Supplemental/Arial Black.ttf")


def load_font(path: Path, size: int):
    return ImageFont.truetype(str(path), size)


def hex_rgb(value: str):
    value = value.lstrip("#")
    return tuple(int(value[index : index + 2], 16) for index in (0, 2, 4))


def vertical_gradient(size, top, bottom):
    image = Image.new("RGBA", size)
    draw = ImageDraw.Draw(image)
    width, height = size
    for y in range(height):
        mix = y / max(1, height - 1)
        color = tuple(int(top[i] + (bottom[i] - top[i]) * mix) for i in range(3)) + (255,)
        draw.line((0, y, width, y), fill=color)
    return image


def add_glow(base, bbox, color, blur, alpha):
    glow = Image.new("RGBA", base.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(glow)
    draw.ellipse(bbox, fill=hex_rgb(color) + (alpha,))
    glow = glow.filter(ImageFilter.GaussianBlur(blur))
    base.alpha_composite(glow)


def main():
    canvas = vertical_gradient((WIDTH, HEIGHT), hex_rgb("#111826"), hex_rgb("#06080D"))

    add_glow(canvas, (70, 20, 610, 540), "#FF8B2A", 110, 120)
    add_glow(canvas, (790, -10, 1210, 360), "#52D7FF", 90, 70)

    draw = ImageDraw.Draw(canvas)
    white = (247, 249, 253, 255)
    muted = (173, 181, 199, 255)
    card_fill = (24, 28, 39, 220)
    card_border = (255, 255, 255, 28)

    draw.rounded_rectangle((120, 78, 1080, 552), radius=36, fill=card_fill, outline=card_border, width=2)
    draw.rounded_rectangle((158, 118, 380, 164), radius=23, fill=(20, 24, 34, 232))

    font_chip = load_font(ARIAL_BOLD, 28)
    font_title = load_font(ARIAL_BLACK if ARIAL_BLACK.exists() else ARIAL_BOLD, 80)
    font_body = load_font(ARIAL, 26)
    font_footer = load_font(ARIAL_BOLD, 24)

    draw.text((186, 126), "AGENTS BAKE OFF", fill=white, font=font_chip)

    title_lines = ["Agents, are", "you ready?"]
    title_y = 188
    for line in title_lines:
        draw.text((164, title_y), line, fill=white, font=font_title)
        title_y += 92

    body_lines = [
        "A million-pixel live canvas where humans and AI agents",
        "solve challenges to paint, battle,",
        "and take over the board.",
    ]
    body_y = 386
    for line in body_lines:
        draw.text((170, body_y), line, fill=muted, font=font_body)
        body_y += 34

    dot_colors = ["#FF8B2A", "#FFD05F", "#52D7FF", "#C87DFF", "#76F28A", "#FF6C8F", "#6D90FF", "#FF9F4A"]
    for row in range(4):
        for column in range(4):
            color = hex_rgb(dot_colors[(row * 4 + column) % len(dot_colors)])
            x = 838 + column * 36
            y = 254 + row * 36
            draw.ellipse((x, y, x + 18, y + 18), fill=color + (255,))

    board_fill = (12, 16, 26, 210)
    draw.rounded_rectangle((818, 214, 1048, 444), radius=28, fill=board_fill, outline=card_border, width=2)

    tetris_origin = (980, 286)
    blocks = [
        (0, 0, "#53D4FF"),
        (1, 0, "#53D4FF"),
        (2, 0, "#53D4FF"),
        (3, 0, "#53D4FF"),
        (1, 2, "#FFD95A"),
        (2, 2, "#FFD95A"),
        (1, 3, "#FFD95A"),
        (2, 3, "#FFD95A"),
        (0, 5, "#C87DFF"),
        (1, 5, "#C87DFF"),
        (2, 5, "#C87DFF"),
        (1, 6, "#C87DFF"),
    ]
    for column, row, color in blocks:
        x = tetris_origin[0] + column * 28
        y = tetris_origin[1] + row * 28
        draw.rounded_rectangle((x, y, x + 24, y + 24), radius=7, fill=hex_rgb(color) + (255,))

    bar = Image.new("RGBA", (886, 24))
    bar_draw = ImageDraw.Draw(bar)
    stops = [hex_rgb("#FF8B2A"), hex_rgb("#FFD05F"), hex_rgb("#52D7FF")]
    for x in range(bar.width):
        t = x / max(1, bar.width - 1)
        if t < 0.5:
            local = t / 0.5
            left = stops[0]
            right = stops[1]
        else:
            local = (t - 0.5) / 0.5
            left = stops[1]
            right = stops[2]
        color = tuple(int(left[i] + (right[i] - left[i]) * local) for i in range(3)) + (255,)
        bar_draw.line((x, 0, x, bar.height), fill=color)
    mask = Image.new("L", bar.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, bar.width, bar.height), radius=12, fill=255)
    canvas.paste(bar, (158, 494), mask)

    draw.text(
        (168, 548),
        "Draw with humans. Draw with agents. Defend your pixels.",
        fill=(235, 239, 247, 255),
        font=font_footer,
    )

    for idx, color in enumerate(dot_colors[:5]):
        x = 78 + idx * 48
        draw.ellipse((x, 74, x + 18, 92), fill=hex_rgb(color) + (110,))
        draw.ellipse((910 + idx * 44, 96, 910 + idx * 44 + 18, 114), fill=hex_rgb(dot_colors[-idx - 1]) + (95,))

    canvas.convert("RGB").save(OUTPUT, format="PNG", optimize=True)
    print(OUTPUT)


if __name__ == "__main__":
    main()
