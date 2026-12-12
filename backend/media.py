"""Prepare the gravestone photographs and upload them to Cloudinary.

This script walks the fieldwork photo folders (ocr_pipeline/data/<Section>/
Row <n>/Stone <m>/<photo>), shrinks each photo so its longer side is at most
2,048 pixels, which keeps it within Cloudinary's upload limits, uploads it,
and writes `photos_manifest.csv`, the photo manifest that `import.py --photos`
loads. It runs offline, never from the API.

Its packages are not part of the web service: install them with
`pip install -r requirements-media.txt`, then run it from `backend/` with
`python media.py`. CLOUDINARY_URL (cloudinary://<key>:<secret>@<cloud name>)
comes from the environment or from `backend/.env`.
"""
import argparse
import csv
import io
import os
import re
from pathlib import Path
from urllib.parse import urlparse

import cloudinary
import cloudinary.uploader
import pillow_heif
from dotenv import load_dotenv
from PIL import Image, ImageOps

# About 480 of the photos are HEIC/HEIF rather than JPEG; this teaches Pillow
# to open them.
pillow_heif.register_heif_opener()

# ═════════════════════════════════════════════════════════════════════════════
# SETTINGS
# ═════════════════════════════════════════════════════════════════════════════
BACKEND_DIR      = Path(__file__).resolve().parent
ENV_FILE         = BACKEND_DIR / ".env"          # CLOUDINARY_URL=…; never committed
DEFAULT_DATA_DIR = BACKEND_DIR.parent / "ocr_pipeline" / "data"
OUTPUT_CSV       = BACKEND_DIR / "photos_manifest.csv"
CLOUDINARY_DIR   = "gauchos_judios"              # Cloudinary folder every photo goes in
MAX_DIMENSION    = 2048                          # pixels, along the longer side
JPEG_QUALITY     = 85                            # quality of the uploaded JPEG copies
PHOTO_SUFFIXES   = {".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif"}
CSV_COLUMNS      = ["section", "row", "stone", "kind", "public_id",
                    "width", "height", "sort_order"]   # what import.py --photos reads


# ═════════════════════════════════════════════════════════════════════════════
# CLOUDINARY UPLOAD AND IMAGE PROCESSING
# ═════════════════════════════════════════════════════════════════════════════
def configure_cloudinary() -> None:
    """Configure the Cloudinary SDK from CLOUDINARY_URL.

    The variable comes from the environment, or from `backend/.env` when the
    environment does not set it.

    Raises:
        ValueError: CLOUDINARY_URL is set nowhere.
    """
    load_dotenv(ENV_FILE)
    url = os.environ.get("CLOUDINARY_URL")
    if not url:
        raise ValueError("CLOUDINARY_URL is not set in the environment or in backend/.env")
    # cloudinary://<api key>:<api secret>@<cloud name>
    parts = urlparse(url)
    cloudinary.config(cloud_name=parts.hostname, api_key=parts.username,
                      api_secret=parts.password, secure=True)


def process_image(image_path: Path) -> io.BytesIO:
    """Return a photo as a JPEG at most MAX_DIMENSION pixels on its longer side.

    The photo is first turned upright from its EXIF orientation, and the JPEG
    is written to memory, so no temporary file is left on disk.

    Args:
        image_path: the photo on disk, in any format of PHOTO_SUFFIXES.

    Returns:
        A buffer holding the JPEG, positioned at its start.
    """
    with Image.open(image_path) as original:
        image = ImageOps.exif_transpose(original)
        # JPEG has no transparency, so an image with an alpha channel or a
        # palette is converted to plain RGB first.
        if image.mode in ("RGBA", "P"):
            image = image.convert("RGB")
        if max(image.size) > MAX_DIMENSION:
            # thumbnail() shrinks in place and keeps the aspect ratio
            image.thumbnail((MAX_DIMENSION, MAX_DIMENSION), Image.Resampling.LANCZOS)
        buffer = io.BytesIO()
        image.save(buffer, format="JPEG", quality=JPEG_QUALITY)
    buffer.seek(0)
    return buffer


def upload_to_cloudinary(image_path: Path, public_id: str) -> dict:
    """Shrink one photo and upload it to Cloudinary.

    Args:
        image_path: the photo on disk.
        public_id: the name Cloudinary stores it under, inside CLOUDINARY_DIR;
            the same photo always gets the same name, so an upload again
            replaces the earlier copy.

    Returns:
        Cloudinary's answer, which holds the full public ID (folder included)
        and the uploaded copy's width and height.
    """
    return cloudinary.uploader.upload(process_image(image_path), public_id=public_id,
                                      folder=CLOUDINARY_DIR, overwrite=True)


