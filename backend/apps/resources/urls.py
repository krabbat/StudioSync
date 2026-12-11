from django.urls import include, path

from config.routers import OptionalSlashRouter

from .link_library import StorageView, StorageTestView, LibraryView, CategoryView, CategoryDetailView, ScanView, PlaybackView, VideoThumbnailView, EntryDetailView
from .youtube_import import PlaylistPreviewView, PlaylistImportView, YoutubeMetadataView
from .views import PublicResourceViewSet, ResourceFolderViewSet, ResourceViewSet

router = OptionalSlashRouter()
router.register(r"library", ResourceViewSet, basename="resource")
router.register(r"folders", ResourceFolderViewSet, basename="resource-folder")
router.register(r"public", PublicResourceViewSet, basename="public-resource")

urlpatterns = [
    path("link-library/", LibraryView.as_view()),
    path("link-library/categories/", CategoryView.as_view()),
    path("link-library/categories/<uuid:pk>/", CategoryDetailView.as_view()),
    path("link-library/storage/", StorageView.as_view()),
    path("link-library/storage/test/", StorageTestView.as_view()),
    path("link-library/scan/", ScanView.as_view()),
    path("link-library/youtube/preview/", PlaylistPreviewView.as_view()),
    path("link-library/youtube/import/", PlaylistImportView.as_view()),
    path("link-library/youtube/metadata/", YoutubeMetadataView.as_view()),
    path("link-library/playback/", PlaybackView.as_view()),
    path("link-library/<uuid:pk>/thumbnail/", VideoThumbnailView.as_view()),
    path("link-library/<uuid:pk>/", EntryDetailView.as_view()),
    path("", include(router.urls)),
]
