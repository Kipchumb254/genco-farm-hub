from django_redis.compressors.zlib import ZlibCompressor


class PayloadCompressor(ZlibCompressor):
    min_length = 1024
