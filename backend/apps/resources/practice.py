"""Validation for user-owned material practice state."""

from hashlib import sha256
from math import isfinite
from pathlib import PurePosixPath

from rest_framework import serializers


def material_file_version(resource):
    return sha256(resource.file.name.encode()).hexdigest() if resource.file else None


def is_material_format(resource, kind):
    if not resource.file:
        return False
    suffix = PurePosixPath(resource.file.name).suffix.lower()
    if kind == "pdf":
        return suffix == ".pdf" or resource.resource_type == "pdf"
    if kind == "score":
        return is_material_format(resource, "pdf") or suffix in {".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".bmp", ".heic", ".heif"}
    if kind != "audio":
        return False
    return suffix in {".mp3", ".wav", ".ogg", ".flac", ".aac", ".m4a", ".aiff", ".opus"} or resource.resource_type == "audio"


class FiniteFloat(serializers.FloatField):
    def to_internal_value(self, data):
        value = super().to_internal_value(data)
        if not isfinite(value):
            raise serializers.ValidationError("Expected a finite number.")
        return value


class PlaybackFields(serializers.Serializer):
    position = FiniteFloat(min_value=0, max_value=86400)


class PracticePairFields(serializers.Serializer):
    audio = serializers.UUIDField()


class MarkFields(serializers.Serializer):
    id = serializers.UUIDField()
    page = serializers.IntegerField(min_value=1, max_value=100000)
    kind = serializers.ChoiceField(choices=["pen", "marker", "text"])
    color = serializers.RegexField(r"\A#[0-9a-fA-F]{6}\Z")
    width = FiniteFloat(min_value=1, max_value=30)
    points = serializers.ListField(
        min_length=1, max_length=2500,
        child=serializers.ListField(
            min_length=2, max_length=2, child=FiniteFloat(min_value=0, max_value=1000),
        ),
    )
    text = serializers.CharField(required=False, max_length=200, allow_blank=False)

    def validate(self, attrs):
        if attrs["kind"] == "text" and not attrs.get("text"):
            raise serializers.ValidationError({"text": "Required for text marks."})
        return attrs


class MarkBatchFields(serializers.Serializer):
    version = serializers.RegexField(r"\A[a-f0-9]{64}\Z")
    upsert = MarkFields(many=True, max_length=128)
    remove = serializers.ListField(child=serializers.UUIDField(), max_length=128)

    def validate(self, attrs):
        updated = [mark["id"] for mark in attrs["upsert"]]
        removed = attrs["remove"]
        if len(set(updated + removed)) != len(updated) + len(removed):
            raise serializers.ValidationError("Each mark can be changed only once per request.")
        if sum(len(mark["points"]) for mark in attrs["upsert"]) > 16000:
            raise serializers.ValidationError("Too many points in one request.")
        return attrs
