"""Read the key frames of a public MP4 preview with a few small range requests.

A whole preview is 5-40 MB. Its key frames, spread over the full clip, are below 1.5 MB,
so one run can look at hundreds of clips instead of the first seconds of a few.
"""
import http.client
import struct
from urllib.parse import urlsplit

HEAD = 256 * 1024
INDEX_LIMIT = 16 * 1024 * 1024
FRAME_LIMIT = 1024 * 1024
CLIP_LIMIT = 8 * 1024 * 1024
# Forty minutes at 60 frames a second.
SAMPLE_LIMIT = 150000
START = b'\0\0\0\1'


class Reader:
    """Byte ranges of one HTTPS file over a single connection, with a hard budget."""

    def __init__(self, url, timeout=12, limit=CLIP_LIMIT):
        parts = urlsplit(url)
        self.host, self.path = parts.netloc, parts.path + ('?' + parts.query if parts.query else '')
        self.timeout, self.left = timeout, limit
        self.connection, self.size = None, None

    def close(self):
        if self.connection:
            self.connection.close()
            self.connection = None

    def read(self, start, length):
        self.left -= length
        if self.left < 0:
            raise ValueError('byte budget')
        for last in (False, True):
            try:
                self.connection = self.connection or http.client.HTTPSConnection(self.host, timeout=self.timeout)
                self.connection.request('GET', self.path, headers={
                    'Range': f'bytes={start}-{start + length - 1}', 'User-Agent': 'Mozilla/5.0'})
                response = self.connection.getresponse()
                if response.status != 206:
                    raise ValueError(f'status {response.status}')
                data = response.read(length + 1)
                self.size = int((response.getheader('Content-Range') or '/0').rsplit('/', 1)[1])
                if len(data) > length:
                    raise ValueError('range ignored')
                missing = min(length, self.size - start) - len(data)
                if missing > 0:
                    # http.client says nothing when the connection ends in the middle of an answer.
                    raise http.client.IncompleteRead(data, missing)
                return data
            except (http.client.HTTPException, OSError):
                # A kept-alive connection may be closed by the CDN between two requests.
                self.close()
                if last:
                    raise


def atoms(data, start=0, end=None):
    end = len(data) if end is None else end
    while start + 8 <= end:
        size, kind = struct.unpack_from('>I4s', data, start)
        head = 8
        if size == 1 and start + 16 <= end:
            size, head = struct.unpack_from('>Q', data, start + 8)[0], 16
        elif size == 0:
            size = end - start
        if size < head:
            return
        yield kind, start + head, min(end, start + size)
        start += size


def child(data, span, *path):
    for wanted in path:
        span = next(((a, b) for kind, a, b in atoms(data, *span) if kind == wanted), None)
        if span is None:
            raise ValueError('missing ' + wanted.decode())
    return span


def read_index(reader):
    """The moov atom, whether the muxer put it before or after the media."""
    position, head = 0, reader.read(0, HEAD)
    if head[4:8] != b'ftyp':
        raise ValueError('not an MP4')
    for _ in range(32):
        size, kind = struct.unpack_from('>I4s', head)
        if size == 1:
            size = struct.unpack_from('>Q', head, 8)[0]
        if kind == b'moov':
            if size > INDEX_LIMIT:
                raise ValueError('large index')
            if len(head) < size:
                head += reader.read(position + len(head), size - len(head))
            return head[:size]
        if size < 8 or position + size + 16 > reader.size:
            break
        position += size
        head = head[size:] if len(head) >= size + 16 else reader.read(position, HEAD)
    raise ValueError('no index')


def table(data, span, layout, skip=8):
    count = struct.unpack_from('>I', data, span[0] + skip - 4)[0]
    step = struct.calcsize('>' + layout)
    if span[0] + skip + count * step > span[1]:
        raise ValueError('bad table')
    return [struct.unpack_from('>' + layout, data, span[0] + skip + i * step) for i in range(count)]


def video_track(index):
    movie = child(index, (0, len(index)), b'moov')
    for kind, start, end in atoms(index, *movie):
        if kind != b'trak':
            continue
        handler = child(index, (start, end), b'mdia', b'hdlr')
        if index[handler[0] + 8:handler[0] + 12] != b'vide':
            continue
        header = child(index, (start, end), b'mdia', b'mdhd')
        scale = struct.unpack_from('>I', index, header[0] + (20 if index[header[0]] else 12))[0]
        tables = child(index, (start, end), b'mdia', b'minf', b'stbl')
        return scale, {kind: (a, b) for kind, a, b in atoms(index, *tables)}
    raise ValueError('no video track')


