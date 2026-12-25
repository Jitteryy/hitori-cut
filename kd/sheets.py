# sheets.py <folder>: the bands of every clip as one labelled picture, at most 24 lines on each
import sys,json,gzip,glob,os,numpy as np,cv2
for f in sorted(glob.glob(sys.argv[1]+'/*.band.json')):
    d=json.load(open(f)); w,h=d['width'],d['height']; a=np.frombuffer(gzip.open(f[:-10]+'.band.gz').read(),np.uint8); n=a.size//(w*h*3)
    if n:
        a=a.reshape(n,h,w,3); W=620; H=round(h*W/w); cells=[]; k=-1; last=None
        for p,m in zip(a,d['list']):
            if m['t']!=last: k+=1; last=m['t']
            q=np.zeros((H+18,W,3),np.uint8); q[:H]=cv2.resize(p[:,:,::-1],(W,H),interpolation=cv2.INTER_CUBIC); kill=m['k']=='elimination'
            cv2.putText(q,f"{d['id'][2:9]} #{k} {m['t']:.1f}+{m['at']-m['t']:.1f} {'KILL' if kill else 'knock'} {m['b']} {'R' if m['r'] else '-'}{'C' if m['c'] else '-'} {'own' if m['own'] else 'OTHER'}{'' if m['sure'] else ' unsure'}",(3,H+13),0,.45,(0,255,255) if kill else (180,180,180),1,cv2.LINE_AA); cells.append(q)
        for s in range(0,len(cells),40):
            c=cells[s:s+40]
            while len(c)%4: c.append(np.zeros_like(c[0]))
            cv2.imwrite(f"{f[:-10]}{'-'+str(s//40+1) if len(cells)>40 else ''}.jpg",np.vstack([np.hstack(c[i:i+4]) for i in range(0,len(c),4)]),[cv2.IMWRITE_JPEG_QUALITY,84])
    os.remove(f[:-10]+'.band.gz')
