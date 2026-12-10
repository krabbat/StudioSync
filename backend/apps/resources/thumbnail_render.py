"""Bounded subprocess for rendering untrusted material files.

Invoked with an isolated environment, without application credentials.
No Django settings, database access or external document references are needed.
"""
import resource
import subprocess
import sys
import warnings
from pathlib import Path

from PIL import Image, ImageOps

MAX_EDGE = 2048


def main():
    source, output, suffix = sys.argv[1:]
    # Linux/Alpine production containers; inherited by Poppler.
    resource.setrlimit(resource.RLIMIT_AS, (768 * 1024**2, 768 * 1024**2))
    resource.setrlimit(resource.RLIMIT_CPU, (15, 17))
    resource.setrlimit(resource.RLIMIT_FSIZE, (24 * 1024**2, 24 * 1024**2))
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    if suffix in (".mp4", ".m4v", ".mov", ".webm"):
        # Local files only: a hostile container cannot fetch remote resources.
        # Limit the decoder to video frames and bounded output dimensions.
        for offset in ("1", "0"):
            try:
                subprocess.run([
                    "ffmpeg", "-nostdin", "-v", "error", "-y",
                    "-protocol_whitelist", "file,pipe", "-format_whitelist", "mov,matroska,webm",
                    "-threads", "1", "-ss", offset, "-i", source,
                    "-map", "0:v:0", "-an", "-sn", "-dn", "-frames:v", "1",
                    "-filter_threads", "1", "-vf", "scale=480:480:force_original_aspect_ratio=decrease:force_divisible_by=2",
                    "-threads", "1", "-c:v", "png", "-f", "image2", output,
                ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=9)
                if Path(output).is_file() and Path(output).stat().st_size > 0:
                    return
            except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
                Path(output).unlink(missing_ok=True)
        raise ValueError("No decodable video frame")
    if suffix == ".pdf":
        subprocess.run(
            ["pdftoppm", "-f", "1", "-l", "1", "-singlefile", "-scale-to",
             str(MAX_EDGE), "-png", source, str(Path(output).with_suffix(""))],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            timeout=18,
        )
        return
    Image.MAX_IMAGE_PIXELS = 40_000_000
    with warnings.catch_warnings():
        warnings.simplefilter("error", Image.DecompressionBombWarning)
        with Image.open(source, formats=["PNG", "JPEG", "GIF", "WEBP", "BMP", "AVIF"]) as image:
            image = ImageOps.exif_transpose(image)
            image.thumbnail((MAX_EDGE, MAX_EDGE), Image.Resampling.LANCZOS)
            if image.mode in ("RGBA", "LA") or "transparency" in image.info:
                result = image.convert("RGBA")
            else:
                result = image.convert("RGB")
            result.save(output, format="PNG", optimize=False)


if __name__ == "__main__":
    main()