# ═════════════════════════════════════════════════════════════════════════════
# FOLDER TRAVERSAL AND MANIFEST
# ═════════════════════════════════════════════════════════════════════════════
def extract_location(section_name: str, row_name: str, stone_name: str) -> dict:
    """Turn a photo's folder names into the section, row and stone import.py reads.

    Args:
        section_name: the section folder, e.g. "Women".
        row_name: the row folder, e.g. "Row 12" or "Row MISC2".
        stone_name: the stone folder, e.g. "Stone 4".

    Returns:
        {"section": "women", "row": "12", "stone": "4"}, for example.
    """
    return {"section": section_name.lower(),
            "row": row_name.replace("Row", "").strip(),
            "stone": re.sub(r"[^\d]", "", stone_name)}


def natural_sort_key(name: str) -> list:
    """Return a key that sorts names with numbers in numeric order.

    Args:
        name: a folder name, e.g. "Stone 10".

    Returns:
        The name split into text and numbers, so that "Stone 2" sorts before
        "Stone 10".
    """
    return [int(part) if part.isdigit() else part.lower()
            for part in re.split(r"(\d+)", name)]


def subfolders(folder: Path) -> list[Path]:
    """Return a folder's subfolders in natural order (see natural_sort_key).

    Args:
        folder: the folder to list.

    Returns:
        Its subfolders, sorted by name with numbers in numeric order.
    """
    return sorted((path for path in folder.iterdir() if path.is_dir()),
                  key=lambda path: natural_sort_key(path.name))


def stone_photos(stone_dir: Path) -> list[Path]:
    """Return the photos in a stone's folder, sorted by file name.

    Args:
        stone_dir: the folder of one stone.

    Returns:
        Its files whose suffix is in PHOTO_SUFFIXES; their order is the
        photos' display order (sort_order).
    """
    return sorted(path for path in stone_dir.iterdir()
                  if path.is_file() and path.suffix.lower() in PHOTO_SUFFIXES)


def main_photo_index(photos: list[Path]) -> int:
    """Return the place of a stone's main photo among its photos.

    The main photo is the stone's thumbnail. It is the first photo named
    "front" (front, front2, …), or else the first photo, so that each stone
    has exactly one.

    Args:
        photos: the stone's photos, as stone_photos returns them.

    Returns:
        The index of the main photo in `photos`.
    """
    for index, photo in enumerate(photos):
        if "front" in photo.name.lower():
            return index
    return 0


def photo_public_id(location: dict, photo_path: Path) -> str:
    """Return the Cloudinary name of a photo, made from where it was taken.

    The file's suffix is part of the name, because some stones hold two files
    with the same name in different formats ("front.jpg" and "front.heic").

    Args:
        location: the photo's section, row and stone (see extract_location).
        photo_path: the photo on disk.

    Returns:
        A name such as "women_12_4_front_jpg".
    """
    stem = photo_path.stem.replace(" ", "_")
    suffix = photo_path.suffix.lower().lstrip(".")
    return f"{location['section']}_{location['row']}_{location['stone']}_{stem}_{suffix}"


def process_graves(data_dir: Path) -> list[dict]:
    """Upload every photo under `data_dir` and return the manifest's rows.

    Args:
        data_dir: the folder holding the section folders (Women, Children);
            a folder called "raw", where the download batches sit, is skipped.

    Returns:
        One row per photo, with the columns of CSV_COLUMNS.
    """
    manifest_rows = []
    sections = [folder for folder in subfolders(data_dir) if folder.name != "raw"]
    for section_dir in sections:
        for row_dir in subfolders(section_dir):
            for stone_dir in subfolders(row_dir):
                location = extract_location(section_dir.name, row_dir.name, stone_dir.name)
                photos = stone_photos(stone_dir)
                main_index = main_photo_index(photos)
                for sort_order, photo_path in enumerate(photos):
                    public_id = photo_public_id(location, photo_path)
                    print(f"Uploading {photo_path.name} as {public_id}…")
                    response = upload_to_cloudinary(photo_path, public_id)
                    manifest_rows.append({
                        **location,
                        "kind": "main" if sort_order == main_index else "other",
                        "public_id": response["public_id"],
                        "width": response["width"],
                        "height": response["height"],
                        "sort_order": sort_order})
    return manifest_rows


def main() -> None:
    """Read the command line, upload every photo and write the manifest."""
    parser = argparse.ArgumentParser(description="Upload the gravestone photos to Cloudinary.")
    parser.add_argument("--data-dir", type=Path, default=DEFAULT_DATA_DIR,
                        help="the folder holding the section folders")
    args = parser.parse_args()

    configure_cloudinary()
    print(f"Uploading the photos in {args.data_dir}…")
    manifest_rows = process_graves(args.data_dir)
    with OUTPUT_CSV.open("w", encoding="utf-8", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=CSV_COLUMNS)
        writer.writeheader()
        writer.writerows(manifest_rows)
    print(f"\nDone: {len(manifest_rows)} photos. The manifest is in {OUTPUT_CSV}.")
    print("Load it with: python import.py --photos photos_manifest.csv")


if __name__ == "__main__":
    main()
