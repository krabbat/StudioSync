from django.utils import timezone
from rest_framework import serializers

from .models import Notification
from .presentation import notification_text, recipient_language, time_ago


class NotificationSerializer(serializers.ModelSerializer):
    time_ago = serializers.SerializerMethodField()
    localized = serializers.SerializerMethodField()

    class Meta:
        model = Notification
        fields = [
            "id", "notification_type", "title", "message", "link", "read",
            "read_at", "created_at", "time_ago", "localized", "related_lesson_id",
            "related_student_id", "related_message_id", "related_document_id",
        ]
        read_only_fields = ["id", "created_at", "time_ago", "localized"]

    def get_time_ago(self, obj):
        return time_ago(obj.created_at, timezone.now(), recipient_language(obj.user))

    def get_localized(self, obj):
        now = timezone.now()
        result = {}
        for language in ("de", "en"):
            title, message = notification_text(obj.notification_type, obj.title, obj.message, language)
            result[language] = {
                "title": title, "message": message,
                "time_ago": time_ago(obj.created_at, now, language),
            }
        return result

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data.update(data["localized"][recipient_language(instance.user)])
        return data
