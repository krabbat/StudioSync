from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("core", "0037_student_mail_access")]
    operations = [
        migrations.AddField(
            model_name="user",
            name="personal_studio_cover",
            field=models.FileField(blank=True, default="", upload_to="personal_studio_covers/"),
            preserve_default=False,
        ),
    ]
