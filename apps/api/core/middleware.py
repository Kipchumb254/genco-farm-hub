from django.middleware.gzip import GZipMiddleware


class ApiGZipMiddleware(GZipMiddleware):
    def process_response(self, request, response):
        if not response.streaming and len(response.content) < 500:
            return response
        return super().process_response(request, response)
