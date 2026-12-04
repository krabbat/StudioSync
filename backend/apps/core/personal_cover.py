"""Decode and re-encode private pupil covers; do not retain original metadata."""
from io import BytesIO

from django.core.files.base import ContentFile
from PIL import Image, ImageOps, UnidentifiedImageError
from rest_framework.exceptions import ValidationError


def normalize_cover(upload):
    if upload is None or upload.size > 20 * 1024 * 1024:
        raise ValidationError({"cover_image": "Select an image up to 20 MB."})
    try:
        upload.seek(0)
        with Image.open(upload) as source:
            if source.format not in {"JPEG", "PNG", "WEBP", "GIF"} or source.width * source.height > 40_000_000:
                raise ValueError("Unsupported image")
            source.seek(0)
            image = ImageOps.exif_transpose(source)
            image.thumbnail((2400, 1600), Image.Resampling.LANCZOS)
            rgb = Image.new("RGB", image.size, "#222c3b")
            rgba = image.convert("RGBA")
            rgb.paste(rgba, mask=rgba.getchannel("A"))
            output = BytesIO()
            rgb.save(output, format="JPEG", quality=88, optimize=True)
        return ContentFile(output.getvalue(), name="cover.jpg")
    except (UnidentifiedImageError, OSError, ValueError, SyntaxError, Image.DecompressionBombError) as exc:
        raise ValidationError({"cover_image": "Invalid or unsupported image."}) from exc
