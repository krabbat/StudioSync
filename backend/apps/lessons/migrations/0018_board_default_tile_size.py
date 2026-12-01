from django.db import migrations, models


def resize_standard_tiles(apps, schema_editor):
    category = apps.get_model("lessons", "LessonBoardCategory")
    # Old built-in 1x1 categories use the previous default. Keep other sizes
    # and custom categories untouched.
    category.objects.using(schema_editor.connection.alias).filter(
        width=1, height=1, retired=False
    ).exclude(key="").update(width=2, height=2)


class Migration(migrations.Migration):
    dependencies = [("lessons", "0017_lesson_board")]

    operations = [
        migrations.AlterField(
            model_name="lessonboardcategory",
            name="width",
            field=models.PositiveSmallIntegerField(default=2),
        ),
        migrations.AlterField(
            model_name="lessonboardcategory",
            name="height",
            field=models.PositiveSmallIntegerField(default=2),
        ),
        # Do not overwrite users' later layout choices when rolling back.
        migrations.RunPython(resize_standard_tiles, migrations.RunPython.noop),
    ]
