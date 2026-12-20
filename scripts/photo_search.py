# Finds reusable photos near every spot: Wikimedia Commons (by place and by name) and Openverse (Flickr etc.) -> data/photos_<library>.json
import json,re,time,math,sys,requests,html
S=requests.Session(); S.headers['User-Agent']='nye-map-photo-search/1.0'
C='https://commons.wikimedia.org/w/api.php'
spots=json.load(open('data/scored.json',encoding='utf8'))
class Busy(Exception): pass
def get(u,p,n=8):
    for k in range(n):
        try:
            r=S.get(u,params=p,timeout=30)
            if r.status_code==200: return r.json()
            print('  http',r.status_code,flush=True); time.sleep(min(int(r.headers.get('retry-after') or 10),90)+1 if r.status_code==429 else 3)
        except requests.RequestException as e: print('  err',type(e).__name__); time.sleep(3)
    raise Busy(u)
strip=lambda s:re.sub(r'\s+',' ',html.unescape(re.sub('<[^>]+>','',s or ''))).strip()
def m(a,b,c,d): return round(math.hypot((a-c)*111200,(b-d)*111200*math.cos(math.radians(a))))
IMG=dict(prop='imageinfo|coordinates',iiprop='url|extmetadata|size|mime',iiurlwidth=960,colimit=50,format='json',action='query')
def commons(p,o):
    out=[]
    for q in (get(C,{**IMG,**p}).get('query',{}).get('pages',{}) or {}).values():
        i=(q.get('imageinfo') or [None])[0]
        if not i or i['mime'] not in('image/jpeg','image/png'): continue
        e={k:strip(str(v.get('value'))) for k,v in i['extmetadata'].items()}
        co=(q.get('coordinates') or [{}])[0]
        out.append(dict(id='c%d'%q['pageid'],src='Wikimedia Commons',title=q['title'][5:],page=i['descriptionurl'],img=i['thumburl'],w=i['width'],h=i['height'],by=e.get('Artist','')[:120],lic=e.get('LicenseShortName',''),licurl=e.get('LicenseUrl',''),date=e.get('DateTimeOriginal','')[:30],desc=e.get('ImageDescription','')[:300],m=m(o['lat'],o['lon'],co['lat'],co['lon']) if co.get('lat') else None))
    return out
def openverse(q):
    r=get('https://api.openverse.org/v1/images/',dict(q=q,page_size=20,license_type='all'))
    return [dict(id='o'+x['id'][:13],src=(x.get('source') or '').replace('flickr','Flickr').replace('wikimedia','Wikimedia Commons'),title=x.get('title') or '',page=x.get('foreign_landing_url'),img=x.get('url'),w=x.get('width'),h=x.get('height'),by=(x.get('creator') or '')[:120],lic=('CC0' if x['license']=='cc0' else 'Public domain' if x['license']=='pdm' else 'CC '+x['license'].upper()+' '+(x.get('license_version') or '')),licurl=x.get('license_url'),date='',desc=', '.join(t['name'] for t in (x.get('tags') or [])[:15]),m=None) for x in r.get('results',[])]
def kart(o):
    r=get('https://api.kartaview.org/2.0/photo/',dict(lat=o['lat'],lng=o['lon'],zoomLevel=18,itemsPerPage=100)); out=[]
    for x in ((r.get('result') or {}).get('data') or []):
        u=x.get('imageProcUrl') or x.get('imageLthUrl'); d=m(o['lat'],o['lon'],float(x['lat']),float(x['lng']))
        if d<=90: out.append(dict(id='k'+x['id'],src='KartaView',title='Street photo',page=f"https://kartaview.org/details/{x.get('sequence',{}).get('id') if isinstance(x.get('sequence'),dict) else x.get('sequenceId')}/{x.get('sequenceIndex')}/track-info",img=u,w=x.get('width'),h=x.get('height'),by='KartaView contributors',lic='CC BY-SA 4.0',licurl='https://creativecommons.org/licenses/by-sa/4.0/',date=x.get('shotDate') or '',head=x.get('heading'),desc='',m=d))
    return out
def merge(*ls):
    c={}
    for l in ls:
        for x in l: c.setdefault(x['id'],x)
    return list(c.values())
name=lambda o:re.split(r' / |, |\(',o['name'])[0].strip()
def com(o):
    a=commons(dict(generator='geosearch',ggscoord=f"{o['lat']}|{o['lon']}",ggsradius=450,ggsnamespace=6,ggslimit=50),o); time.sleep(2)
    if len(a)>=12: return a
    b=commons(dict(generator='search',gsrsearch=f'"{name(o)}" Sydney filetype:bitmap',gsrnamespace=6,gsrlimit=20),o); time.sleep(2); return merge(a,b)
def ov(o): x=openverse(name(o)+' Sydney'); time.sleep(3); return x
which=sys.argv[1]; f={'commons':com,'openverse':ov,'kartaview':kart}[which]; P=f'data/photos_{which}.json'
import os
res=json.load(open(P,encoding='utf8')) if os.path.exists(P) else {}
for n,o in enumerate(spots):
    if o['name'] in res: continue
    try: res[o['name']]=f(o)
    except Busy: print('skipped',o['name'],flush=True); continue
    print(n+1,o['name'],len(res[o['name']]),flush=True)
    json.dump(res,open(f'data/photos_{which}.json','w',encoding='utf8'),ensure_ascii=False)
print('DONE')
