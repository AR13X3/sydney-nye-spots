# scripts/page.html + data/scored.json + data/photos.json -> site/index.html, site/thumbs/*.jpg and PHOTOS.md (credits)
import sys,json,os; sys.path.insert(0,'scripts')
# metres east/north of the Bridge and ground height. Worked out from the big map grid when it is here, else read from the last time.
if os.path.exists('data/grid.npz') and os.path.exists('data/vis.npz'):
    from common import F,g,ij
    cx,cy=F.transform(151.2107,-33.8523)
    def place(o): x,y=F.transform(o['lon'],o['lat']); return dict(x=round(x-cx),y=round(y-cy),z=round(float(g[ij(o['lon'],o['lat'])]),1))
    POS={o['name']:place(o) for o in json.load(open('data/scored.json',encoding='utf8'))}
    json.dump(POS,open('data/places.json','w',encoding='utf8',newline='\n'),ensure_ascii=False,indent=1)
else: POS=json.load(open('data/places.json',encoding='utf8'))
PH=json.load(open('data/photos.json',encoding='utf8'))
d=json.load(open('data/scored.json',encoding='utf8'))
HOW={
"Victoria Rd footpath, White Bay stop": "This is a footpath at a working bus stop on a busy main road, with no seats or toilets. Use the harbour side, cross only at the lights, keep the bus stop clear and never stand on the road. The Anzac Bridge is closed to traffic towards the city from 11pm to 1:30am, so plan the trip home.",
"Berrys Bay Lookout": "The lookout is in Carradah Park. Roads into Waverton close at 5pm, Balls Head next door is shut, and police can turn people back. Check with North Sydney Council first and have a second choice.",
"Ridge Street lookout": "Stand on the platform, not the footbridge.",
"Yarranabbe Park": "The north end has the best view. Bags are checked and glass is not allowed.",
"Loftus Rd at Annandale St": "The road is closed to cars from 3pm to 2am. Keep to the footpath and keep noise down; people live here.",
"O'Neill Street": "Keep to the footpath, clear of driveways; people live here.",
"Christina St": "Keep to the footpath, clear of driveways; people live here.",
"Opera House Forecourt": "Entry is from 12pm to 3pm only.",
"Thornton Park": "The nearest toilets are at Lookes Avenue Reserve.",
"North Head": "It is about a 2 km walk from the gate, and no vehicles are allowed in on the night.",
"Ballast Point Park": "Officially open sunrise to sunset only, with little lighting and no open toilets after dark. The ground is steep, with walls and cliffs, so bring a torch and stay on the paths. Ask Placemaking NSW whether it is open on the night.",
"Gladesville Bridge path": "The path is only about a metre wide in places, shared with bikes and right beside traffic. Don't stop if it is crowded, and never step onto the road. Walk on from the Drummoyne end. The other end has stairs, and there is no wheelchair access.",
"Christison Park": "The park is on top of ocean cliffs. Stay on the Old South Head Road side, well back from the edge, and don't climb any fence. The road is closed northbound from 3pm to 2am.",
"Waverton Park": "The council says this park stays available to local residents and does not say whether visitors will be let in. Roads close at 5pm.",
"Kurraba Point / Hodgson Lookout": "The council says Kurraba Reserve stays available to local residents and does not say whether visitors will be let in. Roads close at 5pm. The slopes are steep, so take care in the dark.",
"Clarkes Point Reserve": "Visitors can't drive in from midday. Park at Boronia Park or come by public transport, then take the event bus to Woolwich, which runs 4pm to 11:30pm.",
"Woolwich Lookout": "Visitors can't drive in from midday. Park at Boronia Park or come by public transport, then take the event bus to Woolwich, which runs 4pm to 11:30pm.",
"Berry Island Reserve": "The lookout is on a bush track that is dark at night, close to rocks and water. Bring a torch, wear proper shoes and stay on the track.",
"Anzac Bridge walkway": "The path is shared with bikes, so leave room to pass. No official page says whether it stays open on the night, and guards or police may move you on.",
"Waterdale Park": "The streets around it are closed to visitors' cars from 3pm to 1am. No published rule says whether visitors on foot will be let through, so have a second choice.",
"Woolcott Street": "The street is closed to visitors' cars from 5pm and police can turn people back. Keep to the footpath and keep noise down; people live here.",
"Bangalla Road": "Keep to the footpath and public steps, clear of driveways; people live here.",
"St Michael's, Longueville Rd": "The church grounds are private. Stay on the public footpath.",
"Manns Point": "Nearby streets are closed to all cars from 6pm to 1am, so walk in. There are no facilities, and police can change the closures without notice.",
"Johnstons Lookout": "Hopetoun Avenue is closed to cars from 3pm to 2am, so walk in, and stay off the road.",
"New South Head Rd at Towns Rd": "This is a footpath beside a main road that stays open to traffic. Stay off the road and leave room for people to pass."
}
rows=[dict(n=o['name'],a=o['area'],la=o['lat'],lo=o['lon'],s=o['total'],c=o['crowd'],d=o['dist'],v=o['view'],km=o['km'],g=o['group'],e=o['head'],fa=o['facts'],cn=o['crowdNote'],vn=o['viewNote'],h=HOW.get(o['name'],''),**POS[o['name']],**({'ph':PH[o['name']]} if o['name'] in PH else {})) for o in d]
# small square pictures for the ranked strip
from PIL import Image
os.makedirs('site/thumbs',exist_ok=True); used=set()
for r in rows:
    if 'ph' not in r: continue
    f=r['th']=r['ph'][0]['f']; used.add(f)
    if os.path.exists('site/thumbs/'+f): continue
    im=Image.open('site/photos/'+f).convert('RGB'); k=min(im.size); x=(im.width-k)//2; y=int((im.height-k)*.4); im.crop((x,y,x+k,y+k)).resize((200,200),Image.LANCZOS).save('site/thumbs/'+f,quality=72,optimize=True)
for f in os.listdir('site/thumbs'):
    if f not in used: os.remove('site/thumbs/'+f)
json_=json.dumps(rows,ensure_ascii=False).replace('<','\\u003c')
open('site/index.html','w',encoding='utf8',newline='\n').write(open('scripts/page.html',encoding='utf8').read().replace('/*DATA*/[]',json_))
# photo credits for people reading the repository
L=['# Photo credits','','Photos in `site/photos` are by the people below, under the licences shown. They have been made smaller, and the small square copies in `site/thumbs` are cropped. This file is written by `scripts/page.py`.','']
esc=lambda s:str(s).replace('[','(').replace(']',')').replace('|','/').replace('*','')
for r in rows:
    if 'ph' not in r: continue
    L+=['','## '+esc(r['n']),'']+[f"- [{x['f']}](site/photos/{x['f']}): {esc(x['t'])}. "+(esc(x['y'])+'. ' if x['y'] else '')+(f"“{esc(x['ti'])}” by " if x.get('ti') else '')+f"{esc(x['by'])}, "+(f"[{x['lic']}]({x['lu']})" if x['lu'] else x['lic'])+f", [{x['src']}](<{x['pg']}>)" for x in r['ph']]
open('PHOTOS.md','w',encoding='utf8',newline='\n').write('\n'.join(L)+'\n')
print(len(rows),{k:sum(r['g']==k for r in rows) for k in('walk','ticket','shut','none')})
