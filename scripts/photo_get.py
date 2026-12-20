# photo_get.py OUT.jpg ID ID ...   downloads those candidates once each to data/photos/<ID>.jpg and lays them out, labelled, on one sheet
import sys,json,io,os,time,requests,math
from urllib.parse import urlparse
from PIL import Image,ImageDraw,ImageFont,ImageOps
def load(p):
    for k in range(10):
        try: return json.load(open(p,encoding='utf8'))
        except ValueError: time.sleep(.3)
    raise SystemExit('busy file '+p)
IDX={}; os.makedirs('data/photos',exist_ok=True)
for w in('commons','openverse','kartaview'):
    p=f'data/photos_{w}.json'
    if os.path.exists(p):
        for l in load(p).values():
            for x in l: IDX[x['id']]=x
S=requests.Session(); S.headers['User-Agent']='nye-map-photo-search/1.0'
class Lock:  # one download at a time per site, across every copy of this script
    def __init__(s,h): s.p=f'data/photos/{h}.lock'
    def __enter__(s):
        while 1:
            try: os.close(os.open(s.p,os.O_CREAT|os.O_EXCL)); return
            except (FileExistsError,PermissionError):
                try:
                    if time.time()-os.path.getmtime(s.p)>150: os.remove(s.p)
                except OSError: pass
                time.sleep(.3)
    def __exit__(s,*a):
        try: os.remove(s.p)
        except OSError: pass
def fetch(i):
    f=f'data/photos/{i}.jpg'
    if os.path.exists(f): return f
    u=IDX[i]['img']
    with Lock(urlparse(u).hostname):
        for k in range(3):
            try: r=S.get(u,timeout=12)
            except requests.RequestException: time.sleep(2); continue
            if r.status_code==200:
                im=ImageOps.exif_transpose(Image.open(io.BytesIO(r.content))).convert('RGB'); im.thumbnail((1280,1280)); im.save(f,quality=88); time.sleep(.4); return f
            if r.status_code!=429: print(i,'http',r.status_code); return None
            time.sleep(min(int(r.headers.get('retry-after') or 8),60)+1)
    print(i,'could not download'); return None
if __name__=='__main__':
    out,ids=sys.argv[1],sys.argv[2:]; ims=[(i,fetch(i)) for i in ids if i in IDX or print(i,'unknown id')]; ims=[a for a in ims if a[1]]
    if not ims: sys.exit('nothing downloaded')
    n=min(3,len(ims)); W,H=520,390; sh=Image.new('RGB',(n*W,math.ceil(len(ims)/n)*(H+30)),'white'); d=ImageDraw.Draw(sh); F=ImageFont.truetype('arial.ttf',22)
    for k,(i,f) in enumerate(ims):
        im=Image.open(f); im.thumbnail((W-6,H)); x,y=k%n*W,k//n*(H+30); sh.paste(im,(x+3,y+28)); d.text((x+4,y+2),i,fill='black',font=F)
    sh.save(out,quality=85); print('saved',out,[i for i,_ in ims])
