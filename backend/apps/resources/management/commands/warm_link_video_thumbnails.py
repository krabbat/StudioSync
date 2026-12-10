from collections import Counter

from django.core.management.base import BaseCommand

from apps.resources.link_video_thumbnails import warm_video_thumbnail
from apps.resources.models import LinkLibraryEntry


class Command(BaseCommand):
    help = "Generate protected thumbnails for already imported link-library videos."

    def add_arguments(self, parser):
        parser.add_argument("--limit", type=int, default=0)

    def handle(self, *args, **options):
        counts = Counter()
        for entry in LinkLibraryEntry.objects.filter(kind="video").order_by("created_at").iterator(chunk_size=100):
            if options["limit"] and sum(counts.values()) >= options["limit"]:
                break
            result = warm_video_thumbnail(entry.pk)
            counts[result] += 1
            self.stdout.write(f"{entry.pk}: {result}")
        self.stdout.write(str(dict(counts)))
