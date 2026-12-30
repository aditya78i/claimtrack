"""Image handling, local OCR, and private receipt persistence."""

import os
import re
import subprocess
from datetime import datetime
from decimal import Decimal
from functools import lru_cache
from io import BytesIO
from uuid import uuid4

import boto3
from fastapi import HTTPException, UploadFile
from PIL import Image, ImageOps, UnidentifiedImageError

from .db import DATA

LIMIT = 6 * 1024 * 1024
BUCKET = os.getenv("S3_BUCKET", "")
FOLDER = DATA / "receipts"


@lru_cache
def s3():
    return boto3.client("s3", region_name=os.getenv("AWS_REGION", "ap-south-1"))


def save(image: bytes) -> str:
    key = f"{uuid4().hex}.jpg"
    if BUCKET:
        s3().put_object(
            Bucket=BUCKET,
            Key=key,
            Body=image,
            ContentType="image/jpeg",
            ServerSideEncryption="AES256",
        )
    else:
        FOLDER.mkdir(parents=True, exist_ok=True)
        (FOLDER / key).write_bytes(image)
    return key


def read(key):
    if BUCKET:
        return s3().get_object(Bucket=BUCKET, Key=key)["Body"].read()
    return (FOLDER / key).read_bytes()


def remove(key):
    if BUCKET:
        s3().delete_object(Bucket=BUCKET, Key=key)
    else:
        (FOLDER / key).unlink(missing_ok=True)


def normalize(file: UploadFile) -> bytes:
    data = file.file.read(LIMIT + 1)
    if len(data) > LIMIT:
        raise HTTPException(413, "Choose an image smaller than 6 MB.")
    try:
        with Image.open(BytesIO(data), formats=["JPEG", "PNG", "WEBP"]) as im:
            if im.width * im.height > 20_000_000:
                raise HTTPException(413, "Choose a photo up to 20 megapixels.")
            rgb = ImageOps.exif_transpose(im).convert("RGB")
            rgb.thumbnail((2200, 2200))
            output = BytesIO()
            rgb.save(output, format="JPEG", quality=91)
            return output.getvalue()
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
        raise HTTPException(422, "Upload a valid JPEG, PNG or WebP receipt.")


def parse(text: str):
    lines = [s.strip() for s in text.splitlines() if s.strip()]
    merchant = next(
        (
            s
            for s in lines
            if re.search("[a-zA-Z]{3}", s)
            and not re.match(r"^(tax invoice|receipt|invoice|date|total)\b", s, re.I)
        ),
        "",
    )
    amount = spent = None
    for line in lines:
        m = re.search(
            r"\b(?:grand total|total(?: amount)?|amount due|net payable|amount paid)\b"
            r"[^0-9]{0,12}([\d,]+(?:\.\d{1,2})?)",
            line,
            re.I,
        )
        if m and not re.search(r"sub\s*total", line, re.I):
            raw = m[1].replace(",", "")
            if raw and len(raw) < 12 and raw[0].isdigit():
                value = int(Decimal(raw) * 100)
                if 0 < value <= 100000000:
                    amount = value
        d = re.search(
            r"\b(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{4})\b", line
        )
        if d:
            for fmt in ("%Y-%m-%d", "%d-%m-%Y"):
                try:
                    spent = (
                        datetime.strptime(d[1].replace("/", "-"), fmt)
                        .date()
                        .isoformat()
                    )
                    break
                except ValueError:
                    pass
    return {"merchant": merchant[:100], "amount_paise": amount, "spent_on": spent}


def scan(image):
    try:
        result = subprocess.run(
            ["tesseract", "stdin", "stdout", "-l", "eng", "--psm", "6"],
            input=image,
            capture_output=True,
            timeout=15,
            check=True,
        )
        return parse(result.stdout.decode("utf8", errors="replace"))
    except (FileNotFoundError, subprocess.SubprocessError):
        raise HTTPException(503, "Scan unavailable. Enter the details manually.")
