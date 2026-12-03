from django.middleware.gzip import GZipMiddleware
from django.conf import settings


class ApiGZipMiddleware(GZipMiddleware):
    def process_response(self, request, response):
        if not response.streaming and len(response.content) < 500:
            return response
        return super().process_response(request, response)


class ProductionSecurityHeadersMiddleware:
    """Add browser protections enabled only by the production settings module."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        response.headers.setdefault(
            "Content-Security-Policy", settings.CONTENT_SECURITY_POLICY
        )
        response.headers.setdefault("Permissions-Policy", settings.PERMISSIONS_POLICY)
        response.headers.setdefault("Cross-Origin-Resource-Policy", "same-origin")
        response.headers.setdefault("X-Permitted-Cross-Domain-Policies", "none")
        return response
