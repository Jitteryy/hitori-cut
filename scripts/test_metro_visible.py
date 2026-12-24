import tempfile
import unittest
from pathlib import Path

import cv2
import numpy as np

import metro_visible


class Light:
    """Stands in for the network: a bright picture is a clear cheat."""

    def __init__(self):
        self.pictures = 0

    def look(self, frames):
        self.pictures += len(frames)
        return [{'overlay': float(np.mean(frame)) / 255} for frame in frames]


class VisibleTest(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.file = str(Path(self.folder.name) / 'clip.mp4')
        video = cv2.VideoWriter(self.file, cv2.VideoWriter_fourcc(*'mp4v'), 30, (640, 360))
        for i in range(300):
            # Bright from the third to the fifth second, and for a single moment in the seventh.
            video.write(np.full((360, 640, 3), 255 if 90 <= i < 150 or i in range(208, 212) else 0, np.uint8))
        video.release()

    def tearDown(self):
        self.folder.cleanup()

    def test_every_result_gets_its_own_number(self):
        judge = Light()
        dark, bright, odd, missing = metro_visible.visible(self.file, [2.5, 4.5, 7.3, 60], judge)
        self.assertLess(dark, .05)
        self.assertGreater(bright, .95)
        self.assertTrue(.4 < odd < .6, 'one odd picture of two is no proof')
        self.assertIsNone(missing)
        self.assertEqual(judge.pictures, 9)

    def test_order_and_repeats_do_not_matter(self):
        judge = Light()
        self.assertEqual([round(v) for v in metro_visible.visible(self.file, [4.5, 2.5, 4.5, .1], judge)], [1, 0, 1, 0])
        self.assertLessEqual(judge.pictures, 9)

    def test_a_broken_file_gives_no_numbers(self):
        Path(self.file).write_bytes(b'not a video')
        self.assertEqual(metro_visible.visible(self.file, [1., 2.], Light()), [None, None])


if __name__ == '__main__':
    unittest.main()
