"""Lightweight desktop HUD and session viewer for a single-game PresentMon CSV."""
import argparse
import csv
import math
import statistics
from collections import deque
from pathlib import Path


def summarize(frames):
    if not frames:
        return "Waiting for frame data"
    ordered = sorted(frames)
    mean = statistics.fmean(ordered)
    low = statistics.fmean(ordered[-math.ceil(len(ordered) / 100):])
    return (f"{1000 / mean:.1f} FPS    1% low {1000 / low:.1f}\n"
            f"Median {statistics.median(ordered):.2f} ms    "
            f"P95 {ordered[math.ceil(.95 * len(ordered)) - 1]:.2f} ms")


class Session:
    def __init__(self):
        self.frames = deque(maxlen=36000)
        self.header = None
        self.source = None
        self.position = 0

    def update(self, path):
        if path.stat().st_size < self.position:
            self.__init__()
        with path.open('rb') as stream:
            stream.seek(self.position)
            for _ in range(4096):
                line = stream.readline(65536)
                if not line.endswith(b'\n'):
                    if len(line) == 65536:
                        raise ValueError("Invalid CSV row")
                    break
                row = next(csv.reader([line.decode('utf-8-sig')]))
                if self.header is None:
                    if not {'MsBetweenPresents','FrameTime'} & set(row):
                        raise ValueError("Expected FrameTime or MsBetweenPresents")
                    self.header = row
                else:
                    data = dict(zip(self.header,row))
                    try:
                        value = float(data.get('MsBetweenPresents',data.get('FrameTime','')))
                    except ValueError:
                        value = 0
                    if math.isfinite(value) and 0 < value < 60000:
                        source = (data.get('ProcessID'),data.get('SwapChainAddress'))
                        if self.source is None:
                            self.source = source
                        if source == self.source:
                            self.frames.append(value)
                self.position = stream.tell()


def main():
    import tkinter as tk
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('file',type=Path)
    parser.add_argument('--opacity',type=float,default=.88)
    parser.add_argument('--position',default='+24+24')
    args = parser.parse_args()
    root = tk.Tk()
    root.title('Sentinel · Frame session')
    root.configure(bg='#121417')
    root.geometry(args.position)
    root.attributes('-topmost',True)
    root.attributes('-alpha',max(.3,min(1,args.opacity)))
    session = Session()
    label = tk.Label(root,bg='#121417',fg='#ffbda8',font=('Consolas',13),padx=12,pady=8)
    label.pack()
    chart = tk.Canvas(root,width=520,height=170,bg='#121417',highlightthickness=0)
    controls = tk.Frame(root)
    controls.pack()
    review = tk.BooleanVar()
    minimal = tk.BooleanVar()
    tk.Checkbutton(controls,text='Session view',variable=review).pack(side='left')
    tk.Checkbutton(controls,text='FPS only',variable=minimal).pack(side='left')
    tk.Button(controls,text='Close',command=root.destroy).pack(side='left')
    def refresh():
        try:
            session.update(args.file)
            frames = list(session.frames)
            summary = summarize(frames if review.get() else frames[-120:])
            if minimal.get():
                summary = summary.split('    ')[0]
            label.config(text=summary)
            if review.get():
                chart.pack()
                chart.delete('all')
                step = max(1,math.ceil(len(frames)/510))
                for i in range(0,len(frames),step):
                    peak = max(frames[i:i+step])
                    x = 5+i//step
                    chart.create_line(x,145,x,145-min(140,peak*3),fill='#ff765d')
                chart.create_text(8,158,text=f'{len(frames)} frames · peak ms per column · scale 0–47 ms',
                                  anchor='w',fill='white')
            else:
                chart.pack_forget()
        except (OSError,ValueError,csv.Error) as exc:
            label.config(text=str(exc))
        root.after(500,refresh)
    refresh()
    root.mainloop()

if __name__ == '__main__':
    main()
