"""Find unlisted public patches with a strong modelled view."""
import sys,json; sys.path.insert(0,'scripts')
from common import *
import duckdb,shapely
from rasterio.features import rasterize
from rasterio.transform import from_origin
from scipy import ndimage as nd
t=from_origin(x0,y1,R,R)
def load(f,w):
    r=duckdb.sql(f"select class,name,wkb from 'data/{f}.parquet' where {w}").fetchall()
    ge=shapely.from_wkb([bytes(a[2]) for a in r]); ge=shapely.transform(ge,lambda c:np.column_stack(F.transform(c[:,0],c[:,1]))); return [(a[0],a[1]) for a in r],ge
pm,pg=load('land_use',"class in ('park','recreation_ground','nature_reserve','playground','plaza','pedestrian','dog_park','pitch')")
sm,sg=load('segment',"subtype='road' and class in ('footway','residential','steps','tertiary','secondary','path','primary','pedestrian','living_street','cycleway','unclassified')")
xm,xg=load('land_use',"class in ('golf_course','military','base','school','college','kindergarten','hospital','construction','industrial','railway','marina','cemetery')")
ra=lambda G:rasterize(((a,1) for a in G),(ny,nx),transform=t,dtype='uint8',all_touched=True)>0
park=ra([a for a in pg if a.geom_type.endswith('Polygon')]); street=ra(shapely.buffer(sg,5)); no=ra([a for a in xg if a.geom_type.endswith('Polygon')])
pub=(park|street)&~no&~water&(bld==0)&(can==0)
np.savez_compressed('data/pub.npz',pub=pub,park=park)
good=pub&(V['bridge']<115)
s=np.where(good,view,0); k=10; dens=nd.uniform_filter(good.astype(np.float32),2*k+1); ms=nd.uniform_filter(s.astype(np.float32),2*k+1)/np.maximum(dens,1e-6)
sc=ms*np.sqrt(np.clip(dens/.12,0,1)); sc[~good]=0
tree=shapely.STRtree(sg); nm=[i for i,a in enumerate(sm) if a[1]]; ts=shapely.STRtree(sg[nm]); np_=[i for i,a in enumerate(pm) if a[1]]; tp=shapely.STRtree(pg[np_])
L=[]; q=sc.copy()
while len(L)<260:
    i,j=np.unravel_index(q.argmax(),q.shape)
    if q[i,j]<14: break
    p=shapely.Point(x0+(j+.5)*R,y1-(i+.5)*R); lo,la=ll(i,j); a=tp.nearest(p); c=ts.nearest(p)
    pd=float(p.distance(pg[np_[a]]))
    L.append(dict(lat=round(la,5),lon=round(lo,5),score=round(float(q[i,j]),1),km=round(float(DB[i,j])/1000,2),elev=round(float(g[i,j])),bridgeH=round(float(V['bridge'][i,j])),operaH=round(float(min(V['opera'][i,j],999))),open_m2=int(dens[i,j]*(2*k+1)**2*16),park=pm[np_[a]][1] if pd<25 else None,street=sm[nm[c]][1]))
    d=int(180/R); q[max(0,i-d):i+d+1,max(0,j-d):j+d+1]=0
json.dump(L,open('data/mined.json','w'),indent=0)
print(len(L),'patches; public open land seeing bridge %.1f%%'%(100*good.sum()/pub.sum()))
for a in L: False and print(a['score'],a['km'],'km',a['elev'],'m|H',a['bridgeH'],a['operaH'],'|',a['open_m2'],'m2|',a['park'],'|',a['street'],a['lat'],a['lon'])
