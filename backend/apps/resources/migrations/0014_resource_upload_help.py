from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("resources", "0013_material_pdf_marks")]

    operations = [
        migrations.AlterField(
            model_name="resource",
            name="file",
            field=models.FileField(
                upload_to="resources/%Y/%m/",
                null=True,
                blank=True,
                help_text="Upload files (up to 50 MB per file)",
            ),
        ),
    ]
