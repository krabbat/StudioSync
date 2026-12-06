from django.db import migrations


class Migration(migrations.Migration):
    dependencies = [("lessons", "0022_teaching_concept_demo")]
    operations = [migrations.DeleteModel(name="TeachingConceptDemo")]
