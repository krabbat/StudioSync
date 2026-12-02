from collections import Counter

from django.core.management.base import BaseCommand

from apps.resources.models import Resource
from apps.resources.thumbnails import supported, warm_resource_thumbnail


class Command(BaseCommand):
    help = "Generate persistent thumbnails for existing materials (bounded cache)."

    def add_arguments(self, parser):
        parser.add_argument("--limit", type=int, default=0, help="Maximum eligible resources; 0 = all.")

    def handle(self, *args, **options):
        counts = Counter()
        limit = options["limit"]
        for material in Resource.objects.exclude(file="").exclude(file=None).order_by("created_at").iterator(chunk_size=100):
            if not supported(material):
                continue
            if limit > 0 and sum(counts.values()) >= limit:
                break
            result = warm_resource_thumbnail(material.pk)
            counts[result] += 1
            if sum(counts.values()) % 25 == 0:
                self.stdout.write(str(dict(counts)))
        self.stdout.write(self.style.SUCCESS(str(dict(counts))))
