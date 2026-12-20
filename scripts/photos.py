# data/photo_picks.json (chosen by eye) -> site/photos/*.jpg and data/photos.json (caption and credit for each spot)
import json,os,re,sys; sys.path.insert(0,'scripts')
from PIL import Image
from photo_get import IDX,fetch
picks=json.load(open('data/photo_picks.json',encoding='utf8')); os.makedirs('site/photos',exist_ok=True); out={}; keep=set()
EX={'o5317615d-f887':dict(y='2013',ti='The Sydney Harbour Bridge'),'od386ecab-6027':dict(y='2014',ti='Lower Battery')}  # read on their Flickr pages
LAB={'view':'View from here','near':'View from nearby','spot':'The spot','nye':'Fireworks from here'}
OLD={x['f']:x for v in json.load(open('data/photos.json',encoding='utf8')).values() for x in v} if os.path.exists('data/photos.json') else {}
for spot,ps in picks.items():
    for p in ps:
        t=p['id']+'.jpg'; keep.add(t)
        if t in OLD and os.path.exists('site/photos/'+t): out.setdefault(spot,[]).append({**OLD[t],'l':LAB[p['kind']],'t':p['cap'].rstrip('.')}); continue  # already here
        x=IDX.get(p['id']); f=x and fetch(p['id'])
        if not f: print('missing',spot,p['id'],'' if x else '(run photo_search.py first)'); continue
        im=Image.open(f); im.thumbnail((1000,1000))
        if not os.path.exists('site/photos/'+t): im.save('site/photos/'+t,quality=80,optimize=True,progressive=True)
        y=re.search(r'\b(19|20)\d\d\b',x['date'] or ''); by=re.sub(r'\s+',' ',x['by']).strip() or 'Unknown author'
        out.setdefault(spot,[]).append(dict(f=t,w=im.width,h=im.height,l=LAB[p['kind']],t=p['cap'].rstrip('.'),y=EX.get(p['id'],{}).get('y') or (('Uploaded ' if 'upload' in x['date'] else '')+y[0] if y else ''),**({'ti':EX[p['id']]['ti']} if p['id'] in EX else {}),by=by,lic=x['lic'].strip(),lu=x['licurl'] or '',pg=x['page'],src=x['src']))
for t in os.listdir('site/photos'):
    if t not in keep: os.remove('site/photos/'+t)
json.dump(out,open('data/photos.json','w',encoding='utf8',newline='\n'),ensure_ascii=False,indent=1)
print(len(out),'spots with photos,',len(keep),'files,',sum(os.path.getsize('site/photos/'+t) for t in keep if os.path.exists('site/photos/'+t))//1024,'KB')
