import json, subprocess
m = json.load(open('clips/marks.json'))
parts = []
for i, c in enumerate(m):
    d = c['end'] - c['start']
    out = f'clips/p{i}.mp4'
    vf = f"fade=t=in:st=0:d=0.3,fade=t=out:st={d-0.35:.2f}:d=0.35,fps=30,format=yuv420p"
    subprocess.run(['ffmpeg','-loglevel','error','-y','-ss',f"{c['start']:.2f}",'-t',f'{d:.2f}','-i',c['file'],'-vf',vf,'-c:v','libx264','-preset','slow','-crf','19','-an',out], check=True)
    parts.append(out)
open('clips/list.txt','w').write(''.join(f"file '{p.split('/')[1]}'\n" for p in parts))
subprocess.run(['ffmpeg','-loglevel','error','-y','-f','concat','-safe','0','-i','clips/list.txt','-c','copy','-movflags','+faststart','film.mp4'], check=True)
