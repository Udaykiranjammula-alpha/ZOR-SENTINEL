import unittest
from tempfile import TemporaryDirectory
from pathlib import Path
from frame_session import Session, summarize

class Frames(unittest.TestCase):
    def test_tail(self):
        with TemporaryDirectory() as d:
            path=Path(d)/'frames.csv'
            path.write_bytes(b'ProcessID,FrameTime\n3,10\n2,99\n3,nan\n3,2')
            session=Session()
            session.update(path)
            self.assertEqual(list(session.frames),[10])
            with path.open('ab') as f:
                f.write(b'0\n')
            session.update(path)
            session.update(path)
            self.assertEqual(list(session.frames),[10,20])
            self.assertIn('66.7 FPS',summarize(session.frames))
            self.assertIn('1% low 50.0',summarize(session.frames))
    def test_empty(self):
        self.assertIn('Waiting',summarize([]))
