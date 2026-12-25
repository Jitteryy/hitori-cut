import http.client
import http.server
import struct
import threading
import unittest
from unittest.mock import patch

import kuaishou_frames as k

SPS, PPS = b'\x67sps', b'\x68pps'


def box(kind, *parts):
    body = b''.join(parts)
    return struct.pack('>I4s', len(body) + 8, kind) + body


def rows(layout, *values):
    return struct.pack('>II', 0, len(values)) + b''.join(struct.pack('>' + layout, *value) for value in values)


def movie(samples, keys, index_first=True, seconds=2):
    """A minimal H.264 file: one sample every `seconds`, two samples in each chunk."""
    media = [struct.pack('>I', len(data)) + data for data in samples]

    def index(start):
        offsets, position = [], start
        for i, data in enumerate(media):
            if i % 2 == 0:
                offsets.append((position,))
            position += len(data)
        avc = bytes([1, 100, 0, 31, 255, 225]) + struct.pack('>H', len(SPS)) + SPS + b'\1' + struct.pack('>H', len(PPS)) + PPS
        entry = box(b'avc1', bytes(24), struct.pack('>HH', 1280, 720), bytes(50), box(b'avcC', avc))
        runs = [(1, 2, 1)] + ([(len(offsets), 1, 1)] if len(media) % 2 else [])
        tables = box(b'stbl', box(b'stsd', struct.pack('>II', 0, 1), entry), box(b'stts', rows('II', (len(media), seconds * 90))),
                     box(b'stss', rows('I', *((key + 1,) for key in keys))), box(b'stsc', rows('III', *runs)),
                     box(b'stsz', struct.pack('>III', 0, 0, len(media)), *(struct.pack('>I', len(data)) for data in media)),
                     box(b'stco', rows('I', *offsets)))
        track = box(b'trak', box(b'mdia', box(b'mdhd', bytes(12), struct.pack('>I', 90), bytes(8)),
                                 box(b'hdlr', bytes(8), b'vide', bytes(12)), box(b'minf', tables)))
        sound = box(b'trak', box(b'mdia', box(b'mdhd', bytes(24)), box(b'hdlr', bytes(8), b'soun', bytes(12))))
        return box(b'moov', sound, track)
    head = box(b'ftyp', b'isom', bytes(4))
    if index_first:
        size = len(index(0))
        return head + index(len(head) + size + 8) + box(b'mdat', *media)
    return head + box(b'mdat', *media) + index(len(head) + 8)


def serve(data, log=None):
    def read(self, start, length):
        self.size = len(data)
        if log is not None:
            log.append((start, length))
        return data[start:start + length]
    return patch.object(k.Reader, 'read', read)