def parameter_sets(index, description):
    """Codec name, NAL length size, the SPS/PPS/VPS units every key frame needs, picture ratio."""
    kind, start, end = next(atoms(index, description[0] + 8, description[1]))
    width, height = struct.unpack_from('>HH', index, start + 24)
    if not width or not height:
        raise ValueError('no picture size')
    boxes = {name: index[a:b] for name, a, b in atoms(index, start + 78, end)}
    units = []

    def take(config, position, count):
        for _ in range(count):
            size = struct.unpack_from('>H', config, position)[0]
            units.append(config[position + 2:position + 2 + size])
            position += 2 + size
        return position
    if b'avcC' in boxes:
        config = boxes[b'avcC']
        position = take(config, 6, config[5] & 31)
        take(config, position + 1, config[position])
        return 'h264', (config[4] & 3) + 1, units, width / height
    if b'hvcC' in boxes:
        config, position = boxes[b'hvcC'], 23
        for _ in range(config[22]):
            position = take(config, position + 3, struct.unpack_from('>H', config, position + 1)[0])
        return 'hevc', (config[21] & 3) + 1, units, width / height
    raise ValueError('codec ' + kind.decode('latin1'))


def key_samples(index):
    """Codec data and (time, offset, size) of every key frame, plus the duration."""
    scale, tables = video_track(index)
    if not scale:
        raise ValueError('bad time scale')
    fixed, count = struct.unpack_from('>II', index, tables[b'stsz'][0] + 4)
    if count > SAMPLE_LIMIT:
        raise ValueError('too many samples')
    sizes = [fixed] * count if fixed else [row[0] for row in table(index, tables[b'stsz'], 'I', 12)]
    chunks = [row[0] for row in (table(index, tables[b'stco'], 'I') if b'stco' in tables else
                                 table(index, tables[b'co64'], 'Q'))]
    runs = table(index, tables[b'stsc'], 'III')
    offsets = []
    for i, (first, per_chunk, _) in enumerate(runs):
        last = runs[i + 1][0] - 1 if i + 1 < len(runs) else len(chunks)
        for chunk in range(first - 1, min(last, len(chunks))):
            position = chunks[chunk]
            for _ in range(min(per_chunk, count - len(offsets))):
                offsets.append(position)
                position += sizes[len(offsets) - 1]
    times, clock = [], 0
    for repeat, delta in table(index, tables[b'stts'], 'II'):
        for _ in range(min(repeat, count - len(times))):
            times.append(clock / scale)
            clock += delta
    keys = [row[0] - 1 for row in table(index, tables[b'stss'], 'I')] if b'stss' in tables else range(count)
    known = min(len(offsets), len(times))
    return (parameter_sets(index, tables[b'stsd']),
            [(times[i], offsets[i], sizes[i]) for i in keys if 0 <= i < known], clock / scale)


def spread(samples, duration, count):
    """Key frames closest to evenly spaced moments, without repeats."""
    chosen = {}
    for i in range(count):
        moment = duration * (.03 + .94 * (i + .5) / count)
        sample = min(samples, key=lambda s: abs(s[0] - moment))
        if 0 < sample[2] <= FRAME_LIMIT:
            chosen[sample[1]] = sample
    return sorted(chosen.values())


def key_frames(url, count, skip=(), budget=CLIP_LIMIT):
    """Return (codec, Annex B stream, times, duration, picture ratio) for up to `count` frames not in `skip`."""
    reader = Reader(url, limit=budget)
    try:
        (codec, prefix, units, ratio), samples, duration = key_samples(read_index(reader))
        if not samples or not 0 < duration < 3600:
            raise ValueError('no key frames')
        stream, times = [], []
        wanted = [sample for sample in spread(samples, duration, count) if not any(abs(sample[0] - seen) < .05 for seen in skip)]
        # The key frames of a sharp recording may not fit together: then fewer of them are read, still spread over the whole clip.
        while (total := sum(size for _, _, size in wanted)) > reader.left:
            keep = min(len(wanted) - 1, int(len(wanted) * reader.left / total))
            wanted = [wanted[round(i * (len(wanted) - 1) / max(1, keep - 1))] for i in range(keep)]
        for time, offset, size in wanted:
            data, position = reader.read(offset, size), 0
            frame = [START + unit for unit in units]
            while position + prefix <= len(data):
                length = int.from_bytes(data[position:position + prefix], 'big')
                position += prefix
                if not 0 < length <= len(data) - position:
                    break
                frame.append(START + data[position:position + length])
                position += length
            stream.append(b''.join(frame))
            times.append(round(time, 2))
        return codec, b''.join(stream), times, duration, ratio
    finally:
        reader.close()
