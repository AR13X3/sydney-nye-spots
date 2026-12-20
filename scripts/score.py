"""Score every spot /100 = 40% crowd + 40% view + 20% distance (closeness to the Bridge). Writes data/scored.json"""
import sys,json; sys.path.insert(0,'scripts')
from common import *; from spots_list import S; from status import status
st={k:v for k,v in np.load('data/vis_stress.npz').items()}; pub=np.load('data/pub.npz')['pub']
# (view 0-10, note) where photos, council pages or local guides say something the model can't see
FIX={
"Loftus Rd at Annandale St":(6,"Most of the arch through a gap in a 2021 photo; a rooftop may hide the rest at eye level"),
"Victoria St, north end":(3,"Right half of the arch through one gap in the trees"),
"Beare Park":(3,"Top of the arch above trees"),
"Rushcutters Bay Park":(0.5,"Street photos show flats and trees in the way"),
"Ballast Point Park":(5.5,"Bridge shows between trees in a 2024 photo"),
"Ridge Street lookout":(6.5,"Opera House clear; most of the upper arch shows beside a tower, with the roadway hidden; a tree may hide part of it"),
"Victoria Rd footpath, White Bay stop":(7.5,"Whole arch and pylons in an Oct 2026 street photo, but trees hide part of it in older ones; no Opera House"),
"Victoria Rd by Hannan Reserve":(1,"Street photo shows shopfronts in the way"),
"Waterdale Park":(3.5,"Trees, and docked cruise ships will likely cover most of the Bridge"),
"Yarranabbe Park":(8,"Whole arch across the water from the north end; Garden Island hides the Opera House"),
"McKye Street":(0.5,"Street photos show trees blocking it"),
"Kenneth Bolton Lookout":(0.5,"Street photos show trees blocking it"),
"Woolcott Street":(4,"Top of the arch through one gap in the trees"),
"Waverton Park":(3,"High bursts only; houses and trees hide the Bridge"),
"St Leonards Park":(4.5,"Opera House good, Bridge mostly behind a tree"),
"Glebe foreshore (Bicentennial Park)":(2.5,"Skyline and bursts, Bridge mostly hidden"),
"Sydney Park":(1.5,"Distant bursts over the city only"),
"Georges Heights":(1,"Faces the harbour entrance, not the Bridge"),
"Darling Harbour":(0,"Can't see the Bridge show"),
"Birchgrove Park":(3.5,"Houses and trees hide the Bridge from the oval; better at the edges"),
"Mort Bay Park":(4,"Sources say direct views, 3D model says mostly blocked"),
"Elkington Park":(2.5,"Sources disagree; 3D model says blocked"),
"Pirrama Park":(5.5,"Bridge top and bursts from the water's edge"),
"Clarkes Point Reserve":(5,"Distant Bridge from the south-east edge"),
"Woolwich Lookout":(2.5,"Bridge view not confirmed here; the photo may be from another lookout nearby"),
"Christina St":(4,"Distant glimpse between houses"),
"St Michael's, Longueville Rd":(2,"Distant bursts, view unproven"),
"Gladesville Bridge path":(3.5,"Distant, through safety bars"),
"Anzac Bridge walkway":(4.5,"Good line of sight, but through fine mesh"),
"Manns Point":(4,"Bridge partly blocked"),
"Berry Island Reserve":(3.5,"Bridge mostly behind Balls Head"),
"Berrys Bay Lookout":(9,"Whole Bridge, harbour and skyline in a photo"),
"Kurraba Point / Hodgson Lookout":(7.5,"Good, slightly blocked"),
"Curraghbeena Park":(3,"Cremorne Point in the way"),
"New South Head Rd at Towns Rd":(4,"Whole Bridge in a 2012 photo; hedges may have grown"),
"Johnstons Lookout":(3.5,"Trees, reviews disagree"),
"Bangalla Road":(3.5,"Top of the arch only, in a 2017 photo taken above the rooftops; the view from the street has not been checked"),
"Caffyn Park":(5,"Wide harbour view, shady trees"),
"Christison Park":(2.5,"Distant harbour, Bridge unproven"),
"Embarkation Park":(3,"Narrow gaps between trees"),
"North Head":(1,"Very distant"),
"Rose Bay Foreshore":(3,"Distant, limited Bridge view"),
"Dumaresq Reserve":(5,"City and Bridge, distant"),
"Murray Rose Pool":(3,"Limited Bridge view"),
"Barangaroo Reserve":(8,"West side of the Bridge, close"),
"Bradleys Head":(7,"Bridge and Opera House, partial show"),
"Clark Island":(9,"Open water view"),"Goat Island":(9,"Open water view"),"Shark Island":(8,"Open water view"),
"Cockatoo Island":(5.5,"Bridge at a distance"),
"Cahill Expressway":(8.5,"Right above Circular Quay"),
"Circular Quay East":(7.5,"Bridge close, no Opera House"),"Circular Quay West":(5.5,"Limited views"),
"Dawes Point Park":(9,"Under the Bridge; the official page says the fireworks view is partial"),
"Opera House Forecourt":(9,"Beside the Opera House"),
"Observatory Hill":(7,"Bridge close, trees in the way"),
"Taronga Zoo":(6,"Harbour view from paid areas"),
"Strickland Estate":(5,"Distant harbour view"),
"Luna Park":(6.5,"Beside the Bridge, partial show"),
"Lavender Bay Parklands":(8.5,"Bridge very close"),
"Lonsdale St / City West Link":(1.5,"Tiny gap beside a main road"),
"O'Neill Street":(5,"Small arch at the end of the street in a 2020 photo"),
"Rozelle Parklands":(4,"Part of the arch from the west side; motorway stacks nearby"),
"Bayview Hill Road":(5,"Distant"),
"Balls Head / Coal Loader":(7,"Good view of the Bridge on other days"),
}
out=[]
for n,a,la,lo,e,c,w in S:
    i,j=ij(lo,la); r=15; s=np.s_[i-r:i+r+1,j-r:j+r+1]; m=pub[s]&~water[s].astype(bool)
    km=float(np.hypot(i-bi,j-bj)*R/1000); mod=None
    if m.sum()>20:
        f=lambda T:(lambda H,O:5*fr(H,50,134)+3*fr(H,100,400)+2*fr(O,20,70))(np.percentile(T['bridge'][s][m],25),np.percentile(T['opera'][s][m],25))
        mod=round(float(f(V)+f(st))/2,1)
    v,note=FIX.get(n,(mod,None))
    if note is None: note="Full arch in the 3D model" if v>=7 else "Part of the arch in the 3D model"
    d=float(np.clip(10*(7-km)/6.5,0,10)); g,head,facts=status(n,e,v)
    out.append(dict(name=n,area=a,lat=la,lon=lo,entry=e,km=round(km,1),crowd=c,view=round(float(v),1),dist=round(d,1),group=g,head=head,facts=facts,model=mod,adj=n in FIX,crowdNote=w,viewNote=note,total=round(4*c+4*v+2*d)))
out.sort(key=lambda o:-(4*o['crowd']+4*o['view']+2*o['dist']))
json.dump(out,open('data/scored.json','w',encoding='utf8'),ensure_ascii=False,indent=1)
for o in out: print(f"{o['total']:3} {o['group']:6} crowd {o['crowd']:3} view {o['view']:4} (model {o['model']}) dist {o['dist']:4} {o['km']}km {o['name']}")