class Host:
    """A server on this machine that knows ranges. The answers with a number in `broken` end in the middle, like a lost connection."""

    def __init__(self, data, broken=()):
        self.asked = asked = []

        class Handler(http.server.BaseHTTPRequestHandler):
            protocol_version = 'HTTP/1.1'

            def do_GET(self):
                first, last = map(int, self.headers['Range'].removeprefix('bytes=').split('-'))
                part = data[first:last + 1]
                asked.append((first, last + 1 - first))
                self.send_response(206)
                self.send_header('Content-Range', f'bytes {first}-{first + len(part) - 1}/{len(data)}')
                self.send_header('Content-Length', str(len(part)))
                self.end_headers()
                self.close_connection = len(asked) in broken
                self.wfile.write(part[:len(part) // 2] if self.close_connection else part)

            def log_message(self, *_):
                pass
        self.server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        self.url = f'https://127.0.0.1:{self.server.server_port}/a.mp4'
        self.plain = patch.object(k.http.client, 'HTTPSConnection', http.client.HTTPConnection)

    def __enter__(self):
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.plain.start()
        return self

    def __exit__(self, *_):
        self.plain.stop()
        self.server.shutdown()
        self.server.server_close()


class FramesTests(unittest.TestCase):
    samples = [b'\x65frame%02d' % i * 3 for i in range(21)]

    def test_reads_only_key_frames_across_the_whole_clip(self):
        for index_first in (True, False):
            log = []
            with serve(movie(self.samples, range(0, 21, 3), index_first), log):
                codec, stream, times, duration, ratio = k.key_frames('https://cdn.test/a.mp4', 5)
            self.assertEqual((codec, duration, ratio), ('h264', 42, 16 / 9))
            # The key frames (every 6 s) closest to 5.2, 13.1, 21, 28.9 and 36.8 s.
            self.assertEqual(times, [6, 12, 18, 30, 36])
            expected = b''.join(k.START + unit for time in times for unit in (SPS, PPS, self.samples[int(time) // 2]))
            self.assertEqual(stream, expected)
            self.assertLessEqual(sum(size for _, size in log[1:]), k.HEAD + 5 * 40)

    def test_second_look_skips_frames_already_seen(self):
        with serve(movie(self.samples, range(21))):
            first = k.key_frames('https://cdn.test/a.mp4', 6)[2]
            more = k.key_frames('https://cdn.test/a.mp4', 12, tuple(first))[2]
        self.assertTrue(more)
        self.assertFalse(set(first) & set(more))

    def test_index_beyond_the_first_read_is_requested_separately(self):
        long = [b'\x65' + bytes(k.HEAD // 8)] * 16
        with serve(movie(long, [0, 8], index_first=False)):
            self.assertEqual(k.key_frames('https://cdn.test/a.mp4', 4)[2], [0, 16])

    def test_rejects_files_that_lie_about_their_size(self):
        good = movie(self.samples, [0])
        for data in (b'<html>' + bytes(64), good[:60], good.replace(b'moov', b'free'),
                     good.replace(struct.pack('>III', 0, 0, 21), struct.pack('>III', 0, 0, 70000)),
                     good.replace(struct.pack('>III', 0, 0, 21), struct.pack('>III', 0, 0, 900)),
                     good.replace(b'avcC', b'xxxx'), good.replace(struct.pack('>HH', 1280, 720), bytes(4))):
            with serve(data), self.assertRaises((ValueError, struct.error, IndexError, StopIteration)):
                k.key_frames('https://cdn.test/a.mp4', 4)

    def test_an_answer_that_broke_off_is_asked_for_again(self):
        data = bytes(range(256)) * 40
        with Host(data, broken={1}) as host:
            reader = k.Reader(host.url)
            self.assertEqual(reader.read(256, 5000), data[256:5256])
            self.assertEqual(reader.read(9000, 5000), data[9000:], 'the end of the file is not a broken answer')
            reader.close()
        self.assertEqual(host.asked, [(256, 5000), (256, 5000), (9000, 5000)])
        with Host(data, broken={1, 2}) as host, self.assertRaises(http.client.HTTPException):
            k.Reader(host.url).read(256, 5000)

    def test_a_lost_connection_shifts_no_frame(self):
        # The first answer brings the index, the third one the second frame.
        film = movie(self.samples, range(0, 21, 3))
        with Host(film) as host:
            whole = k.key_frames(host.url, 5)
        with Host(film, broken={3}) as host:
            self.assertEqual(k.key_frames(host.url, 5), whole)

    def test_the_second_look_at_a_sharp_clip_takes_as_many_frames_as_fit(self):
        # Forty key frames of half a megabyte, one every two seconds.
        film = movie([b'\x65' + bytes([i]) * 500_000 for i in range(40)], range(40))
        with Host(film) as host:
            first = k.key_frames(host.url, 12)[2]
            asked = len(host.asked)
            more = k.key_frames(host.url, 24, tuple(first))[2]
        self.assertLessEqual(sum(size for _, size in host.asked[asked:]), k.CLIP_LIMIT)
        self.assertEqual((len(first), len(more), set(first) & set(more)), (12, 16, set()))
        seen = sorted([*first, *more])
        self.assertTrue(seen[0] < 6 and seen[-1] > 74 and max(b - a for a, b in zip(seen, seen[1:])) <= 6, seen)

    def test_byte_budget_is_enforced_before_a_request(self):
        reader = k.Reader('https://cdn.test/a.mp4', limit=100)
        with self.assertRaisesRegex(ValueError, 'byte budget'):
            reader.read(0, 101)


if __name__ == '__main__':
    unittest.main()
